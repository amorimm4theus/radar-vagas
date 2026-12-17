#!/usr/bin/env node
import type { Logger } from "@radar/core";
import { createClient } from "./client.js";
import { type AgentDeps, runAgent } from "./loop.js";
import { MemoryAnswers } from "./memory.js";
import type { BrowserDriver, JobRepository } from "./types.js";

const logger: Logger = {
  debug: () => {},
  info: (s, m, d) => console.error(`[${s}] ${m}`, d ?? ""),
  warn: (s, m, d) => console.error(`[${s}] WARN ${m}`, d ?? ""),
  error: (s, m, d) => console.error(`[${s}] ERRO ${m}`, d ?? ""),
};

// TODO: ligar o BrowserDriver real (extensão/CDP) e o JobRepository (SQLite) aqui.
function fakeDrivers(): { browser: BrowserDriver; jobs: JobRepository } {
  const nope = async (): Promise<never> => {
    throw new Error("driver não ligado (TODO)");
  };
  const browser: BrowserDriver = {
    isConnected: () => false,
    listTabs: async () => [],
    openTab: nope,
    navigate: nope,
    snapshot: nope,
    click: nope,
    fill: nope,
    select: nope,
    upload: nope,
    requestHumanReview: nope,
  };
  const jobs: JobRepository = {
    upsertMany: async () => ({ inserted: 0, updated: 0 }),
    list: async () => ({ items: [], total: 0 }),
    get: async () => null,
    updateStatus: async () => null,
    all: async () => [],
  };
  return { browser, jobs };
}

export function depsFromEnv(env = process.env): AgentDeps {
  const config = {
    baseURL: env.LLM_BASE_URL ?? "http://localhost:20128/v1",
    apiKey: env.LLM_API_KEY ?? "",
    modelLarge: env.LLM_MODEL_LARGE ?? "",
    modelSmall: env.LLM_MODEL_SMALL || undefined,
  };
  return {
    ...fakeDrivers(),
    human: {
      ask: async (q) => {
        throw new Error(`sem humano ligado: ${q}`);
      },
    },
    resumes: {},
    answers: new MemoryAnswers(),
    client: createClient(config),
    config,
    logger,
  };
}

const task = process.argv.slice(2).join(" ");
if (import.meta.url === `file://${process.argv[1]}`) {
  if (!task) {
    console.error('uso: radar-agent "<tarefa>"');
    process.exit(2);
  }
  const r = await runAgent(depsFromEnv(), task);
  console.log(r.summary);
  process.exit(r.status === "finished" ? 0 : 1);
}
