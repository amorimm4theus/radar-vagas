import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { JobInput } from "@radar/contracts";
import type { JobSource } from "@radar/core";
import { createSqlStorage } from "@radar/storage-sql";
import { describe, expect, it, vi } from "vitest";
import { escapeHtml, renderReport } from "../src/report.js";
import type { RadarApp } from "../src/server.js";
import { buildServer } from "../src/server.js";
import { buildTrusted, fixedClock, makeApp, tick, track } from "./helpers.js";

const clock = fixedClock;

function rawJob(n: number, over: Partial<JobInput> = {}): JobInput {
  return {
    id: `j${n}`,
    source: "fake",
    sourceId: `${n}`,
    url: `https://x.test/${n}`,
    title: `Dev PHP ${n}`,
    company: `Empresa ${n}`,
    collectedAt: "2026-12-15T00:00:00Z",
    ...over,
  };
}

const setup = (sources: JobSource[] = []) => makeApp({ sources });

const fakeSource = (search: JobSource["search"]): JobSource => ({
  id: "fake",
  label: "Fake",
  search,
});

describe("rotas básicas", () => {
  it("health", async () => {
    const { app } = await setup();
    const r = await app.inject("/api/health");
    expect(r.json()).toEqual({ ok: true, version: "0.1.0" });
  });

  it("jobs: lista com filtros, detalhe, patch e 404", async () => {
    const { app, storage } = await setup();
    const { enrichJob } = await import("@radar/domain");
    const profile = await storage.profile.get();
    await storage.jobs.upsertMany([
      enrichJob(rawJob(1, { techs: ["PHP"], mode: "remoto" }), profile),
      enrichJob(rawJob(2, { techs: ["Go"], mode: "presencial", uf: "SP" }), profile),
    ]);
    const list = await app.inject("/api/jobs?modes=presencial&withSalary=false&sort=date&limit=5");
    expect(list.json().total).toBe(1);
    expect(list.json().items[0].id).toBe("j2");
    expect((await app.inject("/api/jobs?techs=php")).json().total).toBe(1);
    expect((await app.inject("/api/jobs?status=bogus")).statusCode).toBe(400);
    expect((await app.inject("/api/jobs/j1")).json().id).toBe("j1");
    expect((await app.inject("/api/jobs/nope")).statusCode).toBe(404);
    const patched = await app.inject({
      method: "PATCH",
      url: "/api/jobs/j1",
      payload: { status: "enviada", notes: "ok" },
    });
    expect(patched.json()).toMatchObject({ status: "enviada", notes: "ok" });
    expect(
      (await app.inject({ method: "PATCH", url: "/api/jobs/nope", payload: { status: "enviada" } }))
        .statusCode,
    ).toBe(404);
    expect(
      (await app.inject({ method: "PATCH", url: "/api/jobs/j1", payload: { status: "x" } }))
        .statusCode,
    ).toBe(400);
  });

  it("facets", async () => {
    const { app, storage } = await setup();
    const { enrichJob } = await import("@radar/domain");
    const profile = await storage.profile.get();
    await storage.jobs.upsertMany([enrichJob(rawJob(1, { techs: ["PHP"], uf: "SP" }), profile)]);
    const f = (await app.inject("/api/facets")).json();
    expect(f).toMatchObject({ sources: ["fake"], ufs: ["SP"], techs: ["PHP"] });
    expect(f.counts.nova).toBe(1);
    expect(f.counts.enviada).toBe(0);
  });

  it("profile GET/PUT e sources", async () => {
    const { app } = await setup([fakeSource(async () => [])]);
    expect((await app.inject("/api/profile")).json().modes).toEqual(["remoto"]);
    const put = await app.inject({
      method: "PUT",
      url: "/api/profile",
      payload: { name: "Ana", skills: ["php"] },
    });
    expect(put.json().name).toBe("Ana");
    expect((await app.inject("/api/profile")).json().skills).toEqual(["php"]);
    expect((await app.inject("/api/sources")).json()).toEqual([
      { id: "fake", label: "Fake", enabled: true },
    ]);
  });

  it("CORS apenas para o vite dev", async () => {
    const { app } = await setup();
    const ok = await app.inject({
      url: "/api/health",
      headers: { origin: "http://localhost:5173" },
    });
    expect(ok.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
    const bad = await app.inject({ url: "/api/health", headers: { origin: "http://evil.test" } });
    expect(bad.headers["access-control-allow-origin"]).toBeUndefined();
  });
});

describe("proteção contra DNS rebinding", () => {
  it("só aceita Host 127.0.0.1/localhost com a porta configurada", async () => {
    const { app } = await makeApp({ hostGuard: true, port: 4319 });
    const get = (host: string) => app.inject({ url: "/api/health", headers: { host } });
    expect((await get("127.0.0.1:4319")).statusCode).toBe(200);
    expect((await get("localhost:4319")).statusCode).toBe(200);
    expect((await get("evil.test:4319")).statusCode).toBe(403);
    expect((await get("127.0.0.1:9999")).statusCode).toBe(403);
    expect((await get("localhost")).statusCode).toBe(403);
  });
});

describe("coleta", () => {
  const query = { keywords: ["php"] };

  it("roda em segundo plano, registra a execução e grava vagas", async () => {
    const { app, storage } = await setup([fakeSource(async () => [rawJob(1)])]);
    const r = await app.inject({ method: "POST", url: "/api/collect", payload: query });
    expect(r.statusCode).toBe(202);
    const { runId } = r.json();
    await app.whenIdle();
    const runs = (await app.inject("/api/runs")).json();
    expect(runs[0]).toMatchObject({ id: runId, result: { inserted: 1 } });
    expect(runs[0].finishedAt).not.toBeNull();
    expect((await storage.jobs.all()).length).toBe(1);
  });

  it("retorna 409 se já há coleta e libera depois", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const { app } = await setup([
      fakeSource(async () => {
        await gate;
        return [];
      }),
    ]);
    expect(
      (await app.inject({ method: "POST", url: "/api/collect", payload: query })).statusCode,
    ).toBe(202);
    expect(
      (await app.inject({ method: "POST", url: "/api/collect", payload: query })).statusCode,
    ).toBe(409);
    release();
    await app.whenIdle();
    expect(
      (await app.inject({ method: "POST", url: "/api/collect", payload: query })).statusCode,
    ).toBe(202);
    await app.whenIdle();
  });

  it("duas coletas simultâneas: uma 202 e uma 409", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const storage = await createSqlStorage("sqlite::memory:");
    const slowRuns = {
      ...storage.runs,
      start: async (r: Parameters<typeof storage.runs.start>[0]) => {
        await tick();
        return storage.runs.start(r);
      },
      finish: storage.runs.finish.bind(storage.runs),
      recent: storage.runs.recent.bind(storage.runs),
    };
    const app = await buildTrusted({
      ...storage,
      runs: slowRuns,
      sources: [
        fakeSource(async () => {
          await gate;
          return [];
        }),
      ],
      clock,
      hostGuard: false,
      importDir: tmpdir(),
    });
    track(app);
    const send = () => app.inject({ method: "POST", url: "/api/collect", payload: query });
    const codes = (await Promise.all([send(), send()])).map((r) => r.statusCode).sort();
    expect(codes).toEqual([202, 409]);
    release();
    await app.whenIdle();
  });

  it("valida o corpo e filtra fontes", async () => {
    let called = false;
    const { app } = await setup([
      fakeSource(async () => {
        called = true;
        return [];
      }),
    ]);
    expect(
      (await app.inject({ method: "POST", url: "/api/collect", payload: { keywords: [] } }))
        .statusCode,
    ).toBe(400);
    await app.inject({
      method: "POST",
      url: "/api/collect",
      payload: { ...query, sources: ["outra"] },
    });
    await app.whenIdle();
    expect(called).toBe(false);
  });
});

