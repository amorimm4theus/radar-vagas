export interface RunUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface RunQuestion {
  id: string;
  text: string;
}

export interface Run {
  id: string;
  task: string;
  status: string;
  startedAt: string | number | null;
  finishedAt: string | number | null;
  steps: number;
  usage: RunUsage;
  question: RunQuestion | null;
  summary: string;
  tabs: number[];
}

export interface StepEvent {
  runId: string;
  step: number;
  kind: string;
  text: string;
  tokens?: number;
}

/** Resumo da fila de candidaturas em lote (GET /api/apply-queue). */
export interface QueueSummary {
  state: string;
  reason: string | null;
  total: number;
  done: number;
  submitted: number;
  awaitingReview: number;
  failed: number;
}

export function normalizeQueue(raw: unknown): QueueSummary {
  const q = obj(raw);
  return {
    state: strOr(q.state, "idle"),
    reason: typeof q.reason === "string" ? q.reason : null,
    total: numOr(q.total),
    done: numOr(q.done),
    submitted: numOr(q.submitted),
    awaitingReview: numOr(q.awaitingReview),
    failed: numOr(q.failed),
  };
}

/** Linha compacta do painel; null quando não há fila para mostrar. */
export function queueLine(q: QueueSummary | null): string | null {
  if (!q || q.total === 0 || q.state === "idle") return null;
  const head = q.state === "paused" ? "Fila pausada" : "Fila";
  const tail = q.state === "paused" ? ` · ${q.reason ?? "bloqueio: ação humana necessária"}` : "";
  return `${head}: ${q.done}/${q.total} · ${q.submitted} enviadas · ${q.awaitingReview} p/ revisar · ${q.failed} falhas${tail}`;
}

export class TasksApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "TasksApiError";
  }
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" ? (v as Record<string, unknown>) : {};
const numOr = (v: unknown, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
const strOr = (v: unknown, d = "") => (typeof v === "string" ? v : d);

/** Tolerante a campos ausentes: o servidor evolui em paralelo. */
export function normalizeRun(raw: unknown): Run {
  const r = obj(raw);
  const u = obj(r.usage);
  const inTok = numOr(u.inputTokens ?? u.input);
  const outTok = numOr(u.outputTokens ?? u.output);
  const q = r.question;
  let question: RunQuestion | null = null;
  if (typeof q === "string" && q) question = { id: "", text: q };
  else if (q && typeof q === "object") {
    const qo = obj(q);
    question = { id: strOr(qo.id ?? qo.questionId), text: strOr(qo.text ?? qo.question) };
  }
  const tabs = Array.isArray(r.tabs)
    ? r.tabs.map((t) => (typeof t === "number" ? t : numOr(obj(t).tabId, -1))).filter((n) => n >= 0)
    : [];
  return {
    id: strOr(r.id),
    task: strOr(r.task),
    status: strOr(r.status),
    startedAt: (r.startedAt as string | number | null) ?? null,
    finishedAt: (r.finishedAt as string | number | null) ?? null,
    steps: numOr(r.steps),
    usage: {
      inputTokens: inTok,
      outputTokens: outTok,
      totalTokens: numOr(u.totalTokens ?? u.total, inTok + outTok),
    },
    question,
    summary: strOr(r.summary),
    tabs,
  };
}

export function createTasksApi(base: string, fetchImpl: FetchLike = (i, init) => fetch(i, init)) {
  const root = base.replace(/\/+$/, "");
  const call = async (path: string, init?: RequestInit): Promise<unknown> => {
    let res: Response;
    try {
      res = await fetchImpl(`${root}${path}`, {
        ...init,
        headers: { "x-radar-client": "1", ...(init?.headers as Record<string, string>) },
      });
    } catch {
      throw new TasksApiError(0, "Servidor do Radar fora do ar");
    }
    if (!res.ok) {
      const body = obj(await res.json().catch(() => ({})));
      const fallback =
        res.status === 429
          ? "Já há 3 tarefas rodando. Aguarde uma terminar."
          : `Erro ${res.status} no servidor`;
      throw new TasksApiError(res.status, strOr(body.error ?? body.message, fallback));
    }
    return res.json().catch(() => ({}));
  };
  const post = (path: string, body?: unknown) =>
    call(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body ?? {}),
    });
  const enc = encodeURIComponent;

  return {
    streamUrl: `${root}/api/agent/stream`,
    async listRuns(): Promise<Run[]> {
      const data = await call("/api/agent/runs");
      const list = Array.isArray(data) ? data : obj(data).runs;
      return Array.isArray(list) ? list.map(normalizeRun) : [];
    },
    async getQueue(): Promise<QueueSummary> {
      return normalizeQueue(await call("/api/apply-queue"));
    },
    async startRun(task: string): Promise<string> {
      const data = obj(await post("/api/agent/runs", { task }));
      return strOr(data.id);
    },
    async getRun(id: string): Promise<{ run: Run; events: StepEvent[] }> {
      const data = obj(await call(`/api/agent/runs/${enc(id)}`));
      const events = Array.isArray(data.events) ? (data.events as StepEvent[]) : [];
      return { run: normalizeRun(data.run ?? data), events };
    },
    async answer(id: string, a: { questionId: string; answer: string; remember?: boolean }) {
      await post(`/api/agent/runs/${enc(id)}/answer`, a);
    },
    async stop(id: string) {
      await post(`/api/agent/runs/${enc(id)}/stop`);
    },
  };
}

export type TasksApi = ReturnType<typeof createTasksApi>;

/** Acumula eventos `step` por run (substitui o mesmo número de passo; limita o histórico). */
export function appendStep(
  timeline: Record<string, StepEvent[]>,
  ev: StepEvent,
  max = 50,
): Record<string, StepEvent[]> {
  const cur = (timeline[ev.runId] ?? []).filter((e) => !(e.step === ev.step && e.kind === ev.kind));
  return { ...timeline, [ev.runId]: [...cur, ev].sort((a, b) => a.step - b.step).slice(-max) };
}
