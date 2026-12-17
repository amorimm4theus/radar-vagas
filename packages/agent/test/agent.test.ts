import { BlockedError } from "@radar/core";
import { describe, expect, it } from "vitest";
import { compactSnapshots } from "../src/compact.js";
import { extractJobFields } from "../src/extract.js";
import { runAgent } from "../src/loop.js";
import { MemoryAnswers, MemoryCache } from "../src/memory.js";
import { buildRegistry, toOpenAITools } from "../src/registry.js";
import { parseLooseJson, truncate } from "../src/text.js";
import { fakeBrowser, fakeJobs, makeDeps } from "./helpers.js";

type Msgs = Array<{ role: string; content: string }>;
const lastMsgs = (r: Array<Record<string, unknown>>, n = -1) => r.at(n)?.messages as Msgs;

describe("loop", () => {
  it("tool call -> resultado -> finish", async () => {
    const { deps, llm } = makeDeps([
      { tool: [{ name: "list_tabs", args: {} }] },
      { tool: [{ name: "finish", args: { summary: "pronto" } }] },
    ]);
    const r = await runAgent(deps, "tarefa");
    expect(r.status).toBe("finished");
    expect(r.summary).toBe("pronto");
    expect(r.steps).toBe(2);
    const msgs = lastMsgs(llm.requests);
    expect(msgs.some((m) => m.role === "tool" && m.content.includes("https://a.com"))).toBe(true);
  });

  it("para sem tool calls: texto vira resposta final, vazio vira no_tool_calls", async () => {
    const { deps } = makeDeps([{ content: "oi" }]);
    expect((await runAgent(deps, "t")).status).toBe("finished");
    const { deps: d2 } = makeDeps([{ content: "" }]);
    expect((await runAgent(d2, "t")).status).toBe("no_tool_calls");
  });

  it("respeita maxSteps", async () => {
    const { deps } = makeDeps([{ tool: [{ name: "list_tabs", args: {} }] }], {}, { maxSteps: 3 });
    const r = await runAgent(deps, "t");
    expect(r.status).toBe("max_steps");
    expect(r.steps).toBe(3);
  });

  it("JSON malformado: erro volta ao modelo e a chamada corrigida funciona", async () => {
    const { deps, llm } = makeDeps([
      { tool: [{ name: "navigate", args: "{tabId: 1}" }] }, // reparável, mas falta url
      { tool: [{ name: "navigate", args: "isso nao e json" }] },
      { tool: [{ name: "navigate", args: "{'tabId': 1, 'url': 'https://x.com',}" }] },
      { tool: [{ name: "finish", args: { summary: "ok" } }] },
    ]);
    const r = await runAgent(deps, "t");
    expect(r.status).toBe("finished");
    const tools = lastMsgs(llm.requests).filter((m) => m.role === "tool");
    expect(tools[0]?.content).toContain("validação");
    expect(tools[0]?.content).toContain("url");
    expect(tools[1]?.content).toContain("não são JSON válido");
    expect(tools[2]?.content).toBe("ok");
  });

  it("modo json (fallback)", async () => {
    const { deps, llm } = makeDeps(
      [
        { content: 'Vou listar:\n```json\n{"tool":"list_tabs","args":{}}\n```' },
        { content: "sem formato" },
        { content: '```json\n{"tool":"finish","args":{"summary":"feito"}}\n```' },
      ],
      {},
      { toolMode: "json" },
    );
    const r = await runAgent(deps, "t");
    expect(r.status).toBe("finished");
    expect(r.summary).toBe("feito");
    expect(llm.requests[0]?.tools).toBeUndefined();
    expect(lastMsgs(llm.requests, 0)[0]?.content).toContain("list_tabs");
    expect(lastMsgs(llm.requests).some((m) => m.content.startsWith("Resultado de list_tabs"))).toBe(
      true,
    );
  });

  it("BlockedError interrompe o loop", async () => {
    const browser = fakeBrowser({
      snapshot: async () => {
        throw new BlockedError("linkedin", "captcha");
      },
    });
    const { deps, llm } = makeDeps(
      [
        { tool: [{ name: "snapshot", args: { tabId: 1 } }] },
        { tool: [{ name: "finish", args: { summary: "x" } }] },
      ],
      { browser },
    );
    const r = await runAgent(deps, "t");
    expect(r.status).toBe("blocked");
    expect(r.summary).toContain("bloqueado, ação humana necessária");
    expect(llm.requests).toHaveLength(1);
  });

  it("soma uso de tokens e emite eventos com escopo agent", async () => {
    const { deps, events } = makeDeps([
      { tool: [{ name: "list_tabs", args: {} }], usage: [100, 10] },
      { tool: [{ name: "finish", args: { summary: "a" } }], usage: [200, 20] },
    ]);
    const r = await runAgent(deps, "t");
    expect(r.usage).toEqual({ promptTokens: 300, completionTokens: 30, calls: 2 });
    expect(events.length).toBeGreaterThanOrEqual(3);
    expect(events.every((e) => e[0] === "agent")).toBe(true);
  });

  it("compacta histórico: só o último snapshot fica completo", async () => {
    const snap = { name: "snapshot", args: { tabId: 1, full: true } };
    const { deps, llm } = makeDeps([
      { tool: [snap] },
      { tool: [snap] },
      { tool: [snap] },
      { tool: [{ name: "finish", args: { summary: "x" } }] },
    ]);
    await runAgent(deps, "t");
    const tools = lastMsgs(llm.requests).filter((m) => m.role === "tool");
    expect(tools).toHaveLength(3);
    expect(tools[0]?.content).toBe("[snapshot antigo] url=https://a.com/vaga elementos=1");
    expect(tools[1]?.content).toBe("[snapshot antigo] url=https://a.com/vaga elementos=1");
    expect(tools[2]?.content).toContain("texto");
  });

  it("trunca resultados grandes", async () => {
    const browser = fakeBrowser({
      listTabs: async () => [{ tabId: 1, url: "x".repeat(500), title: "t" }],
    });
    const { deps, llm } = makeDeps(
      [
        { tool: [{ name: "list_tabs", args: {} }] },
        { tool: [{ name: "finish", args: { summary: "x" } }] },
      ],
      { browser },
      { maxToolChars: 100 },
    );
    await runAgent(deps, "t");
    const t = lastMsgs(llm.requests).find((m) => m.role === "tool");
    expect(t?.content).toContain("[...truncado");
    expect(t?.content.length).toBeLessThan(200);
  });

  it("prefixo do system prompt é estável entre execuções", async () => {
    const a = makeDeps([{ content: "x" }]);
    const b = makeDeps([{ content: "y" }]);
    await runAgent(a.deps, "tarefa 1");
    await runAgent(b.deps, "tarefa 2");
    expect(lastMsgs(a.llm.requests)[0]).toEqual(lastMsgs(b.llm.requests)[0]);
  });
});

