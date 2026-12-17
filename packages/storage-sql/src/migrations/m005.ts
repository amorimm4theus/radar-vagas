import type { Migration } from "kysely/migration";
import type { Dialect } from "../schema.js";

/** Quem definiu o status da vaga (user, agent, auto). Linhas antigas são do usuário. */
export const m005 = (_d: Dialect): Migration => ({
  async up(db) {
    await db.schema
      .alterTable("jobs")
      .addColumn("status_by", "varchar(10)", (c) => c.notNull().defaultTo("user"))
      .execute();
  },
});
