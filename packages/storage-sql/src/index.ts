/** Fachada do storage SQL: abre, migra, importa o banco antigo e expõe os repositórios. */
import { resolve } from "node:path";
import { sql } from "kysely";
import { SqlAgentRunStore, SqlSiteNotes } from "./agent.js";
import { SqlAnswers } from "./answers.js";
import { type Connection, connect } from "./connect.js";
import { SqlJobRepository } from "./jobs.js";
import { importLegacySqlite } from "./legacy.js";
import { migrateToLatest } from "./migrate.js";
import { SqlLogStore, SqlProfileStore, SqlRunStore } from "./misc.js";
import type { Db, Dialect } from "./schema.js";

export {
  type AgentRunRecord,
  type AgentRunStore,
  type SiteNoteRecord,
  SqlAgentRunStore,
  SqlSiteNotes,
} from "./agent.js";
export { type AnswerRecord, SqlAnswers } from "./answers.js";
export { type DatabaseConfig, databaseConfig } from "./config.js";
export { type Connection, connect, parseDatabaseUrl } from "./connect.js";
export { SqlJobRepository } from "./jobs.js";
export { importLegacySqlite, type LegacyCounts, verifyCounts } from "./legacy.js";
export { migrateToLatest, migrateUrl, migrationStatus, statusUrl } from "./migrate.js";
export {
  type ProfileStore,
  type RunRecord,
  type RunStore,
  SqlLogStore,
  SqlProfileStore,
  SqlRunStore,
} from "./misc.js";
export type { Db, Dialect } from "./schema.js";

export interface Storage {
  /** Acesso direto ao Kysely (testes e scripts). */
  db: Db;
  dialect: Dialect;
  jobs: SqlJobRepository;
  logs: SqlLogStore;
  runs: SqlRunStore;
  profile: SqlProfileStore;
  agentRuns: SqlAgentRunStore;
  siteNotes: SqlSiteNotes;
  answers: SqlAnswers;
  /** Fecha as conexões. */
  close(): Promise<void>;
}

export interface StorageOptions {
  /** SQLite do `radar.db` (esquema antigo); importado uma vez se o banco novo estiver vazio. */
  legacySqlitePath?: string;
  /** Recebe mensagens de migração/importação. */
  log?: (message: string, data?: Record<string, unknown>) => void;
  /** Avisos que não impedem a subida (ex.: importação do banco antigo falhou). */
  warn?: (message: string, data?: Record<string, unknown>) => void;
}

export async function createSqlStorage(url: string, opts: StorageOptions = {}): Promise<Storage> {
  const conn: Connection = await connect(url);
  const { db, dialect } = conn;
  try {
    const same =
      conn.sqlitePath && opts.legacySqlitePath && samePath(conn.sqlitePath, opts.legacySqlitePath);
    if (same) {
      const v = await sql<{ user_version: number }>`pragma user_version`.execute(db);
      if ((v.rows[0]?.user_version ?? 0) >= 1)
        throw new Error(
          `${conn.sqlitePath} é um banco SQLite antigo (esquema antigo). Aponte DATABASE_URL para outro arquivo: o antigo é importado sozinho na primeira subida.`,
        );
    }
    const applied = await migrateToLatest(db, dialect);
    if (applied.length) opts.log?.("migrações aplicadas", { applied });
    if (opts.legacySqlitePath && !same) {
      try {
        const counts = await importLegacySqlite(db, dialect, opts.legacySqlitePath);
        if (counts)
          opts.log?.("banco SQLite antigo importado", { from: opts.legacySqlitePath, ...counts });
      } catch (err) {
        // Nunca derruba a subida: a transação foi desfeita e o arquivo antigo não foi tocado.
        const reason = err instanceof Error ? err.message : String(err);
        opts.warn?.(
          `Não foi possível importar o banco SQLite antigo (${opts.legacySqlitePath}); seguindo com o banco novo vazio. O arquivo antigo não foi alterado. Motivo: ${reason}`,
          { from: opts.legacySqlitePath },
        );
      }
    }
  } catch (err) {
    await db.destroy();
    throw err;
  }
  return {
    db,
    dialect,
    jobs: new SqlJobRepository(db, dialect),
    logs: new SqlLogStore(db, dialect),
    runs: new SqlRunStore(db),
    profile: new SqlProfileStore(db, dialect),
    agentRuns: new SqlAgentRunStore(db, dialect),
    siteNotes: new SqlSiteNotes(db, dialect),
    answers: new SqlAnswers(db, dialect),
    close: () => db.destroy(),
  };
}

const samePath = (a: string, b: string) => a !== ":memory:" && resolve(a) === resolve(b);