describe("registry", () => {
  const { deps } = makeDeps([]);
  const tools = buildRegistry(deps);

  it("não tem ferramenta de envio", () => {
    expect(tools.map((t) => t.name).filter((n) => /submit|send|enviar|apply/i.test(n))).toEqual([]);
    expect(tools.map((t) => t.name)).toContain("request_human_review");
  });

  it("schemas são planos (sem oneOf/$ref)", () => {
    const s = JSON.stringify(toOpenAITools(tools));
    expect(s).not.toMatch(/oneOf|\$ref|anyOf/);
  });

  it("upload_resume rejeita ids desconhecidos e aceita os da allowlist", async () => {
    const browser = fakeBrowser();
    const t = buildRegistry({ ...deps, browser }).find((x) => x.name === "upload_resume");
    expect(await t?.handler({ tabId: 1, ref: "e1", resumeId: "/etc/passwd" })).toContain(
      "não permitido",
    );
    expect(await t?.handler({ tabId: 1, ref: "e1", resumeId: "constructor" })).toContain(
      "não permitido",
    );
    expect(browser.calls).toEqual([]);
    expect(await t?.handler({ tabId: 1, ref: "e1", resumeId: "cv" })).toBe("ok");
    expect(browser.calls).toEqual(["upload e1 /home/u/cv.pdf"]);
  });

  it("ask_user usa a memória de respostas", async () => {
    let asked = 0;
    const answers = new MemoryAnswers();
    const human = {
      ask: async () => {
        asked++;
        return { answer: "5 anos", remember: true };
      },
    };
    const t = buildRegistry({ ...deps, human, answers, jobs: fakeJobs() }).find(
      (x) => x.name === "ask_user",
    );
    expect(await t?.handler({ question: "Anos de experiência?" })).toBe("5 anos");
    expect(await t?.handler({ question: "  anos de EXPERIÊNCIA? " })).toBe("5 anos");
    expect(asked).toBe(1);
  });
});

