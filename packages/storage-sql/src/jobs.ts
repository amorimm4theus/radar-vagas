/** Repositório de vagas: upsert, filtros, ordenação e paginação. */
import type { ApplicationStatus, Job, StatusBy } from "@radar/contracts";
import type { JobFilter, JobRepository } from "@radar/core";
import { sql, type Transaction } from "kysely";
import { MAX_TECH_CHARS } from "./migrations/m004.js";
import type { Database, Db, Dialect, JobsTable } from "./schema.js";
import { chunks, likeInsensitive, upsert } from "./sql.js";

/** Linhas antigas não têm scoreReasons: completa com o padrão do schema. */
const fromData = (data: string): Job => {
  const j = JSON.parse(data) as Job;
  return { ...j, scoreReasons: j.scoreReasons ?? [], statusBy: j.statusBy ?? "user" };
};

/** Colunas reais usadas em filtros e ordenação, derivadas da vaga. */
export function toRow(j: Job): JobsTable {
  return {
    id: j.id,
    source: j.source,
    status: j.status,
    status_by: j.statusBy ?? "user",
    mode: j.mode,
    uf: j.uf ?? null,
    salary_max: j.salary?.max ?? j.salary?.min ?? null,
    score: j.score ?? 0,
    relocation: j.relocation ? 1 : 0,
    beach_city: j.beachCity ? 1 : 0,
    company: j.company,
    title: j.title,
    description: j.description ?? "",
    published_at: j.publishedAt ?? null,
    collected_at: j.collectedAt,
    data: JSON.stringify(j),
  };
}

export const techsOf = (j: Job): string[] => [
  ...new Set(
    (j.techs ?? [])
      .map((t) => String(t).trim().toLowerCase().slice(0, MAX_TECH_CHARS))
      .filter(Boolean),
  ),
];

/** Campos que o reimport sobrescreve; `status` e `collected_at` ficam de fora (do usuário / primeira vez visto). */
const UPDATABLE: Array<keyof JobsTable> = [
  "source",
  "mode",
  "uf",
  "salary_max",
  "score",
  "relocation",
  "beach_city",
  "company",
  "title",
  "description",
  "published_at",
  "data",
];

type Qb = Db | Transaction<Database>;

/** Grava a vaga e reconstrói suas tecnologias. */
export async function writeJob(db: Qb, d: Dialect, job: Job): Promise<void> {
  const row = toRow(job);
  await upsert(db, d, "jobs", row, ["id"], UPDATABLE);
  await db.deleteFrom("job_techs").where("job_id", "=", job.id).execute();
  const techs = techsOf(job);
  if (techs.length)
    await db
      .insertInto("job_techs")
      .values(techs.map((tech) => ({ job_id: job.id, tech })))
      .execute();
}

export class SqlJobRepository implements JobRepository {
  constructor(
    private readonly db: Db,
    private readonly dialect: Dialect,
  ) {}

  async upsertMany(jobs: Job[]): Promise<{ inserted: number; updated: number }> {
    let inserted = 0;
    let updated = 0;
    await this.db.transaction().execute(async (trx) => {
      const known = new Map<string, Job>();
      for (const ids of chunks([...new Set(jobs.map((j) => j.id))], 500)) {
        const rows = await trx
          .selectFrom("jobs")
          .select(["id", "data"])
          .where("id", "in", ids)
          .execute();
        for (const r of rows) known.set(r.id, fromData(r.data));
      }
      for (const job of jobs) {
        const old = known.get(job.id);
        // Status e notas são do usuário; collectedAt guarda a primeira vez que a vaga foi vista.
        const merged: Job = old
          ? {
              ...job,
              status: old.status,
              statusBy: old.statusBy,
              notes: old.notes,
              collectedAt: old.collectedAt,
            }
          : job;
        if (old) updated++;
        else inserted++;
        await writeJob(trx, this.dialect, merged);
        known.set(job.id, merged);
      }
    });
    return { inserted, updated };
  }

  async list(filter: JobFilter): Promise<{ items: Job[]; total: number }> {
    let q = this.db.selectFrom("jobs");
    if (filter.text) {
      const t = filter.text;
      q = q.where((eb) =>
        eb.or([
          likeInsensitive("title", t),
          likeInsensitive("company", t),
          likeInsensitive("description", t),
        ]),
      );
    }
    if (filter.status?.length) q = q.where("status", "in", filter.status);
    if (filter.modes?.length) q = q.where("mode", "in", filter.modes);
    if (filter.uf) q = q.where("uf", "=", filter.uf.toUpperCase());
    if (filter.source) q = q.where("source", "=", filter.source);
    for (const tech of filter.techs ?? []) {
      q = q.where((eb) =>
        eb.exists(
          eb
            .selectFrom("job_techs")
            .select("job_techs.job_id")
            .whereRef("job_techs.job_id", "=", "jobs.id")
            .where("job_techs.tech", "=", tech.trim().toLowerCase()),
        ),
      );
    }
    if (filter.withSalary === true) q = q.where("salary_max", "is not", null);
    if (filter.withSalary === false) q = q.where("salary_max", "is", null);
    if (filter.minSalary !== undefined) q = q.where("salary_max", ">=", filter.minSalary);
    if (filter.relocation !== undefined) q = q.where("relocation", "=", filter.relocation ? 1 : 0);
    if (filter.beachCity !== undefined) q = q.where("beach_city", "=", filter.beachCity ? 1 : 0);

    const totalRow = await q.select((eb) => eb.fn.countAll().as("n")).executeTakeFirstOrThrow();
    const total = Number(totalRow.n);

    let rows = q.select("data");
    switch (filter.sort ?? "score") {
      case "score":
        rows = rows.orderBy("score", "desc").orderBy("collected_at", "desc");
        break;
      case "salary":
        rows = rows
          .orderBy(sql`salary_max is null`)
          .orderBy("salary_max", "desc")
          .orderBy("score", "desc");
        break;
      case "date":
        rows = rows.orderBy("collected_at", "desc");
        break;
      case "company":
        rows = rows.orderBy(sql`lower(company)`).orderBy(sql`lower(title)`);
        break;
    }
    const items = await rows
      .orderBy("id")
      .limit(filter.limit ?? 50)
      .offset(filter.offset ?? 0)
      .execute();
    return { items: items.map((r) => fromData(r.data)), total };
  }

  async get(id: string): Promise<Job | null> {
    const row = await this.db
      .selectFrom("jobs")
      .select("data")
      .where("id", "=", id)
      .executeTakeFirst();
    return row ? fromData(row.data) : null;
  }

  async updateStatus(
    id: string,
    status: ApplicationStatus,
    notes?: string,
    by: StatusBy = "user",
  ): Promise<Job | null> {
    const job = await this.get(id);
    if (!job) return null;
    const next: Job = { ...job, status, statusBy: by, notes: notes ?? job.notes };
    await this.db
      .updateTable("jobs")
      .set({ status, status_by: by, data: JSON.stringify(next) })
      .where("id", "=", id)
      .execute();
    return next;
  }

  async all(): Promise<Job[]> {
    const rows = await this.db.selectFrom("jobs").select("data").orderBy("score", "desc").execute();
    return rows.map((r) => fromData(r.data));
  }
}
