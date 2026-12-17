import { mkdtempSync, readFileSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BrowserBridge } from "@radar/browser-bridge";
import type { JobRepository } from "@radar/core";
import { describe, expect, it } from "vitest";
import { llmConfigFromEnv, loadPairingToken, PortalHuman } from "../src/integrations.js";
import { LLM, makeIntegrationApp, noopLogger, tick } from "./helpers.js";

describe("integrações", () => {
  it("gera token uma vez, com permissão 600, e reutiliza", () => {
    const p = join(mkdtempSync(join(tmpdir(), "radar-")), "t.txt");
    const a = loadPairingToken(p);
    expect(a.length).toBeGreaterThan(20);
    expect(loadPairingToken(p)).toBe(a);
    expect(readFileSync(p, "utf8")).toBe(a);
    expect(statSync(p).mode & 0o777).toBe(0o600);
  });

  it("lê config de IA do ambiente e exige base URL e modelo", () => {
    expect(llmConfigFromEnv({})).toBeNull();
    expect(
      llmConfigFromEnv({ LLM_BASE_URL: "http://localhost:20128/v1", LLM_MODEL_SMALL: "m" }),
    ).toMatchObject({
      modelLarge: "m",
      modelSmall: "m",
      toolMode: "native",
    });
  });

  it("expõe status e recusa rodar agente sem IA configurada", async () => {
    const { app } = makeIntegrationApp({});
    expect((await app.inject("/api/extension/status")).json()).toEqual({ connected: false });
    expect((await app.inject("/api/agent/status")).json()).toMatchObject({
      configured: false,
      running: null,
    });
    const r = await app.inject({
      method: "POST",
      url: "/api/agent/run",
      payload: { task: "buscar vagas" },
    });
    expect(r.statusCode).toBe(400);
  });

  it("pergunta do agente fica pendente até ser respondida pelo portal", async () => {
    const human = new PortalHuman(noopLogger);
    let answered = "";
    const { app } = makeIntegrationApp({
      llm: LLM,
      pairingToken: "tok",
      human,
      run: async (deps) => {
        const a = await deps.human.ask("Qual sua pretensão?");
        answered = typeof a === "string" ? a : a.answer;
        return {
          status: "finished",
          summary: "ok",
          steps: 1,
          usage: { promptTokens: 0, completionTokens: 0, calls: 1 },
        };
      },
    });
    expect((await app.inject("/api/extension/token")).json()).toEqual({ token: "tok" });
    expect(
      (await app.inject({ method: "POST", url: "/api/agent/run", payload: { task: "teste" } }))
        .statusCode,
    ).toBe(202);
    expect(
      (await app.inject({ method: "POST", url: "/api/agent/run", payload: { task: "outra" } }))
        .statusCode,
    ).toBe(409);
    await tick();
    const st = (await app.inject("/api/agent/status")).json();
    expect(st.question.text).toBe("Qual sua pretensão?");
    expect(st.running.task).toBe("teste");
    const wrong = await app.inject({
      method: "POST",
      url: "/api/agent/answer",
      payload: { id: 999, answer: "x" },
    });
    expect(wrong.statusCode).toBe(409);
    const ok = await app.inject({
      method: "POST",
      url: "/api/agent/answer",
      payload: { id: st.question.id, answer: "R$ 9.000" },
    });
    expect(ok.statusCode).toBe(200);
    await tick();
    expect(answered).toBe("R$ 9.000");
    const after = (await app.inject("/api/agent/status")).json();
    expect(after).toMatchObject({
      running: null,
      question: null,
      last: { status: "finished", task: "teste" },
    });
  });

  it("parar cancela o sinal e libera a pergunta pendente", async () => {
    const human = new PortalHuman(noopLogger);
    let aborted = false;
    const { app } = makeIntegrationApp({
      llm: LLM,
      human,
      run: async (deps) => {
        await deps.human.ask("pergunta");
        aborted = deps.signal?.aborted ?? false;
        return {
          status: "cancelled",
          summary: "cancelado",
          steps: 0,
          usage: { promptTokens: 0, completionTokens: 0, calls: 0 },
        };
      },
    });
    expect((await app.inject({ method: "POST", url: "/api/agent/stop" })).statusCode).toBe(409);
    await app.inject({ method: "POST", url: "/api/agent/run", payload: { task: "teste" } });
    await tick();
    expect((await app.inject({ method: "POST", url: "/api/agent/stop" })).statusCode).toBe(200);
    await tick();
    expect(aborted).toBe(true);
    expect((await app.inject("/api/agent/status")).json().last.status).toBe("cancelled");
  });

  it("pergunta sem resposta expira e instrui o agente a encerrar", async () => {
    const human = new PortalHuman(noopLogger, 5);
    const a = await human.ask("algo?");
    expect(a.answer).toMatch(/Sem resposta/);
    expect(human.pending).toBeNull();
  });

  it("expõe as ferramentas para MCP sem ask_user, finish ou envio, validando argumentos", async () => {
    const repo = {
      list: async () => ({ items: [], total: 0 }),
      get: async () => null,
    } as unknown as JobRepository;
    const { app } = makeIntegrationApp({
      bridge: new BrowserBridge({ token: "x".repeat(32), timeoutMs: 50 }),
      jobs: repo,
    });
    const list = (await app.inject("/api/tools")).json() as Array<{
      name: string;
      inputSchema: unknown;
    }>;
    const names = list.map((t) => t.name);
    expect(names).toContain("snapshot");
    expect(names).toContain("search_saved_jobs");
    expect(names).not.toContain("ask_user");
    expect(names).not.toContain("finish");
    expect(names.some((n) => /submit|enviar/i.test(n))).toBe(false);
    expect(list[0]?.inputSchema).toMatchObject({ type: "object" });

    expect(
      (await app.inject({ method: "POST", url: "/api/tools/nao_existe", payload: {} })).statusCode,
    ).toBe(404);
    const bad = await app.inject({
      method: "POST",
      url: "/api/tools/get_job",
      payload: { id: 123 },
    });
    expect(bad.statusCode).toBe(400);
    const ok = await app.inject({
      method: "POST",
      url: "/api/tools/search_saved_jobs",
      payload: {},
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toHaveProperty("result");
    const unsafe = await app.inject({
      method: "POST",
      url: "/api/tools/open_tab",
      payload: { url: "file:///etc/passwd" },
    });
    expect([400, 422]).toContain(unsafe.statusCode);
    const offline = await app.inject({ method: "POST", url: "/api/tools/list_tabs", payload: {} });
    expect(offline.statusCode).toBe(422);
  });
});

describe("respostas lembradas", () => {
  it("rotas GET/PUT/DELETE /api/answers", async () => {
    const { createSqlStorage } = await import("@radar/storage-sql");
    const { answers } = await createSqlStorage("sqlite::memory:");
    const { app } = makeIntegrationApp({
      answers,
    });
    expect((await app.inject("/api/answers")).json()).toEqual([]);
    const put = await app.inject({
      method: "PUT",
      url: "/api/answers",
      payload: { question: "Possui CNPJ?", answer: "Sim" },
    });
    expect(put.statusCode).toBe(200);
    const list = (await app.inject("/api/answers")).json();
    expect(list).toMatchObject([{ question: "Possui CNPJ?", answer: "Sim" }]);
    expect(
      (await app.inject({ method: "PUT", url: "/api/answers", payload: { question: "" } }))
        .statusCode,
    ).toBe(400);
    expect((await app.inject({ method: "DELETE", url: "/api/answers/999" })).statusCode).toBe(404);
    expect(
      (await app.inject({ method: "DELETE", url: `/api/answers/${list[0].id}` })).statusCode,
    ).toBe(200);
    expect((await app.inject("/api/answers")).json()).toEqual([]);
  });

  it("'lembrar' persiste de ponta a ponta numa tarefa e lookup_answer a encontra", async () => {
    const { createSqlStorage } = await import("@radar/storage-sql");
    const { buildRegistry } = await import("@radar/agent");
    const { answers } = await createSqlStorage("sqlite::memory:");
    const { app } = makeIntegrationApp({
      llm: LLM,
      answers,
      candidate: async () => ({ salaryRule: "x", englishLevel: "fluente" }),
      run: async (deps) => {
        const ask = buildRegistry(deps).find((t) => t.name === "ask_user");
        await ask?.handler({ question: "Qual seu time de futebol?" });
        return {
          status: "finished",
          summary: "ok",
          steps: 1,
          usage: { promptTokens: 0, completionTokens: 0, calls: 1 },
        };
      },
    });
    await app.inject({ method: "POST", url: "/api/agent/runs", payload: { task: "teste" } });
    await tick();
    const st = (await app.inject("/api/agent/status")).json();
    await app.inject({
      method: "POST",
      url: "/api/agent/answer",
      payload: { id: st.question.id, answer: "Palmeiras", remember: true },
    });
    await tick(20);
    expect(await answers.get("qual seu time de futebol")).toBe("Palmeiras");
    const r = await app.inject({
      method: "POST",
      url: "/api/tools/lookup_answer",
      payload: { question: "Qual seu time de futebol?" },
    });
    expect(r.json()).toEqual({ result: "Palmeiras" });
    const eng = await app.inject({
      method: "POST",
      url: "/api/tools/lookup_answer",
      payload: { question: "Nível de inglês?" },
    });
    expect(eng.json()).toEqual({ result: "fluente" });
  });
});
