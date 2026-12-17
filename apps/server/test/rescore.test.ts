import type { JobInput } from "@radar/contracts";
import { Profile } from "@radar/contracts";
import { enrichJob } from "@radar/domain";
import { createSqlStorage } from "@radar/storage-sql";
import { describe, expect, it } from "vitest";
import { rescoreAll } from "../src/rescore.js";

const raw = (n: number): JobInput => ({
  id: `j${n}`,
  source: "fake",
  sourceId: `${n}`,
  url: `https://x.test/${n}`,
  title: "Dev PHP",
  company: "Acme",
  techs: ["PHP"],
  mode: "remoto",
  collectedAt: "2026-12-15T00:00:00Z",
});

describe("rescoreAll", () => {
  it("recalcula nota e motivos e preserva status e notas", async () => {
    const { jobs } = await createSqlStorage("sqlite::memory:");
    const old = Profile.parse({ skills: ["java"] });
    await jobs.upsertMany([enrichJob(raw(1), old)]);
    await jobs.updateStatus("j1", "enviada", "falei com o RH");
    const before = await jobs.get("j1");

    const next = Profile.parse({ skills: ["php"], modes: ["remoto"] });
    expect(await rescoreAll(jobs, next)).toBe(1);

    const after = await jobs.get("j1");
    expect(after?.score).toBeGreaterThan(before?.score ?? 0);
    expect(after?.scoreReasons.some((r) => r.label.includes("tecnologias: PHP"))).toBe(true);
    expect(after?.status).toBe("enviada");
    expect(after?.notes).toBe("falei com o RH");
  });

  it("PUT /api/profile dispara o recálculo", async () => {
    const { buildTrusted } = await import("./helpers.js");
    const storage = await createSqlStorage("sqlite::memory:");
    const app = await buildTrusted({ ...storage, sources: [], hostGuard: false });
    await storage.jobs.upsertMany([enrichJob(raw(2), Profile.parse({}))]);
    const r = await app.inject({
      method: "PUT",
      url: "/api/profile",
      payload: { skills: ["php"] },
    });
    expect(r.statusCode).toBe(200);
    const j = await storage.jobs.get("j2");
    expect(j?.scoreReasons.some((x) => x.label.includes("tecnologias: PHP"))).toBe(true);
    await app.close();
  });
});
