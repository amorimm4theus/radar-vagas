import type { AgentDeps, AgentRunOptions } from "@radar/agent";
import { BrowserBridge } from "@radar/browser-bridge";
import type { BrowserDriver, JobRepository, Logger } from "@radar/core";
import { createSqlStorage } from "@radar/storage-sql";
import Fastify, { type FastifyInstance } from "fastify";
import { describe, expect, it, vi } from "vitest";
import { registerIntegrations } from "../src/integrations.js";
import type { PortalHuman } from "../src/portal-human.js";
import { type RunFn, RunManager } from "../src/runs.js";

const logs: Array<{ scope: string; msg: string; data?: Record<string, unknown> }> = [];
const logger: Logger = {
  debug() {},
  info: (scope, msg, data) => void logs.push({ scope, msg, ...(data ? { data } : {}) }),
  warn() {},
  error() {},
};
const clock = { now: () => new Date("2026-01-01T00:00:00Z"), sleep: async () => {} };
const usage = { promptTokens: 1, completionTokens: 1, calls: 1 };
const fakeBrowser = (calls: Array<{ url: string; group?: string }> = []): BrowserDriver => ({
  isConnected: () => true,
  listTabs: async () => [],
  openTab: async (url, opts) => {
    calls.push({ url, ...(opts?.group ? { group: opts.group } : {}) });
    return 42;
  },
  navigate: async () => {},
  snapshot: async () => ({}) as never,
  click: async () => {},
  fill: async () => {},
  select: async () => {},
  upload: async () => {},
  highlight: async () => {},
  requestHumanReview: async () => {},
});
const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));

/** Emite um evento, pergunta, e termina com a resposta; respeita o sinal. */
const fakeRun: RunFn = async (ctx) => {
  ctx.onEvent({ step: 1, kind: "plan", text: `plano ${ctx.task}` });
  const answer = ctx.human.ask("Qual a pretensão?");
  const aborted = new Promise<"abort">((r) =>
    ctx.signal.addEventListener("abort", () => r("abort")),
  );
  const got = await Promise.race([answer, aborted]);
  if (got === "abort" || ctx.signal.aborted)
    return { status: "cancelled", summary: "parado", steps: 1, usage };
  ctx.onEvent({ step: 2, kind: "done", text: "pronto" });
  return {
    status: "finished",
    summary: `ok ${(got as { answer: string }).answer}`,
    steps: 2,
    usage,
  };
};

async function setup(over: { run?: RunFn; maxRuns?: number } = {}) {
  const app = Fastify();
  const storage = await createSqlStorage("sqlite::memory:");
  let n = 0;
  registerIntegrations(app, {
    bridge: new BrowserBridge({ token: "x".repeat(32) }),
    jobs: {} as JobRepository,
    logger,
    llm: { baseURL: "http://x", apiKey: "", modelLarge: "m" },
    resumes: {},
    profileText: async () => "{}",
    clock,
    newId: () => `r${++n}`,
    history: storage.agentRuns,
    siteNotes: storage.siteNotes,
    ...(over.maxRuns ? { maxRuns: over.maxRuns } : {}),
    run: (async (deps: AgentDeps & AgentRunOptions, task: string) =>
      (over.run ?? fakeRun)({
        runId: deps.runId ?? "",
        group: deps.group ?? "",
        task,
        signal: deps.signal as AbortSignal,
        human: deps.human as PortalHuman,
        browser: deps.browser,
        meta: {},
        onEvent: deps.onEvent ?? (() => {}),
      })) as never,
  });
  return { app, storage };
}
const start = (app: FastifyInstance, task: string) =>
  app.inject({ method: "POST", url: "/api/agent/runs", payload: { task } });

