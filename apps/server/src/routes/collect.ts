// Rotas de coleta: fontes, disparo (uma por vez), histórico, logs e stream SSE de logs.
import { randomUUID } from "node:crypto";
import { SearchQuery } from "@radar/contracts";
import {
  type Clock,
  collectJobs,
  type JobRepository,
  type JobSource,
  type Logger,
  type LogStore,
} from "@radar/core";
import type { ProfileStore, RunStore } from "@radar/storage-sql";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { LogBus } from "../bus.js";
import { openSse, sseEvent } from "../http.js";

const CollectBody = SearchQuery.extend({ sources: z.array(z.string()).optional() });
const LogsQuery = z.object({
  limit: z.coerce.number().int().positive().max(1000).default(100),
  scope: z.string().optional(),
});

export function registerCollectRoutes(
  app: FastifyInstance,
  deps: {
    jobs: JobRepository;
    logs: LogStore;
    runs: RunStore;
    profile: ProfileStore;
    sources: JobSource[];
    clock: Clock;
    logger: Logger;
    bus: LogBus;
  },
): { whenIdle(): Promise<void> } {
  const { jobs, logs, runs, profile, sources: allSources, clock, logger, bus } = deps;
  let current: Promise<void> | null = null;
  let busy = false;

  app.get("/api/sources", async () =>
    allSources.map((s) => ({ id: s.id, label: s.label, enabled: true })),
  );

  app.post("/api/collect", async (req, reply) => {
    const body = CollectBody.parse(req.body);
    if (busy) return reply.code(409).send({ error: "já existe uma coleta em andamento" });
    busy = true;
    const { sources: wanted, ...query } = body;
    const sources = wanted ? allSources.filter((s) => wanted.includes(s.id)) : allSources;
    const runId = randomUUID();
    try {
      await runs.start({ id: runId, startedAt: clock.now().toISOString(), query });
    } catch (err) {
      busy = false;
      throw err;
    }
    logger.info("collect", "coleta iniciada", { runId, keywords: query.keywords });
    const job = (async () => {
      try {
        const result = await collectJobs(
          { sources, repo: jobs, logger, clock, profile: () => profile.get() },
          query,
        );
        await runs.finish(runId, clock.now().toISOString(), result);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        logger.error("collect", `coleta falhou: ${message}`, { runId });
        await runs.finish(runId, clock.now().toISOString(), { error: message });
      }
    })();
    current = job.finally(() => {
      current = null;
      busy = false;
    });
    return reply.code(202).send({ runId });
  });

  app.get("/api/runs", async () => runs.recent(20));

  app.get("/api/logs", async (req) => {
    const q = LogsQuery.parse(req.query);
    return logs.recent(q.limit, q.scope);
  });

  app.get("/api/logs/stream", (_req, reply) => {
    let unsubscribe = () => {};
    const write = openSse(reply, () => unsubscribe());
    unsubscribe = bus.subscribe((e) => write(sseEvent("log", e)));
  });

  return { whenIdle: async () => void (await current) };
}
