/** Execução e consulta das migrações Kysely. */
import { type MigrationInfo, Migrator } from "kysely/migration";
import { connect } from "./connect.js";
import { migrationProvider } from "./migrations/index.js";
import type { Db, Dialect } from "./schema.js";

const migrator = (db: Db, d: Dialect) => new Migrator({ db, provider: migrationProvider(d) });

/** Aplica as migrações pendentes. Devolve os nomes aplicados; lança se alguma falhar. */
export async function migrateToLatest(db: Db, d: Dialect): Promise<string[]> {
  const { error, results } = await migrator(db, d).migrateToLatest();
  if (error) throw new Error(`migração falhou: ${error instanceof Error ? error.message : error}`);
  return (results ?? []).filter((r) => r.status === "Success").map((r) => r.migrationName);
}

export async function migrationStatus(db: Db, d: Dialect): Promise<readonly MigrationInfo[]> {
  return migrator(db, d).getMigrations();
}

/** Atalhos por URL (scripts `db:migrate` e `db:status`). */
export async function migrateUrl(url: string): Promise<string[]> {
  const c = await connect(url);
  try {
    return await migrateToLatest(c.db, c.dialect);
  } finally {
    await c.db.destroy();
  }
}

export async function statusUrl(url: string): Promise<readonly MigrationInfo[]> {
  const c = await connect(url);
  try {
    return await migrationStatus(c.db, c.dialect);
  } finally {
    await c.db.destroy();
  }
}
