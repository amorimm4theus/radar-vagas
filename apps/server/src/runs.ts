// RunManager: várias tarefas do agente em paralelo, com eventos, perguntas e histórico.
import type { AgentEvent, RunResult } from "@radar/agent";
import type { BrowserDriver, Clock, Logger } from "@radar/core";
import { type PendingQuestion, PortalHuman } from "./portal-human.js";

export type AgentRunStatus =
  | "running"
  | "awaiting_answer"
  | "finished"
  | "cancelled"
  | "error"
  | "blocked"
  | "loop"
  | "max_steps"
  | "awaiting_human";

export interface RunEvent extends AgentEvent {
  at: string;
}

/** Contexto entregue à função que executa uma tarefa. */
export interface RunContext {
  runId: string;
  group: string;
  task: string;
  signal: AbortSignal;
  human: PortalHuman;
  /** Navegador da tarefa: registra abas abertas e as agrupa. */
  browser: BrowserDriver;
  onEvent: (e: AgentEvent) => void;
  /** Contexto extra da tarefa (fila de candidaturas). */
  meta: RunMeta;
}

/** Opções de uma tarefa: grupo de abas próprio e a empresa da vaga (para comparar respostas). */
export interface RunMeta {
  group?: string;
  company?: string;
  /** Id da vaga da tarefa: o envio automático confere a nota por ele, não pela URL da aba. */
  jobId?: string;
}

export type RunFn = (ctx: RunContext) => Promise<RunResult>;

export interface RunSummary {
  id: string;
  task: string;
  status: AgentRunStatus;
  startedAt: string;
  finishedAt: string | null;
  steps: number;
  usage: unknown;
  question: PendingQuestion | null;
  summary: string;
  tabs: number[];
}

export interface PersistedRun {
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

export interface RunHistory {
  save(r: PersistedRun): Promise<void>;
  list(limit: number): Promise<PersistedRun[]>;
  get(id: string): Promise<PersistedRun | null>;
}

export class RunLimitError extends Error {
  constructor(readonly max: number) {
    super(`Já existem ${max} tarefas rodando. Aguarde uma terminar ou pare alguma.`);
  }
}

export const EVENT_BUFFER = 200;
export const KEEP_FINISHED = 30;

interface Run {
  id: string;
  task: string;
  group: string;
  status: AgentRunStatus;
  startedAt: string;
  finishedAt: string | null;
  steps: number;
  usage: unknown;
  summary: string;
  tabs: number[];
  events: RunEvent[];
  ctrl: AbortController;
  human: PortalHuman;
  stopped: boolean;
  settled: boolean;
  meta: RunMeta;
}

export interface RunManagerOptions {
  run: RunFn;
  clock: Clock;
  newId: () => string;
  logger: Logger;
  maxRuns?: number;
  history?: RunHistory;
  /** Tempo limite de pergunta sem resposta (ms). */
  questionTimeoutMs?: number;
  /** Navegador compartilhado; cada tarefa recebe um proxy próprio. */
  browser: BrowserDriver;
  /** Após parar, tempo máximo esperando a função da tarefa devolver (ms). */
  stopGraceMs?: number;
}

type Listener = (runId: string, e: RunEvent) => void;

/** Orquestra várias tarefas do agente em paralelo, cada uma com sinal, humano e eventos próprios. */
export class RunManager {
  private readonly runs = new Map<string, Run>();
  private readonly pendingSaves = new Set<Promise<void>>();
  private readonly listeners = new Set<Listener>();
  private readonly max: number;
  private readonly waiters = new Map<string, Array<(s: RunSummary) => void>>();

  constructor(private readonly o: RunManagerOptions) {
    this.max = o.maxRuns ?? 3;
  }

  private active(r: Run): boolean {
    return r.status === "running" || r.status === "awaiting_answer";
  }

  private statusOf(r: Run): AgentRunStatus {
    return r.status === "running" && r.human.pending ? "awaiting_answer" : r.status;
  }

  /** Máximo de tarefas simultâneas. */
  get limit(): number {
    return this.max;
  }