describe("orquestrador de tarefas", () => {
  it("limita a 3 tarefas simultâneas com 429", async () => {
    const { app } = await setup();
    for (const t of ["tarefa um", "tarefa dois", "tarefa três"])
      expect((await start(app, t)).statusCode).toBe(202);
    const r = await start(app, "tarefa quatro");
    expect(r.statusCode).toBe(429);
    expect(r.json().error).toMatch(/tarefas rodando/);
    expect((await app.inject("/api/agent/runs")).json()).toHaveLength(3);
  });

  it("perguntas são independentes e resposta à tarefa errada dá 409", async () => {
    const { app } = await setup();
    const a = (await start(app, "aaa aaa")).json().id;
    const b = (await start(app, "bbb bbb")).json().id;
    await tick();
    const list = (await app.inject("/api/agent/runs")).json();
    const qa = list.find((r: { id: string }) => r.id === a);
    expect(qa.status).toBe("awaiting_answer");
    expect(qa.question.text).toBe("Qual a pretensão?");
    const url = (id: string) => `/api/agent/runs/${id}/answer`;
    const bad = await app.inject({
      method: "POST",
      url: url(a),
      payload: { questionId: 99, answer: "x" },
    });
    expect(bad.statusCode).toBe(409);
    expect(
      (
        await app.inject({
          method: "POST",
          url: url("nada"),
          payload: { questionId: 1, answer: "x" },
        })
      ).statusCode,
    ).toBe(404);
    const ok = await app.inject({
      method: "POST",
      url: url(a),
      payload: { questionId: qa.question.id, answer: "9000" },
    });
    expect(ok.statusCode).toBe(200);
    await tick();
    const da = (await app.inject(`/api/agent/runs/${a}`)).json();
    const db = (await app.inject(`/api/agent/runs/${b}`)).json();
    expect(da).toMatchObject({ status: "finished", summary: "ok 9000", steps: 2 });
    expect(da.events.map((e: { kind: string }) => e.kind)).toEqual(["plan", "done"]);
    expect(db.status).toBe("awaiting_answer");
  });

  it("para uma tarefa sem afetar as outras e registra o ciclo de vida com runId", async () => {
    const { app } = await setup();
    const a = (await start(app, "aaa aaa")).json().id;
    const b = (await start(app, "bbb bbb")).json().id;
    await tick();
    expect(
      (await app.inject({ method: "POST", url: `/api/agent/runs/${a}/stop` })).statusCode,
    ).toBe(200);
    await tick();
    expect((await app.inject(`/api/agent/runs/${a}`)).json().status).toBe("cancelled");
    expect((await app.inject(`/api/agent/runs/${b}`)).json().status).toBe("awaiting_answer");
    expect(
      (await app.inject({ method: "POST", url: `/api/agent/runs/${a}/stop` })).statusCode,
    ).toBe(409);
    expect(logs.some((l) => l.scope === "agent" && l.data?.runId === a)).toBe(true);
    expect((await app.inject("/api/agent/runs/zzz")).statusCode).toBe(404);
  });

  it("SSE: reenvia o buffer e depois eventos ao vivo", async () => {
    const { app } = await setup();
    const id = (await start(app, "stream")).json().id;
    await tick();
    await app.listen({ port: 0, host: "127.0.0.1" });
    const port = (app.server.address() as { port: number }).port;
    const ctrl = new AbortController();
    const res = await fetch(`http://127.0.0.1:${port}/api/agent/runs/${id}/stream`, {
      signal: ctrl.signal,
    });
    expect(res.headers.get("content-type")).toMatch(/event-stream/);
    const reader = (res.body as ReadableStream<Uint8Array>).getReader();
    let text = "";
    const readUntil = async (re: RegExp) => {
      while (!re.test(text)) {
        const { value, done } = await reader.read();
        if (done) break;
        text += new TextDecoder().decode(value);
      }
    };
    await readUntil(/plano stream/);
    expect(text).toContain("event: step");
    expect(text).toContain(`"runId":"${id}"`);
    expect(text).not.toContain("pronto");
    await app.inject({
      method: "POST",
      url: `/api/agent/runs/${id}/answer`,
      payload: { questionId: 1, answer: "1" },
    });
    await readUntil(/pronto/);
    expect(text).toContain('"kind":"done"');
    ctrl.abort();
    await app.close();
  });

  it("rotas antigas apontam para a tarefa mais recente", async () => {
    const { app } = await setup();
    expect(
      (await app.inject({ method: "POST", url: "/api/agent/run", payload: { task: "antiga" } }))
        .statusCode,
    ).toBe(202);
    await tick();
    const st = (await app.inject("/api/agent/status")).json();
    expect(st.running.task).toBe("antiga");
    expect(st.question.text).toBe("Qual a pretensão?");
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/agent/answer",
          payload: { id: st.question.id, answer: "7" },
        })
      ).statusCode,
    ).toBe(200);
    await tick();
    expect((await app.inject("/api/agent/status")).json()).toMatchObject({
      running: null,
      last: { status: "finished", summary: "ok 7" },
    });
    expect((await app.inject({ method: "POST", url: "/api/agent/stop" })).statusCode).toBe(409);
  });

  it("persiste o resumo e o histórico sobrevive a um novo gerenciador", async () => {
    const { app, storage } = await setup();
    const id = (await start(app, "persistir")).json().id;
    await tick();
    await app.inject({
      method: "POST",
      url: `/api/agent/runs/${id}/answer`,
      payload: { questionId: 1, answer: "5" },
    });
    await tick();
    await vi.waitFor(async () =>
      expect(await storage.agentRuns.get(id)).toMatchObject({
        status: "finished",
        summary: "ok 5",
        steps: 2,
      }),
    );
    const fresh = new RunManager({
      run: fakeRun,
      clock,
      newId: () => "n",
      logger,
      browser: fakeBrowser(),
      history: storage.agentRuns,
    });
    expect((await fresh.list()).map((r) => r.id)).toEqual([id]);
    expect((await fresh.get(id))?.summary).toBe("ok 5");
  });

  it("flush() espera as gravações de histórico pendentes", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const saved: string[] = [];
    const m = new RunManager({
      run: async () => ({ status: "finished", summary: "ok", steps: 1, usage }),
      clock,
      newId: () => "f1",
      logger,
      browser: fakeBrowser(),
      history: {
        save: async (r) => {
          await gate;
          saved.push(r.id);
        },
        list: async () => [],
        get: async () => null,
      },
    });
    m.start("tarefa para gravar");
    await tick();
    expect(saved).toEqual([]);
    let done = false;
    const flushed = m.flush().then(() => {
      done = true;
    });
    await tick();
    expect(done).toBe(false);
    release();
    await flushed;
    expect(saved).toEqual(["f1"]);
  });

  it("mantém só as últimas 30 finalizadas e registra abas abertas", async () => {
    let n = 0;
    const m = new RunManager({
      run: async (ctx) => {
        await ctx.browser.openTab("https://x.test");
        return { status: "finished", summary: "", steps: 1, usage };
      },
      clock,
      newId: () => `m${++n}`,
      logger,
      browser: fakeBrowser(),
    });
    for (let i = 0; i < 35; i++) {
      m.start("tarefa longa o bastante");
      await tick(1);
    }
    expect(await m.list()).toHaveLength(30);
    expect((await m.list())[0]?.tabs).toEqual([42]);
  });

  it("notas do site: lista, filtra por domínio e apaga", async () => {
    const { app, storage } = await setup();
    await storage.siteNotes.add("gupy.io", "clique em Candidatar");
    const list = (await app.inject("/api/site-notes?domain=https://Gupy.io/vagas")).json();
    expect(list).toMatchObject([{ domain: "gupy.io", note: "clique em Candidatar" }]);
    expect(
      (await app.inject({ method: "DELETE", url: `/api/site-notes/${list[0].id}` })).statusCode,
    ).toBe(200);
    expect((await app.inject({ method: "DELETE", url: "/api/site-notes/999" })).statusCode).toBe(
      404,
    );
  });

  it("proxy do navegador por tarefa: grava abas, força o grupo e delega o resto", async () => {
    const calls: Array<{ url: string; group?: string }> = [];
    let seen: BrowserDriver | undefined;
    const m = new RunManager({
      run: async (ctx) => {
        seen = ctx.browser;
        await ctx.browser.openTab("https://a.test", { group: "outro" });
        await ctx.browser.highlight?.(1, "r", "l");
        return { status: "finished", summary: "", steps: 1, usage };
      },
      clock,
      newId: () => "p1",
      logger,
      browser: fakeBrowser(calls),
    });
    m.start("tarefa com abas");
    await tick();
    expect(calls).toEqual([{ url: "https://a.test", group: "Radar · tarefa com abas" }]);
    expect((await m.get("p1"))?.tabs).toEqual([42]);
    expect(typeof seen?.highlight).toBe("function");
    expect(seen?.isConnected()).toBe(true);
  });

  it("o proxy repassa submitFinal e setCursor, e a tarefa recebe grupo e empresa", async () => {
    const sent: string[] = [];
    const base = {
      ...fakeBrowser(),
      submitFinal: async (_t: number, r: string, d: string, j?: string) =>
        void sent.push(`${r}@${d}#${j ?? ""}`),
    };
    let seen: { browser: BrowserDriver; group: string; company?: string } | undefined;
    const m = new RunManager({
      run: async (ctx) => {
        seen = {
          browser: ctx.browser,
          group: ctx.group,
          ...(ctx.meta.company ? { company: ctx.meta.company } : {}),
        };
        await ctx.browser.submitFinal?.(1, "e2", "gupy.io", "gupy:1");
        return { status: "finished", summary: "", steps: 1, usage };
      },
      clock,
      newId: () => "q1",
      logger,
      browser: base,
    });
    m.start("candidatar", { group: "Radar · Acme · Dev", company: "Acme" });
    const done = await m.whenDone("q1");
    expect(done?.status).toBe("finished");
    expect(sent).toEqual(["e2@gupy.io#gupy:1"]); // o id da vaga chega à extensão
    expect(seen).toMatchObject({ group: "Radar · Acme · Dev", company: "Acme" });
    expect(m.limit).toBe(3);
    expect(await m.whenDone("nao-existe")).toBeNull();
  });

  it("fila: GET devolve o estado ocioso, POST exige extensão conectada e STOP é inofensivo", async () => {
    const { app } = await setup();
    expect((await app.inject("/api/apply-queue")).json()).toMatchObject({
      state: "idle",
      total: 0,
    });
    const r = await app.inject({ method: "POST", url: "/api/apply-queue", payload: {} });
    expect(r.statusCode).toBe(409);
    expect(r.json().error).toMatch(/extensão/);
    const bad = await app.inject({
      method: "POST",
      url: "/api/apply-queue",
      payload: { max: 500 },
    });
    expect(bad.statusCode).toBe(400);
    expect((await app.inject({ method: "POST", url: "/api/apply-queue/stop" })).json().state).toBe(
      "idle",
    );
  });

  it("parada: PortalHuman recusa novas perguntas e vaga é liberada se a tarefa não responde", async () => {
    const m = new RunManager({
      run: () => new Promise(() => {}),
      clock,
      newId: (() => {
        let i = 0;
        return () => `s${++i}`;
      })(),
      logger,
      browser: fakeBrowser(),
      maxRuns: 1,
      stopGraceMs: 20,
    });
    const id = m.start("tarefa travada");
    expect(() => m.start("outra tarefa")).toThrow();
    expect(m.stop(id)).toBe("ok");
    await tick(50);
    expect(await m.get(id)).toMatchObject({ status: "cancelled" });
    expect(() => m.start("outra tarefa")).not.toThrow();
  });

  it("PortalHuman cancelado responde na hora a novas perguntas", async () => {
    const { PortalHuman } = await import("../src/portal-human.js");
    const h = new PortalHuman(logger, 60_000);
    h.cancel();
    expect((await h.ask("e agora?")).answer).toMatch(/cancelada/);
    expect(h.pending).toBeNull();
  });

  it("stream de tarefa só do histórico envia done e fecha", async () => {
    const { app, storage } = await setup();
    await storage.agentRuns.save({
      id: "old",
      task: "t",
      status: "finished",
      startedAt: "2026-01-01T00:00:00Z",
      finishedAt: null,
      steps: 1,
      usage: null,
      summary: "feito",
      tabs: [],
    });
    await app.listen({ port: 0, host: "127.0.0.1" });
    const port = (app.server.address() as { port: number }).port;
    const res = await fetch(`http://127.0.0.1:${port}/api/agent/runs/old/stream`);
    const body = await res.text();
    expect(body).toContain("event: done");
    expect(body).toContain("feito");
    await app.close();
  });
});
