// Fila de candidaturas em lote: escolhe vagas e dispara tarefas, pausando em bloqueios.
import { isSafeUrl } from "@radar/agent";
import { eligibleAtsDomain, type Job, volumeGate } from "@radar/contracts";
import {
  type BrowserDriver,
  type Clock,
  isStale,
  type JobRepository,
  type Logger,
} from "@radar/core";
import type { RunMeta, RunSummary } from "./runs.js";

export type QueueItemState =
  "queued" | "running" | "submitted" | "awaiting_review" | "failed" | "cancelled";

export interface QueueItem {
  jobId: string;
  title: string;
  company: string;
  score: number;
  url: string;
  state: QueueItemState;
  runId?: string;
  detail?: string;
}

export type QueueState = "idle" | "running" | "paused" | "stopped" | "done" | "failed";

export interface QueueStatus {
  state: QueueState;
  /** Motivo da pausa (CAPTCHA/bloqueio) ou do encerramento antecipado. */
  reason: string | null;
  startedAt: string | null;
  minScore: number | null;
  total: number;
  /** Vagas que já terminaram (enviadas, para revisar, com falha ou canceladas). */
  done: number;
  submitted: number;
  awaitingReview: number;
  failed: number;
  items: QueueItem[];
}

export interface QueueRequest {
  minScore?: number;
  max?: number;
  sources?: string[];
}

export const DEFAULT_QUEUE_MAX = 10;
export const HARD_QUEUE_MAX = 100;

/** Fatia do RunManager de que a fila precisa (facilita os testes). */
export interface QueueRuns {
  start(task: string, meta?: RunMeta): string;
  whenDone(id: string): Promise<RunSummary | null>;
  stop(id: string): "ok" | "unknown" | "not_running";
  readonly activeCount: number;
  readonly limit: number;
}

export interface ApplyQueueDeps {
  runs: QueueRuns;
  jobs: JobRepository;
  logger: Logger;
  clock: Clock;
  browser?: Pick<BrowserDriver, "setCursor">;
  /** Nota mínima do perfil quando o pedido não informa. */
  defaultMinScore: () => Promise<number>;
  /** Ainda há limite diário e o ATS está liberado? Sem limite, a fila encerra. */
  hasRoom: (domain: string) => Promise<{ ok: true } | { ok: false; reason: string }>;
  /** Intervalo de espera quando todas as vagas simultâneas estão ocupadas (ms). */
  waitMs?: number;
}

export class QueueBusyError extends Error {
  constructor() {
    super("Já existe uma fila de candidaturas em andamento.");
  }
}

export class QueuePausedError extends Error {
  constructor() {
    super("A fila está pausada por um bloqueio. Resolva na aba e retome explicitamente.");
  }
}

/** Falhas seguidas ao iniciar tarefas antes de a fila ser dada como falha. */
export const MAX_START_FAILURES = 3;

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Instrução de uma vaga da fila. Termina em envio (se liberado) ou revisão humana. */
export function taskFor(job: Pick<Job, "id" | "title" | "company" | "url" | "score">): string {
  return [
    `Candidate-se à vaga "${clip(job.title, 80)}" da empresa ${clip(job.company, 60)} (id ${job.id}, nota ${job.score}).`,
    `Abra ${job.url} com open_tab e leia a descrição da vaga (snapshot ou get_job) antes de preencher.`,
    "Candidate-se com a Ficha do candidato: preencha todos os campos obrigatórios, escreva a apresentação direcionada à vaga e escolha as habilidades mais relevantes.",
    "Ao terminar o formulário, se submit_application estiver disponível, envie; senão, chame request_human_review.",
    "Em CAPTCHA, login ou verificação, pare e chame ask_user.",
  ].join(" ");
}

/**
 * Fila de candidaturas em lote ("modo volume"): escolhe vagas novas compatíveis, cada uma vira
 * uma tarefa do RunManager (aba e grupo próprios), no máximo `runs.limit` ao mesmo tempo.
 * Qualquer CAPTCHA ou bloqueio pausa a fila inteira para o humano.
 */
