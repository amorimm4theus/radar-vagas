// Peças HTTP compartilhadas: guarda de Host, anti-CSRF, tratador de erros e SSE.
import type { ServerResponse } from "node:http";
import fastifyCors from "@fastify/cors";
import type { Logger } from "@radar/core";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

export const PORTAL_ORIGIN = "http://localhost:5173";
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
export const CLIENT_HEADER = "x-radar-client";

/** Anti DNS rebinding: só aceita Host 127.0.0.1:porta ou localhost:porta. */
export function addHostGuard(app: FastifyInstance, port: number): void {
  const allowed = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  app.addHook("onRequest", async (req, reply) => {
    if (!allowed.has(String(req.headers.host ?? "").toLowerCase())) {
      return reply.code(403).send({ error: "host não permitido" });
    }
  });
}

/**
 * Anti-CSRF: um site qualquer não pode mandar POST/PUT/PATCH/DELETE ao servidor local.
 * 1) Origin, se vier, precisa estar na lista (extensão: RADAR_EXTENSION_ID fixa o id);
 * 2) cabeçalho próprio, que força preflight de CORS (e o preflight falha para origens de fora).
 */
export async function addCsrfGuard(app: FastifyInstance, port: number): Promise<void> {
  const extIds = (process.env.RADAR_EXTENSION_ID ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
  const own = [PORTAL_ORIGIN, `http://127.0.0.1:${port}`, `http://localhost:${port}`];
  const originAllowed = (origin: string | undefined): boolean => {
    if (origin === undefined) return true;
    if (own.includes(origin)) return true;
    if (!origin.startsWith("chrome-extension://")) return false;
    const id = origin.slice("chrome-extension://".length).replace(/\/$/, "");
    return extIds.length === 0 ? id.length > 0 : extIds.includes(id);
  };
  app.addHook("onRequest", async (req, reply) => {
    if (SAFE_METHODS.has(req.method)) return;
    if (!originAllowed(req.headers.origin)) {
      return reply.code(403).send({ error: "origem não permitida" });
    }
    if (req.headers[CLIENT_HEADER] !== "1") {
      return reply.code(403).send({ error: `cabeçalho ${CLIENT_HEADER} obrigatório` });
    }
  });
  await app.register(fastifyCors, {
    origin: (origin, cb) => cb(null, originAllowed(origin)),
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["content-type", CLIENT_HEADER],
  });
}

/** ZodError vira 400 {error:"validation", issues}; 5xx é registrado no log. */
export function addErrorHandler(app: FastifyInstance, logger: Logger): void {
  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    if (err instanceof z.ZodError) {
      return reply.code(400).send({ error: "validation", issues: err.issues });
    }
    const code = err.statusCode ?? 500;
    if (code >= 500) logger.error("server", err.message);
    return reply.code(code).send({ error: err.message });
  });
}

/** Abre um SSE protegido: escritas após o fechamento são ignoradas e há heartbeat. */
export function openSse(
  reply: { hijack(): void; raw: ServerResponse },
  onClose: () => void,
): (chunk: string) => void {
  reply.hijack();
  const res = reply.raw;
  res.writeHead(200, {
    "content-type": "text/event-stream",
    "cache-control": "no-cache, no-transform",
    connection: "keep-alive",
    "access-control-allow-origin": PORTAL_ORIGIN,
  });
  res.write(": conectado\n\n");
  let closed = false;
  const cleanup = () => {
    if (closed) return;
    closed = true;
    clearInterval(ping);
    onClose();
  };
  const write = (chunk: string) => {
    if (closed) return;
    if (res.writableEnded || res.destroyed) return cleanup();
    try {
      res.write(chunk);
    } catch {
      cleanup();
    }
  };
  const ping = setInterval(() => write(": ping\n\n"), 25_000);
  res.on("close", cleanup);
  res.on("error", cleanup);
  return write;
}

/** Evento SSE nomeado com payload JSON. */
export const sseEvent = (name: string, data: unknown): string =>
  `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