describe("texto", () => {
  it("truncate", () => {
    expect(truncate("abc", 5)).toBe("abc");
    expect(truncate("abcdef", 3)).toContain("[...truncado");
  });
  it("parseLooseJson repara erros comuns", () => {
    expect(parseLooseJson('```json\n{"a":1,}\n```')).toEqual({ a: 1 });
    expect(parseLooseJson("{a: 'b'}")).toEqual({ a: "b" });
    expect(parseLooseJson('texto {"a":1} fim')).toEqual({ a: 1 });
    expect(() => parseLooseJson("nada")).toThrow();
  });
  it("compactSnapshots não muta a entrada", () => {
    const m = [
      { role: "tool", content: "[snapshot] url=u elementos=2\nx" },
      { role: "tool", content: "[snapshot] url=v elementos=3\ny" },
    ];
    const out = compactSnapshots(m);
    expect(m[0]?.content).toContain("x");
    expect(out[0]?.content).toBe("[snapshot antigo] url=u elementos=2");
  });
});

describe("extractJobFields", () => {
  const reply =
    '```json\n{"title":"Dev","company":"ACME","salary":"R$ 8k","mode":"remoto","requirements":["PHP"],"questions":[]}\n```';

  it("usa modelSmall e cacheia por conteúdo", async () => {
    const { deps, llm } = makeDeps([{ content: reply }], {}, { modelSmall: "small" });
    const cache = new MemoryCache();
    const a = await extractJobFields({ client: deps.client, config: deps.config, cache }, "vaga X");
    const b = await extractJobFields({ client: deps.client, config: deps.config, cache }, "vaga X");
    expect(a).toEqual(b);
    expect(a.company).toBe("ACME");
    expect(llm.requests).toHaveLength(1);
    expect(llm.requests[0]?.model).toBe("small");
  });

  it("cai para o modelo grande sem modelSmall", async () => {
    const { deps, llm } = makeDeps([{ content: reply }]);
    await extractJobFields({ client: deps.client, config: deps.config }, "outra vaga", "https://u");
    expect(llm.requests[0]?.model).toBe("big");
  });
});

describe("guardas de segurança", () => {
  const snapBrowser = (name: string, role = "button") =>
    fakeBrowser({
      snapshot: async (tabId) => ({
        tabId,
        url: "https://a.com/f",
        title: "F",
        text: "t",
        elements: [{ ref: "e1", role, name }],
        truncated: false,
      }),
    });

  it.each([
    "Enviar candidatura",
    "Submit",
    "Candidatar-se",
    "Apply now",
    "Finalizar",
    "Send",
    "Aplicar",
    "Candidatura simplificada",
    "Salvar",
    "Done",
    "Publicar",
    "",
  ])("click recusa botão de envio: %s", async (name) => {
    const browser = snapBrowser(name);
    const reg = buildRegistry({ ...makeDeps([]).deps, browser });
    await reg.find((t) => t.name === "snapshot")?.handler({ tabId: 1 });
    const out = await reg.find((t) => t.name === "click")?.handler({ tabId: 1, ref: "e1" });
    expect(out).toContain("recusado");
    expect(browser.calls).toEqual([]);
  });

  it("click recusa input submit e ref sem snapshot, e aceita botão comum", async () => {
    const b1 = snapBrowser("Ir", "submit");
    const reg = buildRegistry({ ...makeDeps([]).deps, browser: b1 });
    const click = reg.find((t) => t.name === "click");
    expect(await click?.handler({ tabId: 1, ref: "e1" })).toContain("snapshot");
    await reg.find((t) => t.name === "snapshot")?.handler({ tabId: 1 });
    expect(await click?.handler({ tabId: 1, ref: "e1" })).toContain("recusado");
    const b2 = snapBrowser("Próximo");
    const reg2 = buildRegistry({ ...makeDeps([]).deps, browser: b2 });
    await reg2.find((t) => t.name === "snapshot")?.handler({ tabId: 1 });
    expect(await reg2.find((t) => t.name === "click")?.handler({ tabId: 1, ref: "e1" })).toBe("ok");
    expect(b2.calls).toEqual(["click e1"]);
  });

  it("request_human_review termina o loop com awaiting_human", async () => {
    const { deps, llm } = makeDeps([
      { tool: [{ name: "request_human_review", args: { tabId: 1, message: "revise" } }] },
    ]);
    const r = await runAgent(deps, "t");
    expect(r.status).toBe("awaiting_human");
    expect(llm.requests).toHaveLength(1);
  });

  it.each([
    "file:///etc/passwd",
    "javascript:alert(1)",
    "data:text/html,x",
    "chrome://settings",
    "http://localhost:3000",
    "http://127.0.0.1/",
    "http://192.168.0.5/",
    "http://10.0.0.1/",
    "http://172.20.1.1/",
    "http://169.254.169.254/",
    "http://[::1]/",
    "nao-url",
  ])("open_tab/navigate rejeitam %s", async (url) => {
    const reg = buildRegistry(makeDeps([]).deps);
    for (const [name, args] of [
      ["open_tab", { url }],
      ["navigate", { tabId: 1, url }],
    ] as const) {
      const t = reg.find((x) => x.name === name);
      expect(t?.schema.safeParse(args).success).toBe(false);
    }
  });

  it("aceita https público", () => {
    const t = buildRegistry(makeDeps([]).deps).find((x) => x.name === "open_tab");
    expect(t?.schema.safeParse({ url: "https://gupy.io/vaga" }).success).toBe(true);
  });
});