describe("logs", () => {
  it("lista logs gravados", async () => {
    const { app } = await setup();
    app.logger.info("teste", "olá", { a: 1 });
    await tick();
    const logs = (await app.inject("/api/logs?limit=5&scope=teste")).json();
    expect(logs[0]).toMatchObject({ scope: "teste", message: "olá", data: { a: 1 } });
  });

  it("SSE emite evento de log", async () => {
    const { app } = await setup();
    await app.listen({ host: "127.0.0.1", port: 0 });
    const addr = app.server.address() as { port: number };
    const ac = new AbortController();
    const res = await fetch(`http://127.0.0.1:${addr.port}/api/logs/stream`, { signal: ac.signal });
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    app.logger.warn("sse", "chegou");
    const reader = res.body?.getReader();
    const dec = new TextDecoder();
    let text = "";
    while (!text.includes("event: log")) {
      const chunk = await reader?.read();
      if (!chunk || chunk.done) break;
      text += dec.decode(chunk.value);
    }
    ac.abort();
    expect(text).toContain("event: log");
    expect(text).toContain('"message":"chegou"');
  });
});

describe("SSE resiliente", () => {
  it("um assinante que lança não impede os demais", async () => {
    const { app } = await setup();
    const got: string[] = [];
    app.bus.subscribe(() => {
      throw new Error("cliente quebrado");
    });
    app.bus.subscribe((e) => got.push(e.message));
    app.logger.info("x", "para todos");
    await tick();
    expect(got).toEqual(["para todos"]);
    expect(app.bus.size).toBe(1);
  });

  it("cliente SSE que cai não afeta outro cliente", async () => {
    const { app } = await setup();
    await app.listen({ host: "127.0.0.1", port: 0 });
    const port = (app.server.address() as { port: number }).port;
    const url = `http://127.0.0.1:${port}/api/logs/stream`;
    const acA = new AbortController();
    const acB = new AbortController();
    const a = await fetch(url, { signal: acA.signal });
    const b = await fetch(url, { signal: acB.signal });
    acA.abort();
    await a.body?.cancel().catch(() => {});
    app.logger.info("sse", "depois da queda");
    const reader = b.body?.getReader();
    const dec = new TextDecoder();
    let text = "";
    while (!text.includes("depois da queda")) {
      const chunk = await reader?.read();
      if (!chunk || chunk.done) break;
      text += dec.decode(chunk.value);
    }
    acB.abort();
    expect(text).toContain("depois da queda");
  });
});

