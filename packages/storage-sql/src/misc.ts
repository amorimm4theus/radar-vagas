/** Stores simples: logs, execuções de busca e perfil. */
import { type LogEvent, Profile, type SearchQuery } from "@radar/contracts";
import type { CollectResult, LogStore } from "@radar/core";
import type { Db, Dialect } from "./schema.js";
import { insertReturningId, upsert } from "./sql.js";

export class SqlLogStore implements LogStore {
  constructor(
    private readonly db: Db,
    private readonly dialect: Dialect,
  ) {}

  async append(e: Omit<LogEvent, "id">): Promise<LogEvent> {
    const id = await insertReturningId(
      this.dialect,
      this.db.insertInto("logs").values({
        at: e.at,
        level: e.level,
        scope: e.scope,
        message: e.message,
        data: e.data ? JSON.stringify(e.data) : null,
      }),
    );
    return { ...e, id };
  }

  /** Mais recentes primeiro. */
  async recent(limit: number, scope?: string): Promise<LogEvent[]> {
    let q = this.db.selectFrom("logs").selectAll();
    if (scope) q = q.where("scope", "=", scope);
    const rows = await q.orderBy("id", "desc").limit(limit).execute();
    return rows.map((r) => ({
      id: r.id,
      at: r.at,
      level: r.level as LogEvent["level"],
      scope: r.scope,
      message: r.message,
      ...(r.data ? { data: JSON.parse(r.data) as Record<string, unknown> } : {}),
    }));
  }
}

export interface RunRecord {
  id: string;
  startedAt: string;
  finishedAt: string | null;
  query: SearchQuery;
  result: CollectResult | { error: string } | null;
}

export interface RunStore {
  start(run: { id: string; startedAt: string; query: SearchQuery }): Promise<void>;
  finish(id: string, finishedAt: string, result: RunRecord["result"]): Promise<void>;
  recent(limit: number): Promise<RunRecord[]>;
}

export class SqlRunStore implements RunStore {
  constructor(private readonly db: Db) {}

  async start(run: { id: string; startedAt: string; query: SearchQuery }): Promise<void> {
    await this.db
      .insertInto("runs")
      .values({ id: run.id, started_at: run.startedAt, query: JSON.stringify(run.query) })
      .execute();
  }

  async finish(id: string, finishedAt: string, result: RunRecord["result"]): Promise<void> {
    await this.db
      .updateTable("runs")
      .set({ finished_at: finishedAt, result: JSON.stringify(result) })
      .where("id", "=", id)
      .execute();
  }

  async recent(limit: number): Promise<RunRecord[]> {
    const rows = await this.db
      .selectFrom("runs")
      .selectAll()
      .orderBy("started_at", "desc")
      .orderBy("id", "desc")
      .limit(limit)
      .execute();
    return rows.map((r) => ({
      id: r.id,
      startedAt: r.started_at,
      finishedAt: r.finished_at,
      query: JSON.parse(r.query) as SearchQuery,
      result: r.result ? (JSON.parse(r.result) as RunRecord["result"]) : null,
    }));
  }
}

export interface ProfileStore {
  get(): Promise<Profile>;
  set(profile: Profile): Promise<Profile>;
}

export class SqlProfileStore implements ProfileStore {
  constructor(
    private readonly db: Db,
    private readonly dialect: Dialect,
  ) {}

  async get(): Promise<Profile> {
    const row = await this.db
      .selectFrom("profile")
      .select("data")
      .where("id", "=", 1)
      .executeTakeFirst();
    return Profile.parse(row ? JSON.parse(row.data) : {});
  }

  async set(profile: Profile): Promise<Profile> {
    const p = Profile.parse(profile);
    await upsert(
      this.db,
      this.dialect,
      "profile",
      { id: 1, data: JSON.stringify(p) },
      ["id"],
      ["data"],
    );
    return p;
  }
}
