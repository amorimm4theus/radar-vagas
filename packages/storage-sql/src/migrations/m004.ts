import type { Migration } from "kysely/migration";
import type { Dialect } from "../schema.js";

export const MAX_TECH_CHARS = 100;

/** Tecnologias por vaga em tabela filha (filtro por tecnologia sem ler JSON). */
export const m004 = (_d: Dialect): Migration => ({
  async up(db) {
    await db.schema
      .createTable("job_techs")
      .addColumn("job_id", "varchar(255)", (c) => c.notNull())
      .addColumn("tech", "varchar(100)", (c) => c.notNull())
      .addPrimaryKeyConstraint("job_techs_pk", ["job_id", "tech"])
      .execute();
    await db.schema.createIndex("job_techs_tech").on("job_techs").column("tech").execute();

    // Preenche a partir de vagas já gravadas (bancos criados antes desta migração).
    const rows = await db.selectFrom("jobs").select(["id", "data"]).execute();
    const out: Array<{ job_id: string; tech: string }> = [];
    for (const r of rows) {
      const techs = (JSON.parse(r.data) as { techs?: unknown }).techs;
      if (!Array.isArray(techs)) continue;
      for (const t of new Set(
        techs.map((x) => String(x).trim().toLowerCase().slice(0, MAX_TECH_CHARS)),
      ))
        if (t) out.push({ job_id: r.id, tech: t });
    }
    for (let i = 0; i < out.length; i += 200)
      await db
        .insertInto("job_techs")
        .values(out.slice(i, i + 200))
        .execute();
  },
});