describe("importação legada", () => {
  it("mapeia o arquivo para vagas", async () => {
    const { app, storage } = await setup();
    const dir = mkdtempSync(join(tmpdir(), "radar-"));
    const path = join(dir, "found.json");
    writeFileSync(
      path,
      JSON.stringify([
        {
          empresa: "Acme",
          vaga: "Dev PHP",
          fonte: "Gupy Portal",
          modo: "remoto",
          url: "https://acme.test/1",
          status: "enviada",
          obs: "mandei",
        },
        {
          empresa: "Beta",
          vaga: "Dev Go",
          fonte: "LinkedIn",
          modo: "",
          url: "",
          status: "processo",
          obs: "",
        },
        { empresa: "Gama", vaga: "QA", fonte: "X", modo: "", url: "", status: "qualquer", obs: "" },
      ]),
    );
    const r = await app.inject({ method: "POST", url: "/api/import/legacy", payload: { path } });
    expect(r.json()).toEqual({ total: 3, inserted: 3, updated: 0 });
    const all = await storage.jobs.all();
    const acme = all.find((j) => j.company === "Acme");
    expect(acme).toMatchObject({
      source: "gupy",
      status: "enviada",
      notes: "mandei",
      mode: "remoto",
      url: "https://acme.test/1",
    });
    expect(acme?.id).toMatch(/^legacy:[0-9a-f]{16}$/);
    const beta = all.find((j) => j.company === "Beta");
    expect(beta).toMatchObject({ source: "linkedin", status: "processo" });
    expect(beta?.url).toMatch(/^https:\/\/example\.invalid\/legacy\/[0-9a-f]{16}$/);
    expect(all.find((j) => j.company === "Gama")?.status).toBe("nova");
    const again = await app.inject({
      method: "POST",
      url: "/api/import/legacy",
      payload: { path },
    });
    expect(again.json()).toEqual({ total: 3, inserted: 0, updated: 3 });
  });

  it("rejeita extensão diferente de .json, fora do importDir e não vaza detalhes", async () => {
    const { app } = await setup();
    const dir = mkdtempSync(join(tmpdir(), "radar-"));
    const post = (path: string) =>
      app.inject({ method: "POST", url: "/api/import/legacy", payload: { path } });
    const txt = join(dir, "found.txt");
    writeFileSync(txt, "[]");
    expect((await post(txt)).statusCode).toBe(400);
    expect((await post("/etc/passwd")).statusCode).toBe(400);
    expect((await post(join(dir, "..", "..", "etc", "x.json"))).statusCode).toBe(400);
    const bad = join(dir, "bad.json");
    writeFileSync(bad, "SEGREDO-NO-ARQUIVO {");
    const r = await post(bad);
    expect(r.statusCode).toBe(400);
    expect(r.body).not.toContain("SEGREDO");
    expect(r.json().error).toBe("arquivo inválido");
    writeFileSync(bad, JSON.stringify([{ empresa: 5 }]));
    expect((await post(bad)).json().error).toBe("arquivo inválido");
  });

  it("400 para arquivo inexistente", async () => {
    const { app } = await setup();
    const r = await app.inject({
      method: "POST",
      url: "/api/import/legacy",
      payload: { path: "/nao/existe.json" },
    });
    expect(r.statusCode).toBe(400);
  });
});

