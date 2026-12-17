import type { Migration } from "kysely/migration";
import type { Dialect } from "../schema.js";
import { longText } from "../sql.js";
import { autoId } from "./helpers.js";

/** Vagas, logs, execuções de coleta e perfil. */
export const m001 = (d: Dialect): Migration => ({
  async up(db) {
    await db.schema
      .createTable("jobs")
      .addColumn("id", "varchar(255)", (c) => c.primaryKey())
      .addColumn("source", "varchar(64)", (c) => c.notNull())
      .addColumn("status", "varchar(32)", (c) => c.notNull())
      .addColumn("mode", "varchar(32)", (c) => c.notNull())
      .addColumn("uf", "varchar(8)")
      .addColumn("salary_max", "double precision")
      .addColumn("score", "double precision", (c) => c.notNull().defaultTo(0))
      .addColumn("relocation", "integer", (c) => c.notNull().defaultTo(0))
      .addColumn("beach_city", "integer", (c) => c.notNull().defaultTo(0))
      .addColumn("company", "text", (c) => c.notNull())
      .addColumn("title", "text", (c) => c.notNull())
      .addColumn("description", longText(d), (c) => c.notNull())
      .addColumn("published_at", "varchar(40)")
      .addColumn("collected_at", "varchar(40)", (c) => c.notNull())
      .addColumn("data", longText(d), (c) => c.notNull())
      .execute();
    for (const col of ["status", "source", "mode", "uf", "score", "salary_max", "collected_at"])
      await db.schema.createIndex(`jobs_${col}`).on("jobs").column(col).execute();

    await autoId(db.schema.createTable("logs"), d)
      .addColumn("at", "varchar(40)", (c) => c.notNull())
      .addColumn("level", "varchar(16)", (c) => c.notNull())
      .addColumn("scope", "varchar(128)", (c) => c.notNull())
      .addColumn("message", longText(d), (c) => c.notNull())
      .addColumn("data", longText(d))
      .execute();
    await db.schema.createIndex("logs_scope").on("logs").column("scope").execute();

    await db.schema
      .createTable("runs")
      .addColumn("id", "varchar(255)", (c) => c.primaryKey())
      .addColumn("started_at", "varchar(40)", (c) => c.notNull())
      .addColumn("finished_at", "varchar(40)")
      .addColumn("query", "text", (c) => c.notNull())
      .addColumn("result", longText(d))
      .execute();
    await db.schema.createIndex("runs_started").on("runs").column("started_at").execute();

    await db.schema
      .createTable("profile")
      .addColumn("id", "integer", (c) => c.primaryKey())
      .addColumn("data", longText(d), (c) => c.notNull())
      .execute();
  },
});
