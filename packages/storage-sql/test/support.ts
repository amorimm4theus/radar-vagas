/** Alvos de teste por dialeto (SQLite em memória; bancos temporários em servidores). */
import { randomBytes } from "node:crypto";
import { connect } from "../src/index.js";
import type { Target } from "./contract.js";

/** SQLite em memória: sempre disponível. */
export const sqliteMemory: Target = { fresh: async () => "sqlite::memory:" };

/**
 * Postgres/MySQL de teste: cada caso ganha um banco próprio dentro do servidor
 * apontado por `baseUrl`, apagado ao final.
 */
export function serverTarget(baseUrl: string): Target {
  const u = new URL(baseUrl);
  const mysql = u.protocol.startsWith("mysql");
  const admin = async <T>(fn: (run: (q: string) => Promise<void>) => Promise<T>): Promise<T> => {
    const { sql } = await import("kysely");
    const c = await connect(baseUrl);
    try {
      return await fn(async (q) => {
        await sql.raw(q).execute(c.db);
      });
    } finally {
      await c.db.destroy();
    }
  };
  const nameOf = (url: string) => decodeURIComponent(new URL(url).pathname.slice(1));
  return {
    async fresh() {
      const name = `radar_t_${randomBytes(6).toString("hex")}`;
      await admin((run) => run(`create database ${mysql ? `\`${name}\`` : `"${name}"`}`));
      const next = new URL(baseUrl);
      next.pathname = `/${name}`;
      return next.toString();
    },
    async cleanup(url) {
      const name = nameOf(url);
      await admin((run) =>
        run(mysql ? `drop database \`${name}\`` : `drop database "${name}" with (force)`),
      );
    },
  };
}
