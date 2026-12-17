// Rotas da extensão do navegador e dos dados do agente: status, token, ferramentas MCP,
// notas por site e respostas lembradas.
import { type AnswersMemory, buildRegistry, type Human } from "@radar/agent";
import type { BrowserBridge } from "@radar/browser-bridge";
import type { Candidate } from "@radar/contracts";
import { BlockedError, type JobRepository, type Logger } from "@radar/core";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AnswersStore, SiteNotesStore } from "../integrations.js";

/** Hostname de uma URL ou domínio solto. */
function domainOf(s: string): string {
  try {
    return new URL(s.includes("://") ? s : `https://${s}`).hostname.toLowerCase();
  } catch {
    return s.trim().toLowerCase();
  }
}

// ask_user e finish ficam de fora: quem conversa com a pessoa é o cliente MCP.
const HIDDEN = new Set(["ask_user", "finish"]);

const AnswerUpsert = z.object({
  question: z.string().trim().min(2).max(500),
  answer: z.string().trim().max(2000),
});

export function registerExtensionRoutes(
  app: FastifyInstance,
  deps: {
    bridge: BrowserBridge;
    jobs: JobRepository;
    logger: Logger;
    human: Human;
    resumes: Record<string, string>;
    pairingToken?: string | undefined;
    siteNotes?: SiteNotesStore | undefined;
    answers?: AnswersStore | undefined;
    candidate?: (() => Promise<Candidate | undefined>) | undefined;
  },
): void {
  const { bridge, logger, siteNotes, answers } = deps;

  app.get("/api/extension/status", async () => ({ connected: bridge.isConnected() }));
  app.get("/api/extension/token", async () => ({ token: deps.pairingToken ?? null }));

  // Ferramentas para clientes externos (MCP). Mesma instância do registry para manter o
  // mapa de refs do último snapshot (trava de "nunca enviar").
  const tools = buildRegistry({
    browser: bridge,
    jobs: deps.jobs,
    human: deps.human,
    resumes: deps.resumes,
    ...(answers ? { answers: answers as AnswersMemory } : {}),
    ...(deps.candidate ? { candidate: deps.candidate } : {}),
  }).filter((t) => !HIDDEN.has(t.name));
  const byName = new Map(tools.map((t) => [t.name, t]));

  app.get("/api/tools", async () =>
    tools.map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: z.toJSONSchema(t.schema),
    })),
  );

  app.post<{ Params: { name: string } }>("/api/tools/:name", async (req, reply) => {
    const tool = byName.get(req.params.name);
    if (!tool)
      return reply.code(404).send({ error: `Ferramenta "${req.params.name}" não existe.` });
    const args = tool.schema.safeParse(req.body ?? {});
    if (!args.success)
      return reply
        .code(400)
        .send({ error: `Argumentos inválidos: ${z.prettifyError(args.error)}` });
    try {
      const result = await tool.handler(args.data as Record<string, unknown>);
      logger.info("mcp", `ferramenta ${tool.name}`, { ok: true });
      return { result };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (err instanceof BlockedError) {
        logger.warn("mcp", `ferramenta ${tool.name} bloqueada: ${msg}`);
        return reply
          .code(423)
          .send({ error: `BLOQUEADO: ação humana necessária — ${msg}`, blocked: true });
      }
      logger.warn("mcp", `ferramenta ${tool.name} falhou: ${msg}`);
      return reply.code(422).send({ error: msg });
    }
  });

  app.get("/api/site-notes", async (req) => {
    const { domain } = z.object({ domain: z.string().optional() }).parse(req.query);
    return (await siteNotes?.list(domain ? domainOf(domain) : undefined)) ?? [];
  });
  app.delete<{ Params: { id: string } }>("/api/site-notes/:id", async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || !(await siteNotes?.delete(id)))
      return reply.code(404).send({ error: "Nota não encontrada." });
    return { ok: true };
  });

  app.get("/api/answers", async () => (await answers?.list()) ?? []);
  app.put("/api/answers", async (req, reply) => {
    const body = AnswerUpsert.safeParse(req.body);
    if (!body.success || !answers)
      return reply.code(400).send({ error: "Informe pergunta e resposta." });
    await answers.set(body.data.question, body.data.answer);
    return (await answers.list()).find((a) => a.question === body.data.question) ?? { ok: true };
  });
  app.delete<{ Params: { id: string } }>("/api/answers/:id", async (req, reply) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || !(await answers?.delete(id)))
      return reply.code(404).send({ error: "Resposta não encontrada." });
    return { ok: true };
  });
}
