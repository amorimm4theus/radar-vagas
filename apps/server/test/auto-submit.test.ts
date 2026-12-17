import type { Job, JobInput } from "@radar/contracts";
import type { Clock } from "@radar/core";
import { enrichJob } from "@radar/domain";
import { describe, expect, it } from "vitest";
import { makeApp } from "./helpers.js";

let now = new Date("2026-12-15T10:00:00Z");
const clock: Clock = { now: () => now, sleep: async () => {} };

function setup() {
  now = new Date("2026-12-15T10:00:00Z");
  return makeApp({ clock });
}

const job = (n: number, url: string, status: Job["status"]): JobInput => ({
  id: `j${n}`,
  source: "x",
  sourceId: `${n}`,
  url,
  title: `Dev ${n}`,
  company: "Acme",
  collectedAt: "2026-12-01T00:00:00Z",
  status,
});

async function seedReviewed(
  storage: Awaited<ReturnType<typeof setup>>["storage"],
  n: number,
  host = "acme.gupy.io",
) {
  const profile = await storage.profile.get();
  await storage.jobs.upsertMany(
    Array.from({ length: n }, (_, i) =>
      enrichJob(
        job(i + 1, `https://${host}/jobs/${i + 1}`, i % 2 ? "processo" : "enviada"),
        profile,
      ),
    ),
  );
}

