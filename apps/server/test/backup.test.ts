import { Job, type JobInput } from "@radar/contracts";
import { describe, expect, it } from "vitest";
import { makeApp } from "./helpers.js";

const clock = { now: () => new Date("2026-12-15T10:00:00Z"), sleep: async () => {} };
const job = (n: number, over: Partial<JobInput> = {}): Job =>
  Job.parse({
    id: `j${n}`,
    source: "fake",
    sourceId: `${n}`,
    url: `https://x.test/${n}`,
    title: `Dev ${n}`,
    company: `Empresa ${n}`,
    collectedAt: "2026-12-15T00:00:00Z",
    ...over,
  });

const setup = () => makeApp({ clock });

describe("backup e restauração", () => {
  it("exporta sem logs nem segredos e com nome de arquivo datado", async () => {
    process.env.LLM_API_KEY = "sk-segredo-xyz";
    const { app, storage } = await setup();
    await storage.jobs.upsertMany([job(1)]);
    await storage.logs.append({ at: "x", level: "info", scope: "s", message: "sk-segredo-xyz" });
    const r = await app.inject("/api/backup");
    delete process.env.LLM_API_KEY;
    expect(r.headers["content-disposition"]).toBe(
      'attachment; filename="radar-backup-2026-12-15.json"',
    );
    const body = r.json();
    expect(body).toMatchObject({ format: "radar-backup", version: 1 });
    expect(Object.keys(body).sort()).toEqual(
      ["agentRuns", "exportedAt", "format", "jobs", "profile", "siteNotes", "version"].sort(),
    );
    expect(r.body).not.toContain("sk-segredo-xyz");
  });

  it("ida e volta: mescla status, notas e dedup, perfil só com ?profile=1", async () => {
    const a = await setup();
    await a.storage.jobs.upsertMany([job(1), job(2)]);
    await a.storage.jobs.updateStatus("j1", "entrevista", "boa conversa");
    await a.storage.siteNotes.add("gupy.io", "botão fica no fim");
    await a.storage.agentRuns.save({
      id: "r1",
      task: "t",
      status: "done",
      startedAt: "2026-12-14T00:00:00Z",
      finishedAt: null,
      steps: 2,
      usage: null,
      summary: "ok",
      tabs: [1],
    });
    await a.storage.profile.set({ ...(await a.storage.profile.get()), name: "Fulano" });
    const backup = (await a.app.inject("/api/backup")).json();

    const b = await setup();
    await b.storage.jobs.upsertMany([job(1)]);
    await b.storage.jobs.updateStatus("j1", "enviada");
    await b.storage.siteNotes.add("gupy.io", "botão fica no fim");

    const dry = await b.app.inject({
      method: "POST",
      url: "/api/restore?dryRun=1",
      payload: backup,
    });
    expect(dry.json()).toMatchObject({
      dryRun: true,
      jobs: { added: 1, updated: 1, unchanged: 0 },
      siteNotes: { added: 0, skipped: 1 },
      agentRuns: { added: 1 },
    });
    expect((await b.storage.jobs.all()).length).toBe(1);

    const res = await b.app.inject({ method: "POST", url: "/api/restore", payload: backup });
    expect(res.statusCode).toBe(200);
    expect((await b.storage.jobs.get("j1"))?.status).toBe("entrevista");
    expect((await b.storage.jobs.get("j1"))?.notes).toBe("boa conversa");
    expect((await b.storage.jobs.get("j2"))?.id).toBe("j2");
    expect((await b.storage.siteNotes.list()).length).toBe(1);
    expect(await b.storage.agentRuns.get("r1")).not.toBeNull();
    expect((await b.storage.profile.get()).name).not.toBe("Fulano");

    await b.app.inject({ method: "POST", url: "/api/restore?profile=1", payload: backup });
    expect((await b.storage.profile.get()).name).toBe("Fulano");
    const again = await b.app.inject({ method: "POST", url: "/api/restore", payload: backup });
    expect(again.json()).toMatchObject({ jobs: { added: 0, updated: 0, unchanged: 2 } });
  });

  it("não rebaixa o status mais avançado do banco", async () => {
    const a = await setup();
    await a.storage.jobs.upsertMany([job(1)]);
    const backup = (await a.app.inject("/api/backup")).json();
    await a.storage.jobs.updateStatus("j1", "oferta");
    await a.app.inject({ method: "POST", url: "/api/restore", payload: backup });
    expect((await a.storage.jobs.get("j1"))?.status).toBe("oferta");
  });

  it("rejeita formato ou versão errados", async () => {
    const { app } = await setup();
    const base = { exportedAt: "x", profile: {}, jobs: [] };
    for (const bad of [
      { ...base, format: "outro", version: 1 },
      { ...base, format: "radar-backup", version: 2 },
      { lixo: true },
    ]) {
      const r = await app.inject({ method: "POST", url: "/api/restore", payload: bad });
      expect(r.statusCode).toBe(400);
    }
  });
});
