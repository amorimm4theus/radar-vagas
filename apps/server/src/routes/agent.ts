// Rotas do agente de IA: tarefas em paralelo, respostas, parada, SSE e as rotas antigas
// (que apontam para a tarefa mais recente).
import type { LlmConfig } from "@radar/agent";
import type { BrowserBridge } from "@radar/browser-bridge";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { type ApplyQueue, QueueBusyError, QueuePausedError } from "../apply-queue.js";
import { openSse, sseEvent } from "../http.js";
import { RunLimitError, type RunManager } from "../runs.js";

const RunBody = z.object({ task: z.string().trim().min(3).max(2000) });
const QueueBody = z.object({
  minScore: z.number().int().min(0).max(100).optional(),
  max: z.number().int().min(1).max(100).optional(),
  sources: z.array(z.string().min(1).max(60)).max(20).optional(),
  /** Retoma explicitamente uma fila pausada por bloqueio. */
  resume: z.boolean().optional(),
});
const AnswerBody = z.object({
  questionId: z.number().int(),
  answer: z.string().trim().min(1).max(2000),
  remember: z.boolean().optional(),
});
const LegacyAnswerBody = z.object({
  id: z.number().int(),
  answer: z.string().trim().min(1).max(2000),
  remember: z.boolean().optional(),
});
const NOT_FOUND = { error: "Tarefa não encontrada." };
const NOT_CONFIGURED = {
  error: "Modo IA não configurado (LLM_BASE_URL e LLM_MODEL_LARGE no .env).",
};
const TASK_INVALID = { error: "Descreva a tarefa (mínimo 3 caracteres)." };
const NOT_PENDING = { error: "Essa pergunta não está mais pendente." };