describe("envio automático no servidor", () => {
  it("vem desligado por padrão", async () => {
    const { app } = await setup();
    const p = (await app.inject("/api/profile")).json();
    expect(p.autoSubmit).toEqual({
      mode: "off",
      domains: [],
      dailyLimit: 30,
      minScore: 60,
      requireReviewedCount: 3,
    });
    const st = (await app.inject("/api/auto-submit")).json();
    expect(st.domains.every((d: { enabled: boolean }) => !d.enabled)).toBe(true);
    expect((await app.inject("/api/auto-submit/allowed?domain=gupy.io")).json().allowed).toBe(
      false,
    );
  });

  it("POST recusa com 409 sem candidaturas revisadas suficientes", async () => {
    const { app, storage } = await setup();
    await seedReviewed(storage, 2);
    const r = await app.inject({ method: "POST", url: "/api/auto-submit/gupy.io" });
    expect(r.statusCode).toBe(409);
    expect(r.json().error).toContain("2 de 3");
    expect((await storage.profile.get()).autoSubmit.domains).toEqual([]);
  });

  it("não conta vagas novas nem de outro site", async () => {
    const { app, storage } = await setup();
    const profile = await storage.profile.get();
    await storage.jobs.upsertMany([
      enrichJob(job(1, "https://acme.gupy.io/1", "enviada"), profile),
      enrichJob(job(2, "https://acme.gupy.io/2", "nova"), profile),
      enrichJob(job(3, "https://gupy.io.evil.com/3", "enviada"), profile),
      enrichJob(job(4, "https://jobs.lever.co/4", "enviada"), profile),
      enrichJob(job(5, "https://acme.gupy.io/5", "oferta"), profile),
    ]);
    const st = (await app.inject("/api/auto-submit")).json();
    expect(st.domains.find((d: { domain: string }) => d.domain === "gupy.io").reviewed).toBe(2);
  });

  it("POST liga com 3 revisadas e DELETE desliga", async () => {
    const { app, storage } = await setup();
    await seedReviewed(storage, 3);
    expect((await app.inject({ method: "POST", url: "/api/auto-submit/gupy.io" })).statusCode).toBe(
      200,
    );
    expect((await storage.profile.get()).autoSubmit.domains).toEqual(["gupy.io"]);
    expect(
      (await app.inject("/api/auto-submit/allowed?domain=https://x.gupy.io/a")).json().allowed,
    ).toBe(true);
    await app.inject({ method: "DELETE", url: "/api/auto-submit/gupy.io" });
    expect((await storage.profile.get()).autoSubmit.domains).toEqual([]);
  });

  it("PUT do perfil passa pelo mesmo portão", async () => {
    const { app, storage } = await setup();
    const base = (await app.inject("/api/profile")).json();
    const body = { ...base, autoSubmit: { ...base.autoSubmit, domains: ["gupy.io"] } };
    const no = await app.inject({ method: "PUT", url: "/api/profile", payload: body });
    expect(no.statusCode).toBe(409);
    expect(no.json().error).toContain("0 de 3");
    await seedReviewed(storage, 3);
    expect(
      (await app.inject({ method: "PUT", url: "/api/profile", payload: body })).statusCode,
    ).toBe(200);
  });

  it("recusa domínios proibidos, desconhecidos e imitações", async () => {
    const { app, storage } = await setup();
    await seedReviewed(storage, 5, "www.linkedin.com");
    for (const d of [
      "linkedin.com",
      "indeed.com",
      "catho.com.br",
      "exemplo.com",
      "gupy.io.evil.com",
    ]) {
      const r = await app.inject({ method: "POST", url: `/api/auto-submit/${d}` });
      expect(r.statusCode, d).toBe(400);
    }
    expect((await storage.profile.get()).autoSubmit.domains).toEqual([]);
  });

  it("limite diário: conta no perfil, bloqueia e zera no dia seguinte", async () => {
    const { app, storage } = await setup();
    await seedReviewed(storage, 3);
    await app.inject({ method: "POST", url: "/api/auto-submit/gupy.io" });
    const p = await storage.profile.get();
    p.autoSubmit.dailyLimit = 2;
    await storage.profile.set(p);
    await app.autoSubmit.record("gupy.io");
    expect((await app.autoSubmit.check("gupy.io")).ok).toBe(true);
    await app.autoSubmit.record("gupy.io");
    const blocked = await app.autoSubmit.check("gupy.io");
    expect(blocked).toEqual({ ok: false, reason: expect.stringContaining("limite diário de 2") });
    expect((await app.inject("/api/auto-submit/allowed?domain=gupy.io")).json().allowed).toBe(
      false,
    );
    expect((await app.inject("/api/auto-submit")).json().usedToday).toBe(2);
    now = new Date("2026-12-16T10:00:00Z");
    expect((await app.autoSubmit.check("gupy.io")).ok).toBe(true);
  });

  it("o PUT não consegue zerar o contador do dia", async () => {
    // record sem reserva também funciona (compatível)
    const { app, storage } = await setup();
    await app.autoSubmit.record("gupy.io");
    const base = (await app.inject("/api/profile")).json();
    const body = {
      ...base,
      autoSubmit: { ...base.autoSubmit, history: { date: "2026-12-15", count: 0 } },
    };
    await app.inject({ method: "PUT", url: "/api/profile", payload: body });
    expect((await storage.profile.get()).autoSubmit.history?.count).toBe(1);
  });

  it("allowed some se o portão deixar de valer", async () => {
    const { app, storage } = await setup();
    await seedReviewed(storage, 3);
    await app.inject({ method: "POST", url: "/api/auto-submit/gupy.io" });
    await storage.jobs.updateStatus("j1", "descartada");
    expect((await app.inject("/api/auto-submit/allowed?domain=gupy.io")).json().allowed).toBe(
      false,
    );
  });

  it("só conta candidaturas marcadas por você (agente e envio automático não valem)", async () => {
    const { app, storage } = await setup();
    await seedReviewed(storage, 3);
    await storage.jobs.updateStatus("j1", "enviada", "x", "agent");
    await storage.jobs.updateStatus("j2", "enviada", "x", "auto");
    const r = await app.inject({ method: "POST", url: "/api/auto-submit/gupy.io" });
    expect(r.statusCode).toBe(409);
    expect(r.json().error).toContain("1 de 3");
    await storage.jobs.updateStatus("j1", "enviada", "x", "user");
    await storage.jobs.updateStatus("j2", "enviada");
    expect((await app.inject({ method: "POST", url: "/api/auto-submit/gupy.io" })).statusCode).toBe(
      200,
    );
  });

  it("PATCH do portal vale como usuário; com by=agent não", async () => {
    const { app, storage } = await setup();
    await seedReviewed(storage, 3);
    await app.inject({
      method: "PATCH",
      url: "/api/jobs/j1",
      payload: { status: "enviada", by: "agent" },
    });
    expect((await app.inject("/api/auto-submit")).json().domains[0].reviewed).toBe(2);
    await app.inject({ method: "PATCH", url: "/api/jobs/j1", payload: { status: "enviada" } });
    expect((await app.inject("/api/auto-submit")).json().domains[0].reviewed).toBe(3);
    const bad = await app.inject({
      method: "PATCH",
      url: "/api/jobs/j1",
      payload: { status: "enviada", by: "auto" },
    });
    expect(bad.statusCode).toBe(400);
  });

  it("3 tentativas simultâneas com 1 vaga sobrando: só 1 passa; falha devolve a reserva", async () => {
    const { app, storage } = await setup();
    await seedReviewed(storage, 3);
    await app.inject({ method: "POST", url: "/api/auto-submit/gupy.io" });
    const p = await storage.profile.get();
    p.autoSubmit.dailyLimit = 2;
    await storage.profile.set(p);
    await app.autoSubmit.record("gupy.io");
    const res = await Promise.all([1, 2, 3].map(() => app.autoSubmit.reserve("gupy.io")));
    expect(res.filter((r) => r.ok)).toHaveLength(1);
    await app.autoSubmit.release("gupy.io");
    expect((await app.autoSubmit.reserve("gupy.io")).ok).toBe(true);
    await app.autoSubmit.record("gupy.io");
    expect((await app.autoSubmit.reserve("gupy.io")).ok).toBe(false);
    expect((await app.inject("/api/auto-submit")).json().usedToday).toBe(2);
  });

  it("requireReviewedCount abaixo de 3 é recusado no perfil e ignorado no servidor", async () => {
    const { app, storage } = await setup();
    const base = (await app.inject("/api/profile")).json();
    const low = { ...base, autoSubmit: { ...base.autoSubmit, requireReviewedCount: 1 } };
    expect(
      (await app.inject({ method: "PUT", url: "/api/profile", payload: low })).statusCode,
    ).toBe(400);
    await seedReviewed(storage, 2);
    // mesmo se o valor 1 vier de um perfil adulterado direto no banco, valem 3
    const fake = { ...(await storage.profile.get()) };
    fake.autoSubmit = { ...fake.autoSubmit, requireReviewedCount: 1 };
    await expect(app.autoSubmit.assertCanEnable("gupy.io", fake.autoSubmit)).rejects.toMatchObject({
      status: 409,
    });
  });

  describe("modo volume", () => {
    async function volume(extra: Partial<Job> = {}) {
      const { app, storage } = await setup();
      const p = await storage.profile.get();
      p.autoSubmit.mode = "volume";
      p.autoSubmit.minScore = 60;
      await storage.profile.set(p);
      const base = (n: number, over: Partial<Job>): JobInput => ({
        ...job(n, `https://acme.gupy.io/jobs/${n}`, "nova"),
        ...over,
      });
      const mk = (n: number, over: Partial<Job>) =>
        ({ ...enrichJob(base(n, over), p), ...over, ...extra }) as Job;
      return { app, storage, mk };
    }

    it("libera qualquer ATS elegível sem exigir revisões, mas nunca LinkedIn/Indeed", async () => {
      const { app } = await volume();
      expect((await app.autoSubmit.check("gupy.io")).ok).toBe(true);
      expect((await app.autoSubmit.check("jobs.lever.co")).ok).toBe(true);
      for (const d of ["linkedin.com", "indeed.com", "exemplo.com"])
        expect((await app.autoSubmit.check(d)).ok, d).toBe(false);
      expect((await app.inject("/api/auto-submit")).json()).toMatchObject({
        mode: "volume",
        minScore: 60,
      });
    });

    it("portão por vaga: nota, status e aviso de parecida", async () => {
      const { app } = await volume();
      const gate = (j: { score: number; status: string; notes?: string }) =>
        app.autoSubmit.gateJob(j);
      expect((await gate({ score: 60, status: "nova" })).ok).toBe(true);
      expect((await gate({ score: 90, status: "interesse" })).ok).toBe(true);
      expect((await gate({ score: 59, status: "nova" })).ok).toBe(false);
      expect((await gate({ score: 90, status: "enviada" })).ok).toBe(false);
      expect(
        (
          await gate({
            score: 90,
            status: "nova",
            notes: "⚠ Parecida com candidatura já registrada (enviada)",
          })
        ).ok,
      ).toBe(false);
      expect((await app.autoSubmit.gateJob(null)).ok).toBe(false);
    });

    it("allowed com a URL da vaga aplica o portão de nota", async () => {
      const { app, storage, mk } = await volume();
      await storage.jobs.upsertMany([mk(1, { score: 80 }), mk(2, { score: 10 })]);
      const ok = await app.inject(
        "/api/auto-submit/allowed?domain=gupy.io&url=https://acme.gupy.io/jobs/1/apply",
      );
      const low = await app.inject(
        "/api/auto-submit/allowed?domain=gupy.io&url=https://acme.gupy.io/jobs/2/apply",
      );
      expect(ok.json().allowed).toBe(true);
      expect(low.json()).toMatchObject({
        allowed: false,
        reason: expect.stringContaining("nota 10"),
      });
    });

    it("allowed com jobId confere a vaga pelo id mesmo com URL de candidatura", async () => {
      const { app, storage, mk } = await volume();
      await storage.jobs.upsertMany([mk(1, { score: 80 }), mk(2, { score: 10 })]);
      const apply = "https://acme.gupy.io/candidates/applications/785/steps/44/curriculum";
      const q = (id: string, domain = "gupy.io", url = apply) =>
        app.inject(
          `/api/auto-submit/allowed?domain=${domain}&url=${encodeURIComponent(url)}&jobId=${id}`,
        );
      const j1 = (await storage.jobs.all()).find((j) => j.url.endsWith("/1"))?.id ?? "";
      const j2 = (await storage.jobs.all()).find((j) => j.url.endsWith("/2"))?.id ?? "";
      expect((await q(j1)).json().allowed).toBe(true);
      expect((await q(j2)).json()).toMatchObject({
        allowed: false,
        reason: expect.stringContaining("nota 10"),
      });
      expect((await q("inexistente")).json().allowed).toBe(false);
      // domínio da aba diferente do da vaga
      expect((await q(j1, "jobs.lever.co", "https://jobs.lever.co/x/apply")).json().allowed).toBe(
        false,
      );
      // outra empresa no mesmo ATS (redirecionamento)
      expect(
        (await q(j1, "gupy.io", "https://rival.gupy.io/candidates/applications/9")).json(),
      ).toMatchObject({ allowed: false, reason: expect.stringContaining("vaga desta tarefa") });
      // sem URL continua negando
      expect(
        (await app.inject(`/api/auto-submit/allowed?domain=gupy.io&jobId=${j1}`)).json().allowed,
      ).toBe(false);
    });

    it("no modo volume, allowed sem URL nega", async () => {
      const { app } = await volume();
      const r = await app.inject("/api/auto-submit/allowed?domain=gupy.io");
      expect(r.json()).toMatchObject({ allowed: false, reason: expect.stringContaining("URL") });
    });

    it("fora do modo volume o portão por vaga não restringe", async () => {
      const { app, storage } = await setup();
      expect((await app.autoSubmit.gateJob({ score: 0, status: "enviada" })).ok).toBe(true);
      expect((await storage.profile.get()).autoSubmit.mode).toBe("off");
    });

    it("limite diário (padrão 30, teto 100) com reserva atômica", async () => {
      const { app, storage } = await volume();
      const p = await storage.profile.get();
      expect(p.autoSubmit.dailyLimit).toBe(30);
      p.autoSubmit.dailyLimit = 2;
      await storage.profile.set(p);
      const res = await Promise.all([1, 2, 3].map(() => app.autoSubmit.reserve("gupy.io")));
      expect(res.filter((r) => r.ok)).toHaveLength(2);
      const base = (await app.inject("/api/profile")).json();
      const bad = await app.inject({
        method: "PUT",
        url: "/api/profile",
        payload: { ...base, autoSubmit: { ...base.autoSubmit, dailyLimit: 101 } },
      });
      expect(bad.statusCode).toBe(400);
    });

    it("PUT do perfil liga o volume sem o portão de revisões", async () => {
      const { app, storage } = await setup();
      const base = (await app.inject("/api/profile")).json();
      const r = await app.inject({
        method: "PUT",
        url: "/api/profile",
        payload: {
          ...base,
          autoSubmit: { ...base.autoSubmit, mode: "volume", domains: ["gupy.io"] },
        },
      });
      expect(r.statusCode).toBe(200);
      expect((await storage.profile.get()).autoSubmit.mode).toBe("volume");
      expect(await app.autoSubmit.anyEnabled()).toBe(true);
    });

    it("perfil antigo sem mode: com sites vira por-site, sem sites fica desligado", async () => {
      const { Profile } = await import("@radar/contracts");
      expect(Profile.parse({ autoSubmit: { domains: ["gupy.io"] } }).autoSubmit.mode).toBe(
        "por-site",
      );
      expect(Profile.parse({ autoSubmit: {} }).autoSubmit.mode).toBe("off");
    });
  });
});
