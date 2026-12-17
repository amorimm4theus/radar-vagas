import type OpenAI from "openai";
import { describe, expect, it } from "vitest";
import { runAgent } from "../src/index.js";

describe("cancelamento", () => {
  it("para antes do próximo passo quando o sinal é abortado", async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    const client = {
      chat: {
        completions: {
          create: async () => {
            throw new Error("não deveria chamar");
          },
        },
      },
    } as unknown as OpenAI;
    const r = await runAgent(
      {
        client,
        config: { baseURL: "http://x", apiKey: "", modelLarge: "m" },
        logger: { debug() {}, info() {}, warn() {}, error() {} },
        browser: {} as never,
        jobs: {} as never,
        human: { ask: async () => "" },
        resumes: {},
        signal: ctrl.signal,
      },
      "tarefa",
    );
    expect(r.status).toBe("cancelled");
  });
});
