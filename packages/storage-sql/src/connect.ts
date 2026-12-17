/** Conexão Kysely por URL (sqlite, postgres, mysql). */
import { Kysely, MysqlDialect, PostgresDialect, SqliteDialect } from "kysely";
import type { Database, Db, Dialect } from "./schema.js";

export interface ParsedUrl {
  dialect: Dialect;
  /** URL original (Postgres/MySQL) ou caminho do arquivo / ":memory:" (SQLite). */
  target: string;
}

/**
 * Aceita `sqlite:` (`sqlite:///abs/radar.db`, `sqlite://rel.db`, `sqlite::memory:`),
 * `postgres:`/`postgresql:` e `mysql:`.
 */
export function parseDatabaseUrl(url: string): ParsedUrl {
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(url)?.[1]?.toLowerCase();
  switch (scheme) {
    case "sqlite": {
      let rest = url.slice("sqlite:".length);
      if (rest.startsWith("//")) rest = rest.slice(2);
      if (!rest)
        throw new Error(
          "DATABASE_URL sqlite sem caminho (use sqlite:///caminho/radar.db ou sqlite::memory:)",
        );
      return { dialect: "sqlite", target: rest };
    }
    case "postgres":
    case "postgresql":
      return { dialect: "postgres", target: url };
    case "mysql":
      return { dialect: "mysql", target: url };
    default:
      throw new Error(
        `DATABASE_URL com esquema não suportado: ${scheme ?? url.slice(0, 20)} (use sqlite:, postgres: ou mysql:)`,
      );
  }
}

export interface Connection {
  db: Db;
  dialect: Dialect;
  /** Caminho do arquivo SQLite (ou ":memory:"); indefinido nos demais. */
  sqlitePath?: string;
}

/** Abre a conexão (drivers carregados sob demanda: só o do dialeto escolhido). */
export async function connect(url: string): Promise<Connection> {
  const { dialect, target } = parseDatabaseUrl(url);
  if (dialect === "sqlite") {
    const { default: BetterSqlite3 } = await import("better-sqlite3");
    const database = new BetterSqlite3(target);
    if (target !== ":memory:") database.pragma("journal_mode = WAL");
    database.pragma("busy_timeout = 5000");
    return {
      db: new Kysely<Database>({ dialect: new SqliteDialect({ database }) }),
      dialect,
      sqlitePath: target,
    };
  }
  if (dialect === "postgres") {
    const { default: pg } = await import("pg");
    return {
      db: new Kysely<Database>({
        dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString: target, max: 5 }) }),
      }),
      dialect,
    };
  }
  const { createPool } = await import("mysql2");
  return {
    db: new Kysely<Database>({
      dialect: new MysqlDialect({ pool: createPool({ uri: target, connectionLimit: 5 }) }),
    }),
    dialect,
  };
}
