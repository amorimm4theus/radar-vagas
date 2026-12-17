import type { Migration } from "kysely/migration";
import type { Dialect } from "../schema.js";
import { longText } from "../sql.js";
import { autoId } from "./helpers.js";

/** Agente: histórico de tarefas e notas por site. */
export const m002 = (d: Dialect): Migration => ({
  async up(db) {
    await db.schema
      .createTable("agent_runs")
      .addColumn("id", "varchar(255)", (c) => c.primaryKey())
      .addColumn("task", "text", (c) => c.notNull())
      .addColumn("status", "varchar(32)", (c) => c.notNull())
      .addColumn("started_at", "varchar(40)", (c) => c.notNull())
      .addColumn("finished_at", "varchar(40)")
      .addColumn("steps", "integer", (c) => c.notNull().defaultTo(0))
      .addColumn("usage", "text")
      .addColumn("summary", longText(d), (c) => c.notNull())
      .addColumn("tabs", "text", (c) => c.notNull())
      .execute();
    await db.schema
      .createIndex("agent_runs_started")
      .on("agent_runs")
      .column("started_at")
      .execute();

    await autoId(db.schema.createTable("site_notes"), d)
      .addColumn("domain", "varchar(120)", (c) => c.notNull())
      .addColumn("note", "varchar(300)", (c) => c.notNull())
      .addColumn("created_at", "varchar(40)", (c) => c.notNull())
      .addUniqueConstraint("site_notes_domain_note", ["domain", "note"])
      .execute();
    await db.schema.createIndex("site_notes_domain").on("site_notes").column("domain").execute();
  },
});
