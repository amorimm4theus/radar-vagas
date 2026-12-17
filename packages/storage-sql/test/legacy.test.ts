import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Job } from "@radar/contracts";
import BetterSqlite3 from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createSqlStorage, parseDatabaseUrl, type Storage, verifyCounts } from "../src/index.js";
import { serverTarget } from "./support.js";

// Esquema do antigo esquema antigo (user_version 3).
const LEGACY_DDL = `
  CREATE TABLE jobs (id TEXT PRIMARY KEY, source TEXT NOT NULL, status TEXT NOT NULL, mode TEXT NOT NULL,
    uf TEXT, salary_max REAL, score REAL NOT NULL DEFAULT 0, company TEXT NOT NULL, title TEXT NOT NULL,
    collected_at TEXT NOT NULL, data TEXT NOT NULL);
  CREATE TABLE logs (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, level TEXT NOT NULL,
    scope TEXT NOT NULL, message TEXT NOT NULL, data TEXT);
  CREATE TABLE runs (id TEXT PRIMARY KEY, started_at TEXT NOT NULL, finished_at TEXT, query TEXT NOT NULL, result TEXT);
  CREATE TABLE profile (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL);
  CREATE TABLE agent_runs (id TEXT PRIMARY KEY, task TEXT NOT NULL, status TEXT NOT NULL, started_at TEXT NOT NULL,
    finished_at TEXT, steps INTEGER NOT NULL DEFAULT 0, usage TEXT, summary TEXT NOT NULL DEFAULT '',
    tabs TEXT NOT NULL DEFAULT '[]');
  CREATE TABLE site_notes (id INTEGER PRIMARY KEY AUTOINCREMENT, domain TEXT NOT NULL, note TEXT NOT NULL,
    created_at TEXT NOT NULL, UNIQUE (domain, note));
  CREATE TABLE answers (id INTEGER PRIMARY KEY AUTOINCREMENT, question_norm TEXT NOT NULL UNIQUE,
    question TEXT NOT NULL, answer TEXT NOT NULL, updated_at TEXT NOT NULL);
`;

const legacyJob = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  source: "gupy",
  sourceId: id,
  url: `https://x.test/${id}`,
  title: `Dev ${id}`,
  company: "Acme",
  description: "usamos laravel",
  city: null,
  uf: "SP",
  country: "BR",
  mode: "remoto",
  contract: null,
  salary: { text: "", min: 5000, max: 9000 },
  techs: ["PHP", "Laravel"],
  publishedAt: null,
  collectedAt: "2026-01-02T00:00:00Z",
  score: 70,
  status: "enviada",
  notes: "mandei",
  ...over,
});

let dir: string;
let legacy: string;
let open: Storage[] = [];

function seedLegacy(version = 3) {
  const db = new BetterSqlite3(legacy);
  db.exec(LEGACY_DDL);
  const putJob = db.prepare(
    "INSERT INTO jobs (id, source, status, mode, uf, salary_max, score, company, title, collected_at, data) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
  );
  for (const j of [legacyJob("a"), legacyJob("b", { status: "nova", notes: "", techs: ["Go"] })])
    putJob.run(
      j.id,
      j.source,
      j.status,
      j.mode,
      j.uf,
      9000,
      j.score,
      j.company,
      j.title,
      j.collectedAt,
      JSON.stringify(j),
    );
  db.prepare("INSERT INTO logs (at, level, scope, message, data) VALUES (?,?,?,?,?)").run(
    "t1",
    "info",
    "s",
    "um",
    '{"x":1}',
  );
  db.prepare("INSERT INTO logs (at, level, scope, message, data) VALUES (?,?,?,?,?)").run(
    "t2",
    "warn",
    "s",
    "dois",
    null,
  );
  db.prepare(
    "INSERT INTO runs (id, started_at, finished_at, query, result) VALUES (?,?,?,?,?)",
  ).run("r1", "2026-01-01T00:00:00Z", null, '{"keywords":["php"]}', null);
  db.prepare("INSERT INTO profile (id, data) VALUES (1, ?)").run('{"name":"Ana","skills":["php"]}');
  db.prepare(
    "INSERT INTO agent_runs (id, task, status, started_at, finished_at, steps, usage, summary, tabs) VALUES (?,?,?,?,?,?,?,?,?)",
  ).run("ar1", "t", "finished", "2026-01-01T00:00:00Z", null, 3, '{"calls":2}', "ok", "[7]");
  db.prepare("INSERT INTO site_notes (domain, note, created_at) VALUES (?,?,?)").run(
    "gupy.io",
    "nota",
    "2026-01-01T00:00:00Z",
  );
  db.prepare(
    "INSERT INTO answers (question_norm, question, answer, updated_at) VALUES (?,?,?,?)",
  ).run("voce possui cnpj", "Você possui CNPJ?", "Sim", "2026-01-01T00:00:00Z");
  db.pragma(`user_version = ${version}`);
  db.pragma("wal_checkpoint(TRUNCATE)");
  db.close();
}