describe("relatório", () => {
  it("escapa HTML e traz KPIs, vagas e logs", async () => {
    const { app, storage } = await setup();
    const { enrichJob } = await import("@radar/domain");
    await storage.jobs.upsertMany([
      enrichJob(
        rawJob(1, { title: "<script>alert(1)</script>", company: 'A&B "Co"' }),
        await storage.profile.get(),
      ),
    ]);
    app.logger.info("x", "<img src=x onerror=1>");
    await tick();
    const r = await app.inject("/api/report.html");
    expect(r.headers["content-type"]).toContain("text/html");
    expect(r.body).not.toContain("<script>alert");
    expect(r.body).not.toContain("<img src=x");
    expect(r.body).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(r.body).toContain("A&amp;B &quot;Co&quot;");
    expect(r.body).toContain("&lt;img src=x onerror=1&gt;");
    expect(r.body).toContain('<div class="why">');
    expect(r.body).toContain("#00c9ae");
    expect(r.body).toContain("nova");
  });

  it("relatório mostra os 2 maiores motivos, escapados", async () => {
    const { Job } = await import("@radar/contracts");
    const job = Job.parse({
      ...rawJob(1),
      scoreReasons: [
        { label: "+5 pequeno", points: 5, kind: "plus" },
        { label: "+30 <b>x</b>", points: 30, kind: "plus" },
        { label: "\u221220 evita", points: -20, kind: "minus" },
      ],
    });
    const html = renderReport({ jobs: [job], logs: [], counts: {}, generatedAt: "agora" });
    expect(html).toContain("+30 &lt;b&gt;x&lt;/b&gt; · \u221220 evita");
    expect(html).not.toContain("+5 pequeno");
    expect(html).not.toContain("<b>x</b>");
  });

  it("escapeHtml", () => {
    expect(escapeHtml(`<a href="x">'&</a>`)).toBe(
      "&lt;a href=&quot;x&quot;&gt;&#39;&amp;&lt;/a&gt;",
    );
  });
});

describe("proteção contra CSRF nas rotas de escrita", () => {
  const raw = async () => {
    const storage = await createSqlStorage("sqlite::memory:");
    return track(
      await buildServer({ ...storage, sources: [], clock, hostGuard: false, port: 4319 }),
    );
  };
  const post = (app: RadarApp, headers: Record<string, string>, url = "/api/auto-submit/gupy.io") =>
    app.inject({ method: "POST", url, headers });

  it("POST sem corpo com Origin de fora é 403", async () => {
    const app = await raw();
    const r = await post(app, { origin: "http://evil.test", "x-radar-client": "1" });
    expect(r.statusCode).toBe(403);
    expect((await post(app, { origin: "null", "x-radar-client": "1" })).statusCode).toBe(403);
    expect(
      (await post(app, { origin: "http://localhost:4319.evil.test", "x-radar-client": "1" }))
        .statusCode,
    ).toBe(403);
  });

  it("sem o cabeçalho x-radar-client é 403, em qualquer método de escrita", async () => {
    const app = await raw();
    expect((await post(app, {})).statusCode).toBe(403);
    expect((await post(app, { origin: "http://localhost:5173" })).statusCode).toBe(403);
    for (const method of ["PUT", "PATCH", "DELETE"] as const) {
      const r = await app.inject({ method, url: "/api/profile" });
      expect(r.statusCode, method).toBe(403);
    }
  });

  it("clientes legítimos passam e GET não exige nada", async () => {
    const app = await raw();
    for (const origin of [
      undefined,
      "http://localhost:5173",
      "http://127.0.0.1:4319",
      "http://localhost:4319",
      "chrome-extension://abcdefgh",
    ]) {
      const r = await post(app, { "x-radar-client": "1", ...(origin ? { origin } : {}) });
      expect(r.statusCode, String(origin)).not.toBe(403);
    }
    expect(
      (await app.inject({ url: "/api/health", headers: { origin: "http://evil.test" } }))
        .statusCode,
    ).toBe(200);
  });

  it("preflight: o cabeçalho só é liberado para origens permitidas", async () => {
    const app = await raw();
    const pre = (origin: string) =>
      app.inject({
        method: "OPTIONS",
        url: "/api/profile",
        headers: {
          origin,
          "access-control-request-method": "PUT",
          "access-control-request-headers": "x-radar-client,content-type",
        },
      });
    const ok = await pre("http://localhost:5173");
    expect(ok.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
    expect(String(ok.headers["access-control-allow-headers"])).toContain("x-radar-client");
    expect((await pre("http://evil.test")).headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("com RADAR_EXTENSION_ID só aquela extensão", async () => {
    vi.stubEnv("RADAR_EXTENSION_ID", "meuid");
    try {
      const app = await raw();
      const h = (o: string) => ({ "x-radar-client": "1", origin: o });
      expect((await post(app, h("chrome-extension://meuid"))).statusCode).not.toBe(403);
      expect((await post(app, h("chrome-extension://outro"))).statusCode).toBe(403);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
