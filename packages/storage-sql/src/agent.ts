/** Histórico de tarefas do agente e notas por site (tabelas agent_runs e site_notes). */
import type { Db, Dialect } from "./schema.js";
import { insertIgnore, upsert } from "./sql.js";

export interface AgentRunRecord {
  id: string;
  task: string;
  status: string;
  startedAt: string;
  finishedAt: string | null;
  steps: number;
  usage: unknown;
  summary: string;
  tabs: number[];
}

export interface AgentRunStore {
  save(r: AgentRunRecord): Promise<void>;
  /** Mais recentes primeiro. */
  list(limit: number): Promise<AgentRunRecord[]>;
  get(id: string): Promise<AgentRunRecord | null>;
}

interface Row {
  id: string;
  task: string;
  status: string;
  started_at: string;
  finished_at: string | null;
  steps: number;
  usage: string | null;
  summary: string;
  tabs: string;
}

const toRecord = (r: Row): AgentRunRecord => ({
  id: r.id,
  task: r.task,
  status: r.status,
  startedAt: r.started_at,
  finishedAt: r.finished_at,
  steps: r.steps,
  usage: r.usage ? JSON.parse(r.usage) : null,
  summary: r.summary,
  tabs: JSON.parse(r.tabs) as number[],
});

export const MAX_NOTES_PER_DOMAIN = 20;
export const MAX_NOTE_CHARS = 300;
export const MAX_DOMAIN_CHARS = 120;
export const MAX_AGENT_RUNS = 500;

/** Maior que qualquer tabela real: MySQL exige LIMIT para usar OFFSET. */
const ALL = 1_000_000;

export class SqlAgentRunStore implements AgentRunStore {
  constructor(
    private readonly db: Db,
    private readonly dialect: Dialect,
  ) {}

  async save(r: AgentRunRecord): Promise<void> {
    const row = {
      id: r.id,
      task: r.task,
      status: r.status,
      started_at: r.startedAt,
      finished_at: r.finishedAt,
      steps: r.steps,
      usage: r.usage == null ? null : JSON.stringify(r.usage),
      summary: r.summary,
      tabs: JSON.stringify(r.tabs),
    };
    await upsert(
      this.db,
      this.dialect,
      "agent_runs",
      row,
      ["id"],
      Object.keys(row).filter((k) => k !== "id"),
    );
    const old = await this.db
      .selectFrom("agent_runs")
      .select("id")
      .orderBy("started_at", "desc")
      .orderBy("id", "desc")
      .limit(ALL)
      .offset(MAX_AGENT_RUNS)
      .execute();
    for (let i = 0; i < old.length; i += 500)
      await this.db
        .deleteFrom("agent_runs")
        .where(
          "id",
          "in",
          old.slice(i, i + 500).map((o) => o.id),
        )
        .execute();
  }

  async list(limit: number): Promise<AgentRunRecord[]> {
    const rows = await this.db
      .selectFrom("agent_runs")
      .selectAll()
      .orderBy("started_at", "desc")
      .orderBy("id", "desc")
      .limit(limit)
      .execute();
    return rows.map(toRecord);
  }

  async get(id: string): Promise<AgentRunRecord | null> {
    const row = await this.db
      .selectFrom("agent_runs")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();
    return row ? toRecord(row) : null;
  }
}

export interface SiteNoteRecord {
  id: number;
  domain: string;
  note: string;
  createdAt: string;
}

/** Notas curtas por domínio: sem duplicatas, no máximo 20 por domínio (descarta as mais antigas). */
export class SqlSiteNotes {
  constructor(
    private readonly db: Db,
    private readonly dialect: Dialect,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Notas do domínio e dos domínios-pai (ex.: zallpy.inhire.app → inhire.app), do mais específico ao mais geral. */
  async get(domain: string): Promise<string[]> {
    const labels = domain.trim().toLowerCase().split(".");
    const out: string[] = [];
    for (let i = 0; i <= labels.length - 2; i++) {
      for (const n of await this.list(labels.slice(i).join(".")))
        if (!out.includes(n.note)) out.push(n.note);
    }
    return out;
  }

  async add(domain: string, note: string): Promise<void> {
    const d = domain.trim().toLowerCase().slice(0, MAX_DOMAIN_CHARS);
    const n = note.trim().slice(0, MAX_NOTE_CHARS);
    if (!d || !n) return;
    await this.db.transaction().execute(async (trx) => {
      await insertIgnore(trx, this.dialect, "site_notes", {
        domain: d,
        note: n,
        created_at: this.now().toISOString(),
      });
      const old = await trx
        .selectFrom("site_notes")
        .select("id")
        .where("domain", "=", d)
        .orderBy("id", "desc")
        .limit(ALL)
        .offset(MAX_NOTES_PER_DOMAIN)
        .execute();
      if (old.length)
        await trx
          .deleteFrom("site_notes")
          .where(
            "id",
            "in",
            old.map((o) => o.id),
          )
          .execute();
    });
  }

  /** Mais antigas primeiro. */
  async list(domain?: string): Promise<SiteNoteRecord[]> {
    let q = this.db.selectFrom("site_notes").selectAll();
    if (domain) q = q.where("domain", "=", domain.trim().toLowerCase()).orderBy("id");
    else q = q.orderBy("domain").orderBy("id");
    return (await q.execute()).map((r) => ({
      id: r.id,
      domain: r.domain,
      note: r.note,
      createdAt: r.created_at,
    }));
  }

  async delete(id: number): Promise<boolean> {
    const r = await this.db.deleteFrom("site_notes").where("id", "=", id).executeTakeFirst();
    return Number(r.numDeletedRows) > 0;
  }
}