export class ApplyQueue {
  private state: QueueState = "idle";
  private reason: string | null = null;
  private startedAt: string | null = null;
  private minScore: number | null = null;
  private items: QueueItem[] = [];
  private stopRequested = false;
  private current: Promise<void> | null = null;

  constructor(private readonly d: ApplyQueueDeps) {}

  /** Vagas elegíveis hoje, da melhor nota para a pior. */
  async pick(req: QueueRequest = {}): Promise<{ jobs: Job[]; minScore: number }> {
    const minScore = req.minScore ?? (await this.d.defaultMinScore());
    const max = Math.min(Math.max(1, req.max ?? DEFAULT_QUEUE_MAX), HARD_QUEUE_MAX);
    const now = this.d.clock.now();
    const busy = new Set(this.items.filter((i) => i.state === "running").map((i) => i.jobId));
    const jobs = (await this.d.jobs.all())
      .filter(
        (j) =>
          j.status === "nova" &&
          !busy.has(j.id) &&
          !isStale(j.publishedAt, now) && // vaga velha costuma estar fechada
          volumeGate(j, minScore).ok &&
          eligibleAtsDomain(j.url) !== null &&
          isSafeUrl(j.url) &&
          (!req.sources?.length || req.sources.includes(j.source)),
      )
      .sort((a, b) => b.score - a.score)
      .slice(0, max);
    return { jobs, minScore };
  }

  get running(): boolean {
    return this.state === "running";
  }

  async start(req: QueueRequest = {}, opts: { resume?: boolean } = {}): Promise<QueueStatus> {
    if (this.running) throw new QueueBusyError();
    // depois de CAPTCHA/bloqueio, só recomeça se a pessoa pedir de forma explícita
    if (this.state === "paused" && !opts.resume) throw new QueuePausedError();
    const { jobs, minScore } = await this.pick(req);
    this.items = jobs.map((j) => ({
      jobId: j.id,
      title: j.title,
      company: j.company,
      score: j.score,
      url: j.url,
      state: "queued" as const,
    }));
    this.reason = null;
    this.stopRequested = false;
    this.minScore = minScore;
    this.startedAt = this.d.clock.now().toISOString();
    this.state = this.items.length ? "running" : "done";
    if (!this.items.length) this.reason = "nenhuma vaga nova compatível encontrada";
    this.d.logger.info("fila", `fila iniciada com ${this.items.length} vagas`, {
      minScore,
      total: this.items.length,
    });
    if (this.items.length) this.current = this.loop().catch((err) => this.fail(err));
    return this.status();
  }

  stop(): QueueStatus {
    if (this.state === "running" || this.state === "paused") {
      this.stopRequested = true;
      for (const i of this.items) {
        if (i.state === "queued") i.state = "cancelled";
        else if (i.state === "running" && i.runId) this.d.runs.stop(i.runId);
      }
      this.d.logger.warn("fila", "fila parada pelo usuário");
      if (this.state === "paused") this.state = "stopped";
    }
    return this.status();
  }

  /** Espera a fila terminar (testes e encerramento). */
  idle(): Promise<void> {
    return this.current ?? Promise.resolve();
  }

  status(): QueueStatus {
    const n = (s: QueueItemState) => this.items.filter((i) => i.state === s).length;
    const pending = n("queued") + n("running");
    return {
      state: this.state,
      reason: this.reason,
      startedAt: this.startedAt,
      minScore: this.minScore,
      total: this.items.length,
      done: this.items.length - pending,
      submitted: n("submitted"),
      awaitingReview: n("awaiting_review"),
      failed: n("failed"),
      items: this.items.map((i) => ({ ...i })),
    };
  }

  private fail(err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    this.d.logger.error("fila", `fila interrompida: ${msg}`);
    this.reason = msg;
    this.state = "stopped";
  }

