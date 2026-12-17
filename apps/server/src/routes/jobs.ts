// Rotas de vagas: listagem filtrada, detalhe, mudança de status e facetas.
import { ApplicationStatus, WorkMode } from "@radar/contracts";
import type { JobFilter, JobRepository } from "@radar/core";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

const csv = (s?: string) =>
  s
    ? s
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean)
    : undefined;
const bool = z.enum(["true", "false"]).transform((v) => v === "true");

const JobsQuery = z.object({
  text: z.string().optional(),
  status: z.string().optional(),
  modes: z.string().optional(),
  uf: z.string().optional(),
  techs: z.string().optional(),
  source: z.string().optional(),
  withSalary: bool.optional(),
  minSalary: z.coerce.number().nonnegative().optional(),
  relocation: bool.optional(),
  beachCity: bool.optional(),
  sort: z.enum(["score", "salary", "date", "company"]).optional(),
  limit: z.coerce.number().int().positive().max(1000).optional(),
  offset: z.coerce.number().int().nonnegative().optional(),
});

const PatchBody = z.object({
  status: ApplicationStatus,
  notes: z.string().optional(),
  /** Quem pede: o portal manda "user" (padrão); o MCP manda "agent". Nunca "auto". */
  by: z.enum(["user", "agent"]).default("user"),
});

/** Contagem de vagas por status (todos os status presentes, mesmo com zero). */
export function countByStatus(jobs: Array<{ status: string }>): Record<string, number> {
  const counts: Record<string, number> = Object.fromEntries(
    ApplicationStatus.options.map((s) => [s, 0]),
  );
  for (const j of jobs) counts[j.status] = (counts[j.status] ?? 0) + 1;
  return counts;
}

export function registerJobRoutes(app: FastifyInstance, jobs: JobRepository): void {
  app.get("/api/jobs", async (req) => {
    const q = JobsQuery.parse(req.query);
    const filter: JobFilter = {};
    const status = csv(q.status);
    const modes = csv(q.modes);
    const techs = csv(q.techs);
    if (q.text) filter.text = q.text;
    if (status) filter.status = z.array(ApplicationStatus).parse(status);
    if (modes) filter.modes = z.array(WorkMode).parse(modes);
    if (q.uf) filter.uf = q.uf;
    if (techs) filter.techs = techs;
    if (q.source) filter.source = q.source;
    if (q.sort) filter.sort = q.sort;
    for (const k of [
      "withSalary",
      "minSalary",
      "relocation",
      "beachCity",
      "limit",
      "offset",
    ] as const) {
      if (q[k] !== undefined) (filter as Record<string, unknown>)[k] = q[k];
    }
    return jobs.list(filter);
  });

  app.get<{ Params: { id: string } }>("/api/jobs/:id", async (req, reply) => {
    const job = await jobs.get(req.params.id);
    return job ?? reply.code(404).send({ error: "vaga não encontrada" });
  });

  app.patch<{ Params: { id: string } }>("/api/jobs/:id", async (req, reply) => {
    const body = PatchBody.parse(req.body);
    const job = await jobs.updateStatus(req.params.id, body.status, body.notes, body.by);
    return job ?? reply.code(404).send({ error: "vaga não encontrada" });
  });

  app.get("/api/facets", async () => {
    const all = await jobs.all();
    const sources = new Set<string>();
    const ufs = new Set<string>();
    const techs = new Set<string>();
    for (const j of all) {
      sources.add(j.source);
      if (j.uf) ufs.add(j.uf);
      for (const t of j.techs) techs.add(t);
    }
    const sorted = (s: Set<string>) => [...s].sort((a, b) => a.localeCompare(b));
    return {
      sources: sorted(sources),
      ufs: sorted(ufs),
      techs: sorted(techs),
      counts: countByStatus(all),
    };
  });
}
