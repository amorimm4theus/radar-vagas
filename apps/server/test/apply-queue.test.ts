import type { Job, JobInput } from "@radar/contracts";
import type { Logger } from "@radar/core";
import { enrichJob } from "@radar/domain";
import { createSqlStorage } from "@radar/storage-sql";
import { describe, expect, it } from "vitest";
import { ApplyQueue, type QueueRuns, taskFor } from "../src/apply-queue.js";
import type { RunMeta, RunSummary } from "../src/runs.js";

const warns: string[] = [];
const logger: Logger = {
  debug() {},
  info() {},
  warn: (_s, m) => void warns.push(m),
  error() {},
};
const clock = { now: () => new Date("2026-12-15T10:00:00Z"), sleep: async () => {} };

const mkJob = (n: number, over: Partial<Job> = {}): Job =>
  ({
    id: `j${n}`,
    source: "gupy",
    sourceId: `${n}`,
    url: `https://acme.gupy.io/jobs/${n}`,
    title: `Dev ${n}`,
    company: `Acme ${n}`,
    collectedAt: "2026-12-01T00:00:00Z",
    status: "nova",
    statusBy: "user",
    notes: "",
    score: 50 + n,
    ...over,
  }) as Job;

type Outcome = Partial<RunSummary> & { markSent?: boolean };