  get activeCount(): number {
    return [...this.runs.values()].filter((r) => this.active(r)).length;
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Resolve quando a tarefa termina (ou já terminou). null se ela não existe mais. */
  whenDone(id: string): Promise<RunSummary | null> {
    const r = this.runs.get(id);
    if (!r) return Promise.resolve(null);
    if (!this.active(r)) return Promise.resolve(this.summaryOf(r));
    return new Promise((resolve) => {
      const list = this.waiters.get(id) ?? [];
      list.push(resolve);
      this.waiters.set(id, list);
    });
  }

  start(task: string, meta: RunMeta = {}): string {
    if (this.activeCount >= this.max) throw new RunLimitError(this.max);
    const id = this.o.newId();
    const log = (level: "info" | "warn" | "error", msg: string, data?: Record<string, unknown>) => {
      try {
        this.o.logger[level]("agent", msg, { runId: id, ...data });
      } catch {}
    };
    const scoped: Logger = {
      debug: (s, m, d) => this.o.logger.debug(s, m, { runId: id, ...d }),
      info: (s, m, d) => this.o.logger.info(s, m, { runId: id, ...d }),
      warn: (s, m, d) => this.o.logger.warn(s, m, { runId: id, ...d }),
      error: (s, m, d) => this.o.logger.error(s, m, { runId: id, ...d }),
    };
    const run: Run = {
      id,
      task,
      group: meta.group ?? `Radar · ${task.slice(0, 24)}`,
      status: "running",
      startedAt: this.o.clock.now().toISOString(),
      finishedAt: null,
      steps: 0,
      usage: null,
      summary: "",
      tabs: [],
      events: [],
      ctrl: new AbortController(),
      human: new PortalHuman(scoped, this.o.questionTimeoutMs),
      stopped: false,
      settled: false,
      meta,
    };
    this.runs.set(id, run);
    log("info", `iniciando: ${task}`);
    void this.execute(run, log);
    return id;
  }

  private async execute(
    run: Run,
    log: (l: "info" | "warn" | "error", m: string, d?: Record<string, unknown>) => void,
  ): Promise<void> {
    try {
      const result = await this.o.run({
        runId: run.id,
        group: run.group,
        task: run.task,
        signal: run.ctrl.signal,
        human: run.human,
        browser: this.browserFor(run),
        onEvent: (e) => this.record(run, e),
        meta: run.meta,
      });
      if (run.settled) return;
      run.steps = result.steps;
      run.usage = result.usage;
      let status = this.mapStatus(result.status);
      if (run.stopped && status === "finished") status = "cancelled";
      log("info", `fim (${status}): ${result.summary}`, { steps: result.steps });
      this.settle(run, status, result.summary, log);
    } catch (err) {
      if (run.settled) return;
      const msg = err instanceof Error ? err.message : String(err);
      log(run.stopped ? "warn" : "error", msg);
      this.settle(run, run.stopped ? "cancelled" : "error", msg, log);
    }
  }

  private settle(
    run: Run,
    status: AgentRunStatus,
    summary: string,
    log: (l: "info" | "warn" | "error", m: string, d?: Record<string, unknown>) => void,
  ): void {
    run.settled = true;
    run.summary = summary;
    run.human.cancel();
    run.status = status;
    run.finishedAt = this.o.clock.now().toISOString();
    // Gravação em segundo plano: a tarefa já terminou; falha só vira log.
    const pending: Promise<void> = Promise.resolve(this.o.history?.save(this.persisted(run)))
      .catch((err) =>
        log("error", `falha ao gravar histórico: ${err instanceof Error ? err.message : err}`),
      )
      .finally(() => this.pendingSaves.delete(pending));
    this.pendingSaves.add(pending);
    const waiting = this.waiters.get(run.id);
    this.waiters.delete(run.id);
    for (const w of waiting ?? []) w(this.summaryOf(run));
    this.prune();
  }

  /** Proxy do navegador: grava abas abertas e força o grupo da tarefa. */
  private browserFor(run: Run): BrowserDriver {
    const b = this.o.browser;
    const proxy: BrowserDriver = {
      isConnected: () => b.isConnected(),
      listTabs: () => b.listTabs(),
      openTab: async (url, opts) => {
        const id = await b.openTab(url, { ...opts, group: run.group });
        if (!run.tabs.includes(id)) run.tabs.push(id);
        return id;
      },
      navigate: (t, u) => b.navigate(t, u),
      snapshot: (t, o) => b.snapshot(t, o),
      click: (t, r) => b.click(t, r),
      fill: (t, r, v) => b.fill(t, r, v),
      select: (t, r, o) => b.select(t, r, o),
      upload: (t, r, f) => b.upload(t, r, f),
      requestHumanReview: (t, m) => b.requestHumanReview(t, m),
    };
    if (b.submitFinal)
      proxy.submitFinal = (t, r, d, j) => b.submitFinal?.(t, r, d, j) as Promise<void>;
    if (b.highlight) proxy.highlight = (t, r, l) => b.highlight?.(t, r, l) as Promise<void>;
    return proxy;
  }

  private mapStatus(s: string): AgentRunStatus {
    const known: AgentRunStatus[] = [
      "finished",
      "cancelled",
      "blocked",
      "loop",
      "max_steps",
      "awaiting_human",
    ];
    // Modelo parou sem resposta: não é erro do sistema, é tarefa concluída sem texto.
    if (s === "no_tool_calls") return "finished";
    return (known as string[]).includes(s) ? (s as AgentRunStatus) : "error";
  }

  private record(run: Run, e: AgentEvent): void {
    const ev: RunEvent = { ...e, at: this.o.clock.now().toISOString() };
    run.events.push(ev);
    if (run.events.length > EVENT_BUFFER) run.events.shift();
    run.steps = Math.max(run.steps, e.step);
    for (const fn of [...this.listeners]) {
      try {
        fn(run.id, ev);
      } catch {
        this.listeners.delete(fn);
      }
    }
  }

  private prune(): void {
    const finished = [...this.runs.values()]
      .filter((r) => !this.active(r))
      .sort((a, b) => (a.finishedAt ?? "").localeCompare(b.finishedAt ?? ""));
    while (finished.length > KEEP_FINISHED) this.runs.delete((finished.shift() as Run).id);
  }

  private persisted(r: Run): PersistedRun & { status: AgentRunStatus } {
    return {
      id: r.id,
      task: r.task,
      status: this.statusOf(r),
      startedAt: r.startedAt,
      finishedAt: r.finishedAt,
      steps: r.steps,
      usage: r.usage,
      summary: r.summary,
      tabs: r.tabs,
    };
  }

  private summaryOf(r: Run): RunSummary {
    return { ...this.persisted(r), question: r.human.pending };
  }

  /** Espera as gravações de histórico em andamento (usado no encerramento do servidor). */
  async flush(): Promise<void> {
    while (this.pendingSaves.size) await Promise.all([...this.pendingSaves]);
  }

  /** Ativas primeiro; depois as mais recentes (memória + histórico persistido). */
  async list(): Promise<RunSummary[]> {
    const mem = [...this.runs.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    const out = [...mem.filter((r) => this.active(r)), ...mem.filter((r) => !this.active(r))].map(
      (r) => this.summaryOf(r),
    );
    const seen = new Set(out.map((r) => r.id));
    for (const p of (await this.o.history?.list(KEEP_FINISHED)) ?? [])
      if (!seen.has(p.id)) out.push({ ...p, status: p.status as AgentRunStatus, question: null });
    return out;
  }

  /** Detalhe com eventos; tarefas só do histórico voltam sem eventos. */
  async get(id: string): Promise<(RunSummary & { events: RunEvent[] }) | null> {
    const r = this.runs.get(id);
    if (r) return { ...this.summaryOf(r), events: [...r.events] };
    const p = await this.o.history?.get(id);
    return p ? { ...p, status: p.status as AgentRunStatus, question: null, events: [] } : null;
  }

  events(id: string): RunEvent[] | null {
    return this.runs.get(id)?.events.slice() ?? null;
  }

  /** Tarefa mais recente (para as rotas antigas). */
  latest(): RunSummary | null {
    const all = [...this.runs.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    const r = all.find((x) => this.active(x)) ?? all[0];
    return r ? this.summaryOf(r) : null;
  }

  /** Responde a pergunta pendente. "unknown" se a tarefa não existe; false se a pergunta não é essa. */
  answer(
    id: string,
    questionId: number,
    answer: string,
    remember?: boolean,
  ): "ok" | "unknown" | "stale" {
    const r = this.runs.get(id);
    if (!r) return "unknown";
    return r.human.answer(questionId, answer, remember) ? "ok" : "stale";
  }

  stop(id: string): "ok" | "unknown" | "not_running" {
    const r = this.runs.get(id);
    if (!r) return "unknown";
    if (!this.active(r)) return "not_running";
    r.stopped = true;
    r.ctrl.abort();
    r.human.cancel();
    this.o.logger.warn("agent", "parada solicitada pelo usuário", { runId: id });
    const timer = setTimeout(() => {
      if (r.settled) return;
      this.o.logger.warn("agent", "tarefa não respondeu à parada; liberando vaga", { runId: id });
      this.settle(r, "cancelled", "Parada forçada: a tarefa não encerrou a tempo.", (l, m, d) =>
        this.o.logger[l]("agent", m, { runId: id, ...d }),
      );
    }, this.o.stopGraceMs ?? 15_000);
    timer.unref?.();
    return "ok";
  }
}
