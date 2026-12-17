import { buildServer, type RadarApp, type ServerDeps } from "../src/server.js";

/** Injeta o cabeçalho que o servidor exige em rotas de escrita (anti-CSRF), como os clientes reais. */
export function trusted(app: RadarApp): RadarApp {
  const orig = app.inject.bind(app) as (o?: unknown) => unknown;
  (app as { inject: unknown }).inject = (opts?: unknown) => {
    if (opts === undefined) return orig();
    const o = (typeof opts === "string" ? { url: opts } : opts) as {
      headers?: Record<string, string>;
    };
    return orig({ ...o, headers: { "x-radar-client": "1", ...o.headers } });
  };
  return app;
}

export async function buildTrusted(deps: ServerDeps): Promise<RadarApp> {
  return trusted(await buildServer(deps));
}

// --- Montagem de apps de teste (armazenamento em memória, sem Host guard, fecha sozinho) ---
import { tmpdir } from "node:os";
import { BrowserBridge } from "@radar/browser-bridge";
import type { Clock, JobRepository, Logger } from "@radar/core";
import { createSqlStorage } from "@radar/storage-sql";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach } from "vitest";
import { type IntegrationDeps, registerIntegrations } from "../src/integrations.js";

export const fixedClock: Clock = {
  now: () => new Date("2026-12-15T10:00:00Z"),
  sleep: async () => {},
};
export const noopLogger: Logger = { debug() {}, info() {}, warn() {}, error() {} };
export const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));
export const LLM = { baseURL: "http://x", apiKey: "", modelLarge: "m" };

const open: Array<{ close(): Promise<unknown> }> = [];
afterEach(async () => {
  while (open.length) await open.pop()?.close();
});

/** App completo com SQLite em memória. `over` sobrescreve qualquer dependência. */
export async function makeApp(over: Partial<ServerDeps> = {}) {
  const storage = await createSqlStorage("sqlite::memory:");
  const app = await buildTrusted({
    ...storage,
    sources: [],
    clock: fixedClock,
    hostGuard: false,
    importDir: tmpdir(),
    ...over,
  });
  open.push(app);
  return { app, storage };
}

/** Fastify só com as rotas de integração (ponte de navegador falsa, sem conexão). */
export function makeIntegrationApp(over: Partial<IntegrationDeps> = {}): {
  app: FastifyInstance;
  flush(): Promise<void>;
} {
  const app = Fastify();
  const { flush } = registerIntegrations(app, {
    bridge: new BrowserBridge({ token: "x".repeat(32) }),
    jobs: {} as JobRepository,
    logger: noopLogger,
    llm: null,
    resumes: {},
    profileText: async () => "{}",
    ...over,
  });
  open.push(app);
  return { app, flush };
}

/** Registra um app criado à mão para ser fechado ao fim do teste. */
export const track = <T extends { close(): Promise<unknown> }>(app: T): T => {
  open.push(app);
  return app;
};
