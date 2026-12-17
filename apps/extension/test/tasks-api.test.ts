import { describe, expect, it, vi } from "vitest";
import { statusInfo } from "../lib/run-status";
import { composeTask, normalizeApiBase, safeWsUrl, wsUrlFor } from "../lib/settings";
import { appendStep, createTasksApi, normalizeRun, TasksApiError } from "../lib/tasks-api";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("createTasksApi", () => {
  it("lista runs normalizando campos", async () => {
    const f = vi.fn(async () =>
      json([
        {
          id: "r1",
          task: "x",
          status: "running",
          steps: 3,
          usage: { inputTokens: 10, outputTokens: 5 },
          question: { id: "q1", text: "Qual salário?" },
          tabs: [4, { tabId: 7 }],
        },
      ]),
    );
    const runs = await createTasksApi("http://h:1/", f).listRuns();
    expect(f).toHaveBeenCalledWith("http://h:1/api/agent/runs", {
      headers: { "x-radar-client": "1" },
    });
    expect(runs[0]).toMatchObject({
      id: "r1",
      steps: 3,
      usage: { totalTokens: 15 },
      question: { id: "q1", text: "Qual salário?" },
      tabs: [4, 7],
    });
  });

  it("inicia run com POST JSON", async () => {
    const f = vi.fn(async () => json({ id: "abc" }));
    const id = await createTasksApi("http://h:1", f).startRun("faça");
    expect(id).toBe("abc");
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://h:1/api/agent/runs");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({ task: "faça" });
  });

  it("429 vira mensagem amigável e offline vira status 0", async () => {
    const busy = createTasksApi("http://h", async () => json({}, 429));
    await expect(busy.startRun("x")).rejects.toMatchObject({ status: 429 });
    const off = createTasksApi("http://h", async () => {
      throw new TypeError("fail");
    });
    await expect(off.listRuns()).rejects.toBeInstanceOf(TasksApiError);
    await expect(off.listRuns()).rejects.toMatchObject({ status: 0 });
  });

  it("responde e para", async () => {
    const f = vi.fn(async () => json({}));
    const api = createTasksApi("http://h", f);
    await api.answer("r 1", { questionId: "q", answer: "8000", remember: true });
    await api.stop("r1");
    const calls = f.mock.calls as unknown as Array<[string, RequestInit]>;
    expect(calls[0]?.[0]).toBe("http://h/api/agent/runs/r%201/answer");
    expect(JSON.parse(calls[0]?.[1].body as string)).toEqual({
      questionId: "q",
      answer: "8000",
      remember: true,
    });
    expect(calls[1]?.[0]).toBe("http://h/api/agent/runs/r1/stop");
  });
});

describe("normalizeRun / appendStep", () => {
  it("aceita pergunta como string e lixo", () => {
    expect(normalizeRun({ question: "ok?" }).question).toEqual({ id: "", text: "ok?" });
    expect(normalizeRun(null).steps).toBe(0);
  });
  it("ordena e substitui passos repetidos", () => {
    let t = appendStep({}, { runId: "a", step: 2, kind: "act", text: "b" });
    t = appendStep(t, { runId: "a", step: 1, kind: "act", text: "a" });
    t = appendStep(t, { runId: "a", step: 2, kind: "act", text: "b2" });
    expect(t.a?.map((e) => e.text)).toEqual(["a", "b2"]);
  });
});

describe("statusInfo", () => {
  it("traduz para pt-BR com tom", () => {
    expect(statusInfo("running")).toMatchObject({ label: "Rodando", tone: "teal", active: true });
    expect(statusInfo("waiting_user")).toMatchObject({ tone: "peach" });
    expect(statusInfo("failed")).toMatchObject({ label: "Erro", tone: "danger", active: false });
    expect(statusInfo("zzz").label).toBe("zzz");
  });
});

describe("settings", () => {
  it("normaliza a URL do servidor", () => {
    expect(normalizeApiBase("")).toBe("http://127.0.0.1:4319");
    expect(normalizeApiBase("localhost:4319/x/")).toBe("http://localhost:4319");
    expect(normalizeApiBase("ftp://a")).toBe("http://127.0.0.1:4319");
    expect(wsUrlFor("https://localhost:9")).toBe("wss://localhost:9/ws/extension");
  });
  it("só aceita loopback (HTTP e WebSocket)", () => {
    expect(normalizeApiBase("http://[::1]:4319")).toBe("http://[::1]:4319");
    expect(normalizeApiBase("https://evil.com")).toBe("http://127.0.0.1:4319");
    expect(normalizeApiBase("http://127.0.0.1.evil.com:4319")).toBe("http://127.0.0.1:4319");
    expect(wsUrlFor("https://evil.com")).toBe("ws://127.0.0.1:4319/ws/extension");
    const d = "ws://127.0.0.1:4319/ws/extension";
    expect(safeWsUrl("ws://localhost:5/ws/extension", d)).toBe("ws://localhost:5/ws/extension");
    expect(safeWsUrl("wss://evil.com/ws", d)).toBe(d);
    expect(safeWsUrl("http://localhost", d)).toBe(d);
    expect(safeWsUrl(undefined, d)).toBe(d);
  });
  it("prefixa a aba atual", () => {
    expect(composeTask(" ler ", null)).toBe("ler");
    expect(composeTask("ler", { url: "https://x.y", title: "Vaga" })).toBe(
      "[Aba atual: Vaga — https://x.y]\nler",
    );
  });
});

describe("fila de candidaturas no painel", () => {
  it("normaliza o resumo e monta a linha compacta", async () => {
    const { normalizeQueue, queueLine } = await import("../lib/tasks-api");
    const q = normalizeQueue({
      state: "running",
      total: 10,
      done: 4,
      submitted: 3,
      awaitingReview: 1,
      failed: 0,
    });
    expect(queueLine(q)).toBe("Fila: 4/10 · 3 enviadas · 1 p/ revisar · 0 falhas");
    expect(queueLine(normalizeQueue({ state: "idle" }))).toBeNull();
    expect(queueLine(null)).toBeNull();
    const paused = normalizeQueue({
      state: "paused",
      total: 5,
      done: 2,
      reason: "CAPTCHA em Acme",
    });
    expect(queueLine(paused)).toContain("Fila pausada");
    expect(queueLine(paused)).toContain("CAPTCHA em Acme");
  });
});
