import type { Migration } from "kysely/migration";
import type { Dialect } from "../schema.js";
import { longText } from "../sql.js";
import { autoId } from "./helpers.js";

/** Memória de respostas do agente. */
export const m003 = (d: Dialect): Migration => ({
  async up(db) {
    await autoId(db.schema.createTable("answers"), d)
      .addColumn("question_norm", "varchar(255)", (c) => c.notNull().unique())
      .addColumn("question", "text", (c) => c.notNull())
      .addColumn("answer", longText(d), (c) => c.notNull())
      .addColumn("updated_at", "varchar(40)", (c) => c.notNull())
      .execute();
  },
});
