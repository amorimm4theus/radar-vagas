import type { Job } from "@radar/contracts";
import type { BrowserDriver, JobRepository, Logger } from "@radar/core";
import { createClient } from "../src/client.js";
import type { AgentDeps } from "../src/loop.js";
import type { LlmConfig } from "../src/types.js";

export type Reply = {
  tool?: Array<{ name: string; args: unknown }>;
  content?: string;
  usage?: [number, number];
};

/** Servidor OpenAI-compatível falso via fetch injetado. */
export function fakeLlm(replies: Reply[]) {
  const requests: Array<Record<string, unknown>> = [];
  let i = 0;
  const fetchImpl = (async (_url: unknown, init?: { body?: string }) => {
    const body = JSON.parse(init?.body ?? "{}") as Record<string, unknown>;
    requests.push(body);
    const r = replies[Math.min(i++, replies.length - 1)] as Reply;
    const message = {
      role: "assistant",
      content: r.content ?? null,
      ...(r.tool
        ? {
            tool_calls: r.tool.map((t, n) => ({
              id: `c${i}_${n}`,
              type: "function",
              function: {
                name: t.name,
                arguments: typeof t.args === "string" ? t.args : JSON.stringify(t.args),
              },
            })),
          }
        : {}),
    };
    const [p, c] = r.usage ?? [10, 5];
    return new Response(
      JSON.stringify({
        id: "x",
        object: "chat.completion",
        created: 0,
        model: "m",
        choices: [{ index: 0, finish_reason: "stop", message }],
        usage: { prompt_tokens: p, completion_tokens: c, total_tokens: p + c },
      }),
      { headers: { "content-type": "application/json" } },
    );
  }) as unknown as typeof fetch;
  return { fetchImpl, requests };
}

export function fakeBrowser(
  over: Partial<BrowserDriver> = {},
): BrowserDriver & { calls: string[] } {
  const calls: string[] = [];
  const b: BrowserDriver = {
    isConnected: () => true,
    listTabs: async () => [{ tabId: 1, url: "https://a.com", title: "A" }],
    openTab: async () => 1,
    navigate: async () => {},
    snapshot: async (tabId) => ({
      tabId,
      url: "https://a.com/vaga",
      title: "Vaga",
      text: "texto",
      elements: [{ ref: "e1", role: "button", name: "Ok" }],
      truncated: false,
    }),
    click: async (_t, r) => {
      calls.push(`click ${r}`);
    },
    fill: async () => {},
    select: async () => {},
    upload: async (_t, r, p) => {
      calls.push(`upload ${r} ${p}`);
    },
    requestHumanReview: async () => {},
    ...over,
  };
  return Object.assign(b, { calls });
}

export function fakeJobs(): JobRepository {
  const store = new Map<string, Job>();
  return {
    upsertMany: async () => ({ inserted: 0, updated: 0 }),
    list: async () => ({ items: [...store.values()], total: store.size }),
    get: async (id) => store.get(id) ?? null,
    updateStatus: async () => null,
    all: async () => [...store.values()],
  };
}

export const silentLogger = (events: Array<[string, string, unknown]> = []): Logger => ({
  debug: () => {},
  info: (s, m, d) => void events.push([s, m, d]),
  warn: (s, m, d) => void events.push([s, m, d]),
  error: (s, m, d) => void events.push([s, m, d]),
});

export function makeDeps(
  replies: Reply[],
  over: Partial<AgentDeps> = {},
  cfg: Partial<LlmConfig> = {},
) {
  const llm = fakeLlm(replies);
  const config: LlmConfig = {
    baseURL: "http://fake/v1",
    apiKey: "k",
    modelLarge: "big",
    planner: false,
    ...cfg,
  };
  const events: Array<[string, string, unknown]> = [];
  const deps: AgentDeps = {
    browser: fakeBrowser(),
    jobs: fakeJobs(),
    human: { ask: async () => "resposta" },
    resumes: { cv: "/home/u/cv.pdf" },
    client: createClient(config, llm.fetchImpl),
    config,
    logger: silentLogger(events),
    // sem esperas reais nos testes: URL estável e pausas são testadas à parte
    nav: { stableMs: 0, probeMs: 0 },
    pacing: { maxMs: 0 },
    ...over,
  };
  return { deps, llm, events };
}
