// Monta o servidor Fastify: guardas (Host, CSRF), erros, rotas por feature e portal estático.
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import fastifyStatic from "@fastify/static";
import type { Clock, JobRepository, JobSource, Logger, LogStore } from "@radar/core";
import type { AgentRunStore, ProfileStore, RunStore } from "@radar/storage-sql";
import Fastify, { type FastifyInstance } from "fastify";
import { AutoSubmitService } from "./auto-submit.js";
import { LogBus } from "./bus.js";
import { addCsrfGuard, addErrorHandler, addHostGuard } from "./http.js";
import { createLogger } from "./logger.js";
import { registerCollectRoutes } from "./routes/collect.js";
import { registerDataRoutes } from "./routes/data.js";
import { registerJobRoutes } from "./routes/jobs.js";
import { registerProfileRoutes } from "./routes/profile.js";

export interface ServerDeps {
  jobs: JobRepository;
  logs: LogStore;
  runs: RunStore;
  profile: ProfileStore;
  sources: JobSource[];
  /** Opcionais: entram no backup/restauração quando presentes. */
  agentRuns?: AgentRunStore;
  siteNotes?: {
    list(): Promise<Array<{ domain: string; note: string; createdAt: string }>>;
    add(domain: string, note: string): Promise<void>;
  };
  clock?: Clock;
  version?: string;
  /** Pasta do portal web compilado; servido se existir. */
  staticDir?: string;
  /** Logger pino (stdout). Omitido nos testes. */
  pino?: Parameters<typeof createLogger>[0]["pino"];
  bus?: LogBus;
  /** Porta em que o servidor escuta; usada pela checagem do cabeçalho Host. */
  port?: number;
  /** Rejeita Host inesperado (anti DNS rebinding). Padrão: ligado. */
  hostGuard?: boolean;
  /** Pasta permitida para importar arquivos legados. Padrão: home do usuário. */
  importDir?: string;
}

export type RadarApp = FastifyInstance & {
  /** Resolve quando não há coleta em andamento (útil em testes). */
  whenIdle(): Promise<void>;
  logger: Logger;
  bus: LogBus;
  autoSubmit: AutoSubmitService;
};

const defaultClock: Clock = {
  now: () => new Date(),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
};

export async function buildServer(deps: ServerDeps): Promise<RadarApp> {
  const clock = deps.clock ?? defaultClock;
  const bus = deps.bus ?? new LogBus();
  const logger = createLogger({
    store: deps.logs,
    bus,
    clock,
    ...(deps.pino ? { pino: deps.pino } : {}),
  });
  const app = Fastify({ logger: false }) as unknown as RadarApp;
  const port = deps.port ?? 4319;

  if (deps.hostGuard !== false) addHostGuard(app, port);
  await addCsrfGuard(app, port);
  addErrorHandler(app, logger);

  const autoSubmit = new AutoSubmitService(deps.profile, deps.jobs, clock);
  app.decorate("logger", logger);
  app.decorate("bus", bus);
  app.autoSubmit = autoSubmit;

  app.get("/api/health", async () => ({ ok: true, version: deps.version ?? "0.1.0" }));
  registerJobRoutes(app, deps.jobs);
  registerProfileRoutes(app, { profile: deps.profile, jobs: deps.jobs, autoSubmit });
  const collect = registerCollectRoutes(app, { ...deps, clock, logger, bus });
  app.decorate("whenIdle", collect.whenIdle);
  registerDataRoutes(app, { ...deps, clock, logger });

  const staticDir = deps.staticDir ? resolve(deps.staticDir) : undefined;
  if (staticDir && existsSync(staticDir)) {
    await app.register(fastifyStatic, { root: staticDir });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith("/api/")) return reply.code(404).send({ error: "não encontrado" });
      return reply.sendFile("index.html");
    });
  }

  return app;
}
