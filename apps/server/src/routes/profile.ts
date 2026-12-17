// Rotas do perfil e do envio automático (opt-in por site).
import { Profile } from "@radar/contracts";
import type { JobRepository } from "@radar/core";
import type { ProfileStore } from "@radar/storage-sql";
import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { AutoSubmitError, type AutoSubmitService } from "../auto-submit.js";
import { rescoreAll, sameProfile } from "../rescore.js";

const AllowedQuery = z.object({
  domain: z.string().min(1).max(300),
  url: z.string().max(2000).optional(),
  jobId: z.string().min(1).max(100).optional(),
});

/** Executa `fn`; AutoSubmitError vira resposta {error} com o status do erro. */
async function replyAutoSubmitError<T>(reply: FastifyReply, fn: () => Promise<T>) {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof AutoSubmitError) return reply.code(err.status).send({ error: err.message });
    throw err;
  }
}

export function registerProfileRoutes(
  app: FastifyInstance,
  deps: { profile: ProfileStore; jobs: JobRepository; autoSubmit: AutoSubmitService },
): void {
  const { profile, jobs, autoSubmit } = deps;

  app.get("/api/profile", async () => profile.get());
  app.put("/api/profile", async (req, reply) => {
    const before = await profile.get();
    const incoming = await replyAutoSubmitError(reply, () =>
      autoSubmit.prepareProfile(Profile.parse(req.body)),
    );
    if (reply.sent) return reply;
    const saved = await profile.set(incoming as Profile);
    if (!sameProfile(before, saved)) await rescoreAll(jobs, saved);
    return saved;
  });

  app.get("/api/auto-submit", async () => autoSubmit.status());
  app.get("/api/auto-submit/allowed", async (req, reply) => {
    const q = AllowedQuery.safeParse(req.query);
    if (!q.success) return reply.code(400).send({ error: "Informe o domínio." });
    const r = await autoSubmit.checkSubmit(q.data.domain, q.data.url, q.data.jobId);
    return r.ok ? { allowed: true } : { allowed: false, reason: r.reason };
  });
  for (const enable of [true, false]) {
    app.route<{ Params: { domain: string } }>({
      method: enable ? "POST" : "DELETE",
      url: "/api/auto-submit/:domain",
      handler: (req, reply) =>
        replyAutoSubmitError(reply, () => autoSubmit.setEnabled(req.params.domain, enable)),
    });
  }
}
