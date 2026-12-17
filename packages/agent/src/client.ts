import OpenAI from "openai";
import type { LlmConfig } from "./types.js";

export function createClient(cfg: LlmConfig, fetchImpl?: typeof fetch): OpenAI {
  return new OpenAI({
    baseURL: cfg.baseURL,
    apiKey: cfg.apiKey || "sem-chave",
    maxRetries: 0,
    ...(fetchImpl ? { fetch: fetchImpl } : {}),
  });
}