const fingerprint = () => ({
  sha: createHash("sha256").update(readFileSync(legacy)).digest("hex"),
  mtime: statSync(legacy).mtimeMs,
});

const make = async (url: string, log?: (m: string, d?: Record<string, unknown>) => void) => {
  const s = await createSqlStorage(url, { legacySqlitePath: legacy, ...(log ? { log } : {}) });
  open.push(s);
  return s;
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "radar-legacy-"));
  legacy = join(dir, "radar.db");
});
afterEach(async () => {
  for (const s of open.splice(0)) await s.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("importação do SQLite antigo", () => {
  it("copia tudo para o banco vazio, loga as contagens e não toca no arquivo antigo", async () => {
    seedLegacy();
    const before = fingerprint();
    const logs: Array<[string, Record<string, unknown> | undefined]> = [];
    const s = await make("sqlite::memory:", (m, d) => logs.push([m, d]));

    expect(await s.jobs.get("a")).toMatchObject({
      status: "enviada",
      notes: "mandei",
      scoreReasons: [],
    });
    expect((await s.jobs.list({ techs: ["laravel"] })).items.map((j: Job) => j.id)).toEqual(["a"]);
    expect((await s.jobs.list({ minSalary: 9000 })).total).toBe(2);
    expect((await s.logs.recent(10)).map((l) => l.message)).toEqual(["dois", "um"]);
    expect((await s.logs.recent(2))[1]?.data).toEqual({ x: 1 });
    expect((await s.runs.recent(5))[0]).toMatchObject({ id: "r1", query: { keywords: ["php"] } });
    expect(await s.profile.get()).toMatchObject({ name: "Ana" });
    expect(await s.agentRuns.get("ar1")).toMatchObject({ tabs: [7], usage: { calls: 2 } });
    expect(await s.siteNotes.get("gupy.io")).toEqual(["nota"]);
    expect(await s.answers.get("você possui cnpj")).toBe("Sim");
    // ids seguem de onde pararam
    expect((await s.logs.append({ at: "t3", level: "info", scope: "s", message: "três" })).id).toBe(
      3,
    );

    const imported = logs.find(([m]) => m.includes("importado"));
    expect(imported?.[1]).toMatchObject({
      jobs: 2,
      logs: 2,
      runs: 1,
      profile: 1,
      agent_runs: 1,
      site_notes: 1,
      answers: 1,
    });
    expect(fingerprint()).toEqual(before);
  });

  it("importa de um banco antigo na versão 1 (sem agent_runs nem answers)", async () => {
    seedLegacy(1);
    const db = new BetterSqlite3(legacy);
    db.exec("DROP TABLE agent_runs; DROP TABLE site_notes; DROP TABLE answers;");
    db.close();
    const s = await make("sqlite::memory:");
    expect(await s.jobs.all()).toHaveLength(2);
    expect(await s.answers.count()).toBe(0);
  });

  it("não importa duas vezes: só com o banco novo vazio", async () => {
    seedLegacy();
    const target = `sqlite://${join(dir, "novo.db")}`;
    const first = await make(target);
    expect(await first.jobs.all()).toHaveLength(2);
    await first.jobs.updateStatus("b", "descartada");
    await first.close();
    open = [];
    const logs: string[] = [];
    const again = await make(target, (m) => logs.push(m));
    expect(await again.jobs.get("b")).toMatchObject({ status: "descartada" });
    expect(logs.some((m) => m.includes("importado"))).toBe(false);
  });

  it("ignora arquivo ausente ou com user_version 0", async () => {
    expect(await (await make("sqlite::memory:")).jobs.all()).toHaveLength(0);
    const db = new BetterSqlite3(legacy);
    db.exec(LEGACY_DDL);
    db.close();
    expect(await (await make("sqlite::memory:")).jobs.all()).toHaveLength(0);
  });

  it("não importa quando o destino é o próprio arquivo antigo", async () => {
    seedLegacy();
    await expect(
      createSqlStorage(`sqlite://${legacy}`, { legacySqlitePath: legacy }),
    ).rejects.toThrow(/antigo/);
  });
});

describe("importação com falha", () => {
  it("loga em pt-BR com o caminho, sobe com banco vazio e não altera o arquivo antigo", async () => {
    seedLegacy();
    const db = new BetterSqlite3(legacy);
    db.prepare("UPDATE jobs SET data = 'isto não é json' WHERE id = 'b'").run();
    db.pragma("wal_checkpoint(TRUNCATE)");
    db.close();
    const before = fingerprint();
    const warns: Array<[string, Record<string, unknown> | undefined]> = [];
    const s = await createSqlStorage("sqlite::memory:", {
      legacySqlitePath: legacy,
      warn: (m, d) => warns.push([m, d]),
    });
    open.push(s);
    // transação desfeita: nada de importação parcial
    expect(await s.jobs.all()).toHaveLength(0);
    expect(await s.answers.count()).toBe(0);
    expect(warns).toHaveLength(1);
    expect(warns[0]?.[0]).toMatch(/Não foi possível importar/);
    expect(warns[0]?.[0]).toContain(legacy);
    expect(fingerprint()).toEqual(before);
    // o servidor segue funcional
    await s.answers.set("Oi?", "ola");
    expect(await s.answers.get("Oi?")).toBe("ola");
  });

  it("verifyCounts acusa divergência entre origem e destino", () => {
    expect(() => verifyCounts({ jobs: 2, logs: 1 }, { jobs: 2, logs: 1 })).not.toThrow();
    expect(() => verifyCounts({ jobs: 2, logs: 1 }, { jobs: 1, logs: 1 })).toThrow(/jobs.*2.*1/);
  });
});

describe("URL", () => {
  it("reconhece os esquemas", () => {
    expect(parseDatabaseUrl("sqlite::memory:")).toEqual({ dialect: "sqlite", target: ":memory:" });
    expect(parseDatabaseUrl("sqlite:///home/x/radar.db").target).toBe("/home/x/radar.db");
    expect(parseDatabaseUrl("sqlite://rel.db").target).toBe("rel.db");
    expect(parseDatabaseUrl("sqlite:rel.db").target).toBe("rel.db");
    expect(parseDatabaseUrl("postgresql://u@h/db").dialect).toBe("postgres");
    expect(parseDatabaseUrl("postgres://u@h/db").dialect).toBe("postgres");
    expect(parseDatabaseUrl("mysql://u@h/db").dialect).toBe("mysql");
    expect(() => parseDatabaseUrl("mongodb://x")).toThrow(/não suportado/);
  });
});

for (const [name, envUrl] of [
  ["postgres", process.env.RADAR_TEST_PG_URL],
  ["mysql", process.env.RADAR_TEST_MYSQL_URL],
] as const) {
  describe.skipIf(!envUrl)(`importação do SQLite antigo para ${name}`, () => {
    it("copia os dados e continua as sequências de id", async () => {
      seedLegacy();
      const target = serverTarget(envUrl as string);
      const url = await target.fresh();
      try {
        const s = await make(url);
        expect((await s.jobs.list({ techs: ["php"] })).items.map((j: Job) => j.id)).toEqual(["a"]);
        expect(await s.answers.get("Você possui CNPJ?")).toBe("Sim");
        expect(
          (await s.logs.append({ at: "t3", level: "info", scope: "s", message: "três" })).id,
        ).toBe(3);
        await s.siteNotes.add("gupy.io", "outra");
        expect((await s.siteNotes.list("gupy.io")).map((n) => n.id)).toEqual([1, 2]);
        await s.close();
        open = [];
      } finally {
        await target.cleanup?.(url);
      }
    });
  });
}