describe("robustez", () => {
  it("compacta snapshot também no modo json", async () => {
    const snap = '```json\n{"tool":"snapshot","args":{"tabId":1,"full":true}}\n```';
    const { deps, llm } = makeDeps(
      [
        { content: snap },
        { content: snap },
        { content: '```json\n{"tool":"finish","args":{"summary":"x"}}\n```' },
      ],
      {},
      { toolMode: "json" },
    );
    await runAgent(deps, "t");
    const res = lastMsgs(llm.requests).filter((m) => m.content.startsWith("Resultado de snapshot"));
    expect(res[0]?.content).toBe(
      "Resultado de snapshot:\n[snapshot antigo] url=https://a.com/vaga elementos=1",
    );
    expect(res[1]?.content).toContain("texto");
  });

  it("responde tool_call não-função para manter a requisição válida", async () => {
    const llm = makeDeps([{ tool: [{ name: "finish", args: { summary: "x" } }] }]);
    // resposta com tool_call de tipo custom seguida de finish
    const calls: unknown[] = [];
    let n = 0;
    const fetchImpl = (async (_u: unknown, init?: { body?: string }) => {
      calls.push(JSON.parse(init?.body ?? "{}"));
      const message =
        n++ === 0
          ? {
              role: "assistant",
              content: null,
              tool_calls: [{ id: "z1", type: "custom", custom: { name: "x", input: "" } }],
            }
          : {
              role: "assistant",
              content: null,
              tool_calls: [
                {
                  id: "z2",
                  type: "function",
                  function: { name: "finish", arguments: '{"summary":"ok"}' },
                },
              ],
            };
      return new Response(
        JSON.stringify({
          id: "x",
          object: "chat.completion",
          created: 0,
          model: "m",
          choices: [{ index: 0, finish_reason: "stop", message }],
        }),
        { headers: { "content-type": "application/json" } },
      );
    }) as unknown as typeof fetch;
    const { createClient } = await import("../src/client.js");
    const deps = { ...llm.deps, client: createClient(llm.deps.config, fetchImpl) };
    const r = await runAgent(deps, "t");
    expect(r.status).toBe("finished");
    const tool = (calls[1] as { messages: Msgs }).messages.find((m) => m.role === "tool");
    expect(tool?.content).toContain("tipo não suportado");
  });
});

describe("cache", () => {
  it("MemoryCache é limitado (LRU)", async () => {
    const c = new MemoryCache(2);
    await c.set("a", "1");
    await c.set("b", "2");
    await c.get("a");
    await c.set("c", "3");
    expect(await c.get("b")).toBeUndefined();
    expect(await c.get("a")).toBe("1");
  });

  it("chave é hash do conteúdo, não a URL; entrada corrompida é ignorada", async () => {
    const reply = '{"title":"Dev","company":"ACME"}';
    const { deps, llm } = makeDeps([{ content: reply }]);
    const store = new Map<string, string>();
    const cache = {
      get: async (k: string) => store.get(k),
      set: async (k: string, v: string) => void store.set(k, v),
    };
    await extractJobFields(
      { client: deps.client, config: deps.config, cache },
      "texto A",
      "https://u",
    );
    const [key] = [...store.keys()];
    expect(key).toMatch(/^extract:[0-9a-f]{64}$/);
    store.set(key as string, "{lixo");
    const f = await extractJobFields(
      { client: deps.client, config: deps.config, cache },
      "texto A",
      "https://u",
    );
    expect(f.title).toBe("Dev");
    expect(llm.requests).toHaveLength(2);
  });
});