export function registerAgentRoutes(
  app: FastifyInstance,
  deps: {
    manager: RunManager;
    llm: LlmConfig | null;
    bridge: BrowserBridge;
    maxRuns: number;
  },
): void {
  const { manager, llm, bridge } = deps;

  app.post("/api/agent/runs", async (req, reply) => {
    if (!llm) return reply.code(400).send(NOT_CONFIGURED);
    const body = RunBody.safeParse(req.body);
    if (!body.success) return reply.code(400).send(TASK_INVALID);
    try {
      return reply.code(202).send({ id: manager.start(body.data.task) });
    } catch (err) {
      if (err instanceof RunLimitError) return reply.code(429).send({ error: err.message });
      throw err;
    }
  });

  app.get("/api/agent/runs", async () => manager.list());

  app.get<{ Params: { id: string } }>("/api/agent/runs/:id", async (req, reply) => {
    const run = await manager.get(req.params.id);
    return run ?? reply.code(404).send(NOT_FOUND);
  });

  app.post<{ Params: { id: string } }>("/api/agent/runs/:id/answer", async (req, reply) => {
    const body = AnswerBody.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Resposta inválida." });
    const r = manager.answer(
      req.params.id,
      body.data.questionId,
      body.data.answer,
      body.data.remember,
    );
    if (r === "unknown") return reply.code(404).send(NOT_FOUND);
    if (r === "stale") return reply.code(409).send(NOT_PENDING);
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>("/api/agent/runs/:id/stop", async (req, reply) => {
    const r = manager.stop(req.params.id);
    if (r === "unknown") return reply.code(404).send(NOT_FOUND);
    if (r === "not_running") return reply.code(409).send({ error: "Essa tarefa já terminou." });
    return { ok: true };
  });

  app.get<{ Params: { id: string } }>("/api/agent/runs/:id/stream", async (req, reply) => {
    const id = req.params.id;
    const backlog = manager.events(id);
    if (!backlog) {
      const past = await manager.get(id);
      if (!past) return reply.code(404).send(NOT_FOUND);
      // Só existe no histórico: sem eventos para reenviar; informa o desfecho e fecha.
      const write = openSse(reply, () => {});
      write(sseEvent("done", { runId: id, status: past.status, summary: past.summary }));
      reply.raw.end();
      return;
    }
    let unsubscribe = () => {};
    const write = openSse(reply, () => unsubscribe());
    const send = (e: object) => write(sseEvent("step", { runId: id, ...e }));
    // Assina antes de reenviar o histórico para não perder eventos; o replay é síncrono.
    unsubscribe = manager.subscribe((rid, e) => {
      if (rid === id) send(e);
    });
    for (const e of backlog) send(e);
  });

  app.get("/api/agent/stream", (_req, reply) => {
    let unsubscribe = () => {};
    const write = openSse(reply, () => unsubscribe());
    unsubscribe = manager.subscribe((runId, e) => write(sseEvent("step", { runId, ...e })));
  });

  // --- Rotas antigas: apontam para a tarefa mais recente ---
  app.get("/api/agent/status", async () => {
    const cur = manager.latest();
    const active = cur && (cur.status === "running" || cur.status === "awaiting_answer");
    const last = (await manager.list()).find(
      (r) => r.status !== "running" && r.status !== "awaiting_answer",
    );
    return {
      configured: llm !== null,
      model: llm?.modelLarge ?? null,
      baseURL: llm?.baseURL ?? null,
      browserConnected: bridge.isConnected(),
      maxRuns: deps.maxRuns,
      running: active && cur ? { id: cur.id, task: cur.task, startedAt: cur.startedAt } : null,
      question: active && cur ? cur.question : null,
      last: last
        ? {
            task: last.task,
            status: last.status,
            summary: last.summary,
            steps: last.steps,
            usage: last.usage,
            finishedAt: last.finishedAt,
          }
        : null,
    };
  });

  app.post("/api/agent/run", async (req, reply) => {
    if (!llm) return reply.code(400).send(NOT_CONFIGURED);
    const body = RunBody.safeParse(req.body);
    if (!body.success) return reply.code(400).send(TASK_INVALID);
    if (manager.activeCount > 0)
      return reply.code(409).send({ error: "Já existe um agente rodando." });
    return reply.code(202).send({ started: true, id: manager.start(body.data.task) });
  });

  app.post("/api/agent/answer", async (req, reply) => {
    const body = LegacyAnswerBody.safeParse(req.body);
    const cur = manager.latest();
    if (!body.success) return reply.code(400).send({ error: "Resposta inválida." });
    if (!cur || manager.answer(cur.id, body.data.id, body.data.answer, body.data.remember) !== "ok")
      return reply.code(409).send(NOT_PENDING);
    return { ok: true };
  });

  app.post("/api/agent/stop", async (_req, reply) => {
    const cur = manager.latest();
    if (!cur || manager.stop(cur.id) !== "ok")
      return reply.code(409).send({ error: "Nenhum agente rodando." });
    return { ok: true };
  });
}

/** Fila de candidaturas em lote (modo volume). */
export function registerQueueRoutes(
  app: FastifyInstance,
  deps: { queue: ApplyQueue; llm: LlmConfig | null; bridge: BrowserBridge },
): void {
  const { queue, llm, bridge } = deps;
  app.post("/api/apply-queue", async (req, reply) => {
    if (!llm) return reply.code(400).send(NOT_CONFIGURED);
    const body = QueueBody.safeParse(req.body ?? {});
    if (!body.success) return reply.code(400).send({ error: "Parâmetros da fila inválidos." });
    if (!bridge.isConnected())
      return reply.code(409).send({ error: "A extensão do navegador não está conectada." });
    try {
      return reply
        .code(202)
        .send(await queue.start(body.data, { resume: body.data.resume === true }));
    } catch (err) {
      if (err instanceof QueueBusyError || err instanceof QueuePausedError)
        return reply.code(409).send({ error: err.message });
      throw err;
    }
  });
  app.get("/api/apply-queue", async () => queue.status());
  app.post("/api/apply-queue/stop", async () => queue.stop());
}
