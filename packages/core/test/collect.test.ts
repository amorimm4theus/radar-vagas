import { type Job, type JobInput, Profile } from "@radar/contracts";
import { describe, expect, it } from "vitest";
import {
  BlockedError,
  collectJobs,
  type JobRepository,
  type JobSource,
  type Logger,
} from "../src/index.js";

const raw = (id: string, title: string): JobInput => ({
  id,
  source: "fake",
  sourceId: id,
  url: `https://example.com/${id}`,
  title,
  company: "ACME",
  description: "Node.js React remoto",
  collectedAt: "2026-12-15T00:00:00Z",
});

function memRepo(): JobRepository & { saved: Job[] } {
  const saved: Job[] = [];
  return {
    saved,
    async upsertMany(jobs) {
      saved.push(...jobs);
      return { inserted: jobs.length, updated: 0 };
    },
    async list() {
      return { items: saved, total: saved.length };
    },
    async get(id) {
      return saved.find((j) => j.id === id) ?? null;
    },
    async updateStatus() {
      return null;
    },
    async all() {
      return saved;
    },
  };
}
const logs: string[] = [];
const logger: Logger = {
  debug: () => {},
  info: (_s, m) => logs.push(m),
  warn: (_s, m) => logs.push(`WARN ${m}`),
  error: (_s, m) => logs.push(`ERR ${m}`),
};
const clock = { now: () => new Date("2026-12-15T00:00:00Z"), sleep: async () => {} };

describe("collectJobs", () => {
  it("enriquece, deduplica e isola fonte bloqueada", async () => {
    const ok: JobSource = {
      id: "ok",
      label: "OK",
      search: async () => [
        raw("1", "Dev Full Stack Node"),
        { ...raw("1b", "Dev Full Stack Node"), source: "outra", url: "https://outra.example/1b" },
      ],
    };
    const blocked: JobSource = {
      id: "b",
      label: "Bloq",
      search: async () => {
        throw new BlockedError("b", "HTTP 429");
      },
    };
    const repo = memRepo();
    const res = await collectJobs(
      {
        sources: [blocked, ok],
        repo,
        logger,
        clock,
        profile: () => Profile.parse({ skills: ["Node.js"] }),
      },
      { keywords: ["node"], cities: [], remoteOnly: false, limit: 10 },
    );
    expect(res.perSource.b).toMatchObject({ blocked: true, found: 0 });
    expect(res.perSource.ok?.found).toBe(2);
    expect(repo.saved).toHaveLength(1);
    expect(repo.saved[0]?.mode).toBe("remoto");
    expect(repo.saved[0]?.techs).toContain("Node.js");
    expect(logs.some((l) => l.startsWith("WARN Bloq"))).toBe(true);
  });

  it("ignora vaga já salva com outro id (mesma empresa e título)", async () => {
    const repo = memRepo();
    const ok: JobSource = {
      id: "ok",
      label: "OK",
      search: async () => [raw("2", "Dev Full Stack Node")],
    };
    const deps = { sources: [ok], repo, logger, clock, profile: () => Profile.parse({}) };
    const q = { keywords: ["node"], cities: [], remoteOnly: false, limit: 10 };
    await collectJobs(deps, q);
    const again: JobSource = {
      id: "x",
      label: "X",
      search: async () => [
        { ...raw("9", "Dev Full Stack Node"), source: "x", url: "https://other.example/9" },
      ],
    };
    const res = await collectJobs({ ...deps, sources: [again] }, q);
    expect(res.skipped).toBe(1);
    expect(repo.saved).toHaveLength(1);
  });
});

describe("vagas antigas (maxAgeDays)", () => {
  const run = async (publishedAt: string | null, maxAgeDays?: number) => {
    const repo = memRepo();
    const src: JobSource = {
      id: "s",
      label: "S",
      search: async () => [{ ...raw("p", "Dev Node"), publishedAt }],
    };
    const res = await collectJobs(
      { sources: [src], repo, logger, clock, profile: () => Profile.parse({}), maxAgeDays },
      { keywords: ["node"], cities: [], remoteOnly: false, limit: 5 },
    );
    return { repo, res };
  };

  it.each([
    ["publicada há 10 dias", "2026-12-05T00:00:00Z", undefined, 1],
    ["publicada há 31 dias (padrão 30)", "2026-11-14T00:00:00Z", undefined, 0],
    ["publicada em agosto", "2026-08-20T00:00:00Z", undefined, 0],
    ["sem data de publicação", null, undefined, 1],
    ["limite configurável", "2026-11-14T00:00:00Z", 60, 1],
  ])("%s", async (_nome, publishedAt, maxAgeDays, saved) => {
    const { repo, res } = await run(publishedAt, maxAgeDays);
    expect(repo.saved).toHaveLength(saved);
    expect(res.perSource.s?.found).toBe(saved);
  });
});

describe("aviso de candidatura parecida", () => {
  it("marca nota quando já existe candidatura com nome diferente", async () => {
    const repo = memRepo();
    repo.saved.push({
      ...(await import("@radar/contracts")).Job.parse({
        ...raw("old", "Desenvolvedor Full Stack Sr. II (Curitiba)"),
        company: "ALLSTRATEGY / Prophix",
        source: "legacy",
        url: "https://legacy.example/1",
      }),
      status: "enviada",
    });
    const src: JobSource = {
      id: "g",
      label: "G",
      search: async () => [
        {
          ...raw("n1", "Desenvolvedor de Software Full Stack Sr. II"),
          company: "Prophix Latam",
          source: "gupy",
        },
      ],
    };
    await collectJobs(
      { sources: [src], repo, logger, clock, profile: () => Profile.parse({}) },
      { keywords: ["x"], cities: [], remoteOnly: false, limit: 5 },
    );
    const novo = repo.saved.find((j) => j.sourceId === "n1");
    expect(novo?.notes).toContain("Parecida com candidatura já registrada");
  });
});