/** RunManager falso: cada tarefa termina conforme `outcome(jobId)`; mede a concorrência. */
function fakeRuns(outcome: (jobId: string) => Outcome, limit = 3, failStart = false) {
  const started: Array<{ task: string; meta: RunMeta }> = [];
  const waits = new Map<string, Promise<RunSummary>>();
  let active = 0;
  let peak = 0;
  const stopped: string[] = [];
  const runs: QueueRuns = {
    limit,
    get activeCount() {
      return active;
    },
    start(task, meta = {}) {
      if (failStart) throw new Error("sem vaga");
      const id = `r${started.length + 1}`;
      started.push({ task, meta });
      active++;
      peak = Math.max(peak, active);
      const jobId = /\(id (\w+),/.exec(task)?.[1] ?? "";
      const o = outcome(jobId);
      waits.set(
        id,
        new Promise((resolve) =>
          setTimeout(async () => {
            active--;
            await onDone?.(jobId, o);
            resolve({ id, status: "finished", summary: "", ...o } as RunSummary);
          }, 5),
        ),
      );
      return id;
    },
    whenDone: (id) => (waits.get(id) as Promise<RunSummary>).then((r) => r),
    stop(id) {
      stopped.push(id);
      return "ok";
    },
  };
  let onDone: ((jobId: string, o: Outcome) => void | Promise<void>) | undefined;
  return {
    runs,
    started,
    stopped,
    peak: () => peak,
    onDone: (f: typeof onDone) => {
      onDone = f;
    },
  };
}

async function setup(
  jobs: Job[],
  outcome: (jobId: string) => Outcome,
  over: { room?: boolean; failStart?: boolean } = {},
) {
  const storage = await createSqlStorage("sqlite::memory:");
  const profile = await storage.profile.get();
  await storage.jobs.upsertMany(
    jobs.map((j) => ({ ...enrichJob(j as JobInput, profile), score: j.score, notes: j.notes })),
  );
  const fr = fakeRuns(outcome, 3, over.failStart);
  fr.onDone(async (jobId, o) => {
    if (o.markSent) await storage.jobs.updateStatus(jobId, "enviada", "ok", "auto");
  });
  const cursor: boolean[] = [];
  const queue = new ApplyQueue({
    runs: fr.runs,
    jobs: storage.jobs,
    logger,
    clock,
    browser: { setCursor: async ({ animate }) => void cursor.push(animate) },
    defaultMinScore: async () => 60,
    hasRoom: async () =>
      over.room === false
        ? { ok: false, reason: "limite diário de 30 envios atingido" }
        : { ok: true },
    waitMs: 1,
  });
  return { queue, storage, fr, cursor };
}

describe("fila de candidaturas", () => {
  it("escolhe só vagas novas compatíveis em ATS elegíveis, por nota, limitadas a max", async () => {
    const { queue } = await setup(
      [
        mkJob(10, { score: 95 }),
        mkJob(11, { score: 80 }),
        mkJob(12, { score: 59 }), // abaixo da nota
        mkJob(13, { score: 90, status: "interesse" }), // só status nova entra na fila
        mkJob(14, { score: 90, notes: "⚠ Parecida com candidatura já registrada (enviada)" }),
        mkJob(15, { score: 99, url: "https://www.linkedin.com/jobs/15" }),
        mkJob(16, { score: 99, url: "https://boards.indeed.com/16" }),
        mkJob(17, { score: 99, url: "https://exemplo.com/vaga/17" }),
        mkJob(18, { score: 70, source: "outra" }),
        mkJob(19, { score: 85 }),
        mkJob(20, { score: 99, publishedAt: "2026-10-01T00:00:00Z" }), // velha (>30 dias)
      ],
      () => ({}),
    );
    const all = await queue.pick({});
    expect(all.jobs.map((j) => j.id)).toEqual(["j10", "j19", "j11", "j18"]);
    expect((await queue.pick({ max: 2 })).jobs.map((j) => j.id)).toEqual(["j10", "j19"]);
    expect((await queue.pick({ sources: ["gupy"] })).jobs.map((j) => j.id)).toEqual([
      "j10",
      "j19",
      "j11",
    ]);
    expect((await queue.pick({ minScore: 90 })).jobs.map((j) => j.id)).toEqual(["j10"]);
  });

  it("roda no máximo 3 em paralelo, uma tarefa e um grupo de abas por vaga", async () => {
    const jobs = [1, 2, 3, 4, 5, 6].map((n) => mkJob(n, { score: 70 + n }));
    const { queue, fr, cursor } = await setup(jobs, () => ({ markSent: true }));
    const st = await queue.start({ max: 6 });
    expect(st.total).toBe(6);
    await queue.idle();
    expect(fr.peak()).toBeLessThanOrEqual(3);
    expect(fr.started).toHaveLength(6);
    expect(new Set(fr.started.map((s) => s.meta.group)).size).toBe(6);
    expect(fr.started[0]?.meta.company).toBe("Acme 6");
    for (const s of fr.started) expect(s.task).toContain(`(id ${s.meta.jobId},`);
    const s = queue.status();
    expect(s).toMatchObject({
      state: "done",
      total: 6,
      done: 6,
      submitted: 6,
      awaitingReview: 0,
      failed: 0,
    });
    // animação do cursor desligada durante a fila e religada no fim
    expect(cursor).toEqual([false, true]);
  });

  it("separa enviadas, para revisar e falhas", async () => {
    const jobs = [1, 2, 3].map((n) => mkJob(n, { score: 70 + n }));
    const { queue } = await setup(jobs, (id) =>
      id === "j3"
        ? { markSent: true }
        : id === "j2"
          ? { status: "awaiting_human" }
          : { status: "error", summary: "deu ruim" },
    );
    await queue.start({});
    await queue.idle();
    const s = queue.status();
    expect(s).toMatchObject({ submitted: 1, awaitingReview: 1, failed: 1, done: 3 });
    expect(s.items.find((i) => i.jobId === "j1")?.detail).toBe("deu ruim");
  });

  it("CAPTCHA/bloqueio pausa a fila inteira e registra o motivo", async () => {
    const jobs = [1, 2, 3, 4, 5].map((n) => mkJob(n, { score: 70 + n }));
    warns.length = 0;
    const { queue, fr } = await setup(jobs, (id) =>
      id === "j5"
        ? { status: "blocked", summary: "bloqueado, ação humana necessária: CAPTCHA" }
        : {},
    );
    await queue.start({});
    await queue.idle();
    const s = queue.status();
    expect(s.state).toBe("paused");
    expect(s.reason).toContain("CAPTCHA");
    expect(warns.some((w) => w.includes("fila pausada"))).toBe(true);
    expect(fr.started.length).toBeLessThan(5); // as restantes não começaram
    expect(s.items.some((i) => i.state === "queued")).toBe(true);
    expect(s.awaitingReview).toBeGreaterThanOrEqual(1);
  });

  it("para quando o limite diário acaba", async () => {
    const { queue, fr } = await setup([mkJob(1), mkJob(2, { score: 80 })], () => ({}), {
      room: false,
    });
    await queue.start({ minScore: 0 });
    await queue.idle();
    expect(fr.started).toHaveLength(0);
    expect(queue.status().reason).toContain("limite diário");
  });

  it("parar cancela as pendentes e para as tarefas em andamento", async () => {
    const jobs = [1, 2, 3, 4, 5].map((n) => mkJob(n, { score: 70 + n }));
    const { queue, fr } = await setup(jobs, () => ({}));
    await queue.start({});
    await new Promise((r) => setTimeout(r, 1));
    queue.stop();
    await queue.idle();
    const s = queue.status();
    expect(s.state).toBe("stopped");
    expect(fr.stopped.length).toBeGreaterThan(0);
    expect(s.items.filter((i) => i.state === "cancelled").length).toBeGreaterThan(0);
  });

  it("sem vagas compatíveis termina na hora e não aceita duas filas juntas", async () => {
    const { queue } = await setup([mkJob(1, { score: 10 })], () => ({}));
    const st = await queue.start({});
    expect(st).toMatchObject({ state: "done", total: 0 });
    expect(st.reason).toContain("nenhuma vaga");
    const jobs = [1, 2].map((n) => mkJob(n, { score: 80 }));
    const b = await setup(jobs, () => ({}));
    await b.queue.start({});
    await expect(b.queue.start({})).rejects.toThrow(/andamento/);
    await b.queue.idle();
  });

  it("a tarefa pede apresentação, envio se permitido e revisão caso contrário", () => {
    const t = taskFor(mkJob(7));
    expect(t).toContain("https://acme.gupy.io/jobs/7");
    expect(t).toMatch(/apresentação/);
    expect(t).toMatch(/habilidades/);
    expect(t).toMatch(/submit_application/);
    expect(t).toMatch(/request_human_review/);
  });

  it("bloqueio para as tarefas em andamento e a fila só volta com retomada explícita", async () => {
    const jobs = [1, 2, 3].map((n) => mkJob(n, { score: 70 + n }));
    const { queue, fr } = await setup(jobs, (id) =>
      id === "j3" ? { status: "blocked", summary: "CAPTCHA" } : { status: "finished" },
    );
    await queue.start({});
    await queue.idle();
    expect(queue.status().state).toBe("paused");
    expect(fr.stopped.length).toBeGreaterThan(0);
    await expect(queue.start({})).rejects.toThrow(/pausada/);
    const again = await queue.start({}, { resume: true });
    expect(again.state).not.toBe("paused");
    await queue.idle();
  });

  it("falhas seguidas ao iniciar tarefas encerram a fila como falha", async () => {
    const { queue, fr } = await setup(
      [1, 2, 3, 4].map((n) => mkJob(n, { score: 80 })),
      () => ({}),
      {
        failStart: true,
      },
    );
    await queue.start({});
    await queue.idle();
    const s = queue.status();
    expect(s.state).toBe("failed");
    expect(s.reason).toContain("3 falhas seguidas");
    expect(fr.started).toHaveLength(0);
  });
});