  private async loop(): Promise<void> {
    try {
      await this.d.browser?.setCursor?.({ animate: false }).catch(() => {});
      const inflight = new Set<Promise<void>>();
      let startFailures = 0;
      while (!this.stopRequested && this.state === "running") {
        const next = this.items.find((i) => i.state === "queued");
        if (!next) break;
        if (this.d.runs.activeCount >= this.d.runs.limit) {
          await new Promise((r) => setTimeout(r, this.d.waitMs ?? 1000));
          continue;
        }
        const room = await this.d.hasRoom(eligibleAtsDomain(next.url) ?? "");
        if (!room.ok && /limite di[aá]rio/.test(room.reason)) {
          this.finishEarly(room.reason);
          break;
        }
        next.state = "running";
        let id: string;
        try {
          id = this.d.runs.start(taskFor({ id: next.jobId, ...next }), {
            group: `Radar · ${clip(next.company, 18)} · ${clip(next.title, 16)}`,
            company: next.company,
            jobId: next.jobId,
          });
        } catch (err) {
          next.state = "queued"; // outra tarefa ocupou a vaga neste instante
          if (++startFailures >= MAX_START_FAILURES) {
            const msg = err instanceof Error ? err.message : String(err);
            this.reason = `não consegui iniciar tarefas (${startFailures} falhas seguidas): ${msg}`;
            this.state = "failed";
            for (const i of this.items) if (i.state === "queued") i.state = "cancelled";
            this.d.logger.error("fila", this.reason);
            break;
          }
          await new Promise((r) => setTimeout(r, this.d.waitMs ?? 1000));
          continue;
        }
        startFailures = 0;
        next.runId = id;
        const p = this.track(next, id).finally(() => inflight.delete(p));
        inflight.add(p);
      }
      await Promise.all([...inflight]);
    } finally {
      await this.d.browser?.setCursor?.({ animate: true }).catch(() => {});
      if (this.state === "running") this.state = this.stopRequested ? "stopped" : "done";
      this.d.logger.info("fila", `fila encerrada (${this.state})`, { ...this.counts() });
    }
  }

  private counts() {
    const s = this.status();
    return {
      total: s.total,
      submitted: s.submitted,
      awaitingReview: s.awaitingReview,
      failed: s.failed,
    };
  }

  private finishEarly(reason: string) {
    this.reason = reason;
    for (const i of this.items) if (i.state === "queued") i.state = "cancelled";
    this.d.logger.warn("fila", `fila encerrada: ${reason}`);
  }

  private async track(item: QueueItem, runId: string): Promise<void> {
    const run = await this.d.runs.whenDone(runId);
    const job = await this.d.jobs.get(item.jobId);
    const detail = run?.summary ? clip(run.summary, 200) : undefined;
    if (detail) item.detail = detail;
    if (job?.status === "enviada" && job.statusBy === "auto") item.state = "submitted";
    else if (run?.status === "awaiting_human") item.state = "awaiting_review";
    else if (run?.status === "blocked") {
      item.state = "awaiting_review";
      // CAPTCHA ou bloqueio: nada de insistir, a fila toda espera pelo humano
      this.reason = `bloqueio em ${item.company}: ${detail ?? "ação humana necessária"}`;
      this.pause();
    } else if (run?.status === "cancelled") item.state = "cancelled";
    else item.state = "failed";
    this.d.logger.info("fila", `vaga ${item.state}: ${item.title}`, { jobId: item.jobId, runId });
  }

  private pause() {
    if (this.state !== "running") return;
    this.state = "paused";
    // um bloqueio vale para a fila toda: as outras tarefas em andamento também param
    for (const i of this.items) if (i.state === "running" && i.runId) this.d.runs.stop(i.runId);
    this.d.logger.warn("fila", `fila pausada: ${this.reason ?? ""}`);
  }
}
