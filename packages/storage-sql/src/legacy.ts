/** Importação única do SQLite antigo (radar.db, esquema antigo) para o banco novo. */
import { existsSync } from "node:fs";
import type { Job } from "@radar/contracts";
import type { Kysely, Transaction } from "kysely";
import { sql } from "kysely";
import { writeJob } from "./jobs.js";
import type { Database, Db, Dialect } from "./schema.js";
import { DATA_TABLES } from "./schema.js";
import { chunks } from "./sql.js";

export type LegacyCounts = Record<string, number>;

/** O banco novo está sem nenhum dado do usuário? */
async function isEmpty(db: Db | Transaction<Database>): Promise<boolean> {
  for (const t of DATA_TABLES) {
    const r = await db
      .selectFrom(t)
      .select((eb) => eb.fn.countAll().as("n"))
      .executeTakeFirstOrThrow();
    if (Number(r.n) > 0) return false;
  }
  return true;
}

type Row = Record<string, unknown>;
type AnyTable = Record<string, Record<string, unknown>>;

/**
 * Copia o SQLite antigo (`radar.db` (esquema antigo), `user_version >= 1`) para o banco novo,
 * numa transação. O arquivo antigo é aberto só para leitura e fica intacto.
 * Devolve as contagens copiadas, ou `null` se não houve importação.
 */
export async function importLegacySqlite(
  db: Db,
  dialect: Dialect,
  legacyPath: string,
): Promise<LegacyCounts | null> {
  if (!existsSync(legacyPath)) return null;
  const { default: Database } = await import("better-sqlite3");
  const old = new Database(legacyPath, { readonly: true, fileMustExist: true });
  try {
    if ((old.pragma("user_version", { simple: true }) as number) < 1) return null;
    const has = (t: string) =>
      old.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t) !== undefined;
    const all = (t: string): Row[] =>
      has(t) ? (old.prepare(`SELECT * FROM ${t}`).all() as Row[]) : [];

    const counts: LegacyCounts = {};
    let skipped = false;
    await db.transaction().execute(async (trx) => {
      // Conferido dentro da transação: duas subidas simultâneas não importam duas vezes.
      if (!(await isEmpty(trx))) {
        skipped = true;
        return;
      }
      const jobs = all("jobs");
      for (const r of jobs) {
        const j = JSON.parse(r.data as string) as Job;
        await writeJob(trx, dialect, { ...j, scoreReasons: j.scoreReasons ?? [] });
      }
      counts.jobs = jobs.length;

      counts.logs = await copy(trx, "logs", all("logs"), [
        "id",
        "at",
        "level",
        "scope",
        "message",
        "data",
      ]);
      counts.runs = await copy(trx, "runs", all("runs"), [
        "id",
        "started_at",
        "finished_at",
        "query",
        "result",
      ]);
      counts.profile = await copy(trx, "profile", all("profile"), ["id", "data"]);
      counts.agent_runs = await copy(trx, "agent_runs", all("agent_runs"), [
        "id",
        "task",
        "status",
        "started_at",
        "finished_at",
        "steps",
        "usage",
        "summary",
        "tabs",
      ]);
      counts.site_notes = await copy(trx, "site_notes", all("site_notes"), [
        "id",
        "domain",
        "note",
        "created_at",
      ]);
      counts.answers = await copy(trx, "answers", all("answers"), [
        "id",
        "question_norm",
        "question",
        "answer",
        "updated_at",
      ]);

      // Ids explícitos não avançam a sequência do Postgres.
      if (dialect === "postgres")
        for (const t of ["logs", "site_notes", "answers"])
          await sql`select setval(pg_get_serial_sequence(${t}, 'id'), coalesce((select max(id) from ${sql.table(t)}), 1))`.execute(
            trx,
          );

      // Confere o destino contra a origem; divergência desfaz a transação inteira.
      const dest: LegacyCounts = {};
      for (const t of Object.keys(counts)) dest[t] = await countOf(trx, t);
      verifyCounts(counts, dest);
    });
    return skipped ? null : counts;
  } finally {
    old.close();
  }
}

async function copy(
  trx: Transaction<Database>,
  table: string,
  rows: Row[],
  cols: string[],
): Promise<number> {
  const values = rows.map((r) => Object.fromEntries(cols.map((c) => [c, r[c] ?? null])));
  for (const part of chunks(values, 100))
    await (trx as Kysely<AnyTable>).insertInto(table).values(part).execute();
  return rows.length;
}

async function countOf(trx: Transaction<Database>, table: string): Promise<number> {
  const r = await (trx as Kysely<AnyTable>)
    .selectFrom(table)
    .select((eb) => eb.fn.countAll().as("n"))
    .executeTakeFirstOrThrow();
  return Number((r as { n: unknown }).n);
}

/** Lança se alguma tabela tem, no destino, contagem diferente da origem. */
export function verifyCounts(source: LegacyCounts, dest: LegacyCounts): void {
  const bad = Object.entries(source).filter(([t, n]) => dest[t] !== n);
  if (bad.length)
    throw new Error(
      `contagens divergentes após a cópia: ${bad.map(([t, n]) => `${t} origem ${n}, destino ${dest[t]}`).join("; ")}`,
    );
}
