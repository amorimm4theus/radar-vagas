// Funções puras que aplicam eventos do stream na lista de tarefas.
import type { AgentEvent, AgentRun, AgentRunDetail, AgentStepEvent } from "../../api/types";

const ACTIVE = new Set(["running", "awaiting_answer"]);
export const isActiveRun = (r: Pick<AgentRun, "status">) => ACTIVE.has(r.status);

export const runTokens = (r: Pick<AgentRun, "usage">) =>
  r.usage ? r.usage.promptTokens + r.usage.completionTokens : 0;

/** Aplica um evento de passo do SSE na lista de tarefas (função pura). */
export function applyStepToList(
  runs: AgentRun[] | undefined,
  ev: AgentStepEvent,
): AgentRun[] | undefined {
  if (!runs) return runs;
  if (!runs.some((r) => r.id === ev.runId)) return runs;
  return runs.map((r) => {
    if (r.id !== ev.runId) return r;
    const usage = r.usage ?? { promptTokens: 0, completionTokens: 0, calls: 0 };
    return {
      ...r,
      steps: Math.max(r.steps, ev.step),
      lastText: ev.text,
      usage: ev.tokens
        ? { ...usage, completionTokens: usage.completionTokens + ev.tokens }
        : r.usage,
    };
  });
}

/** Acrescenta o evento na linha do tempo do detalhe (sem duplicar). */
export function applyStepToDetail(
  detail: AgentRunDetail | undefined,
  ev: AgentStepEvent,
): AgentRunDetail | undefined {
  if (!detail || detail.id !== ev.runId) return detail;
  if (detail.events.some((e) => e.at === ev.at && e.step === ev.step && e.text === ev.text))
    return detail;
  const event: AgentEvent = {
    at: ev.at,
    step: ev.step,
    kind: ev.kind,
    text: ev.text,
    ...(ev.tokens ? { tokens: ev.tokens } : {}),
  };
  return { ...detail, steps: Math.max(detail.steps, ev.step), events: [...detail.events, event] };
}

export function parseStepEvent(raw: string): AgentStepEvent | null {
  try {
    const v = JSON.parse(raw) as Partial<AgentStepEvent>;
    if (typeof v.runId !== "string" || typeof v.step !== "number") return null;
    return { kind: "", text: "", at: new Date().toISOString(), ...v } as AgentStepEvent;
  } catch {
    return null;
  }
}

export interface DomainGroup<T extends { domain: string }> {
  domain: string;
  notes: T[];
}

export function groupByDomain<T extends { domain: string }>(notes: T[]): DomainGroup<T>[] {
  const map = new Map<string, T[]>();
  for (const n of notes) map.set(n.domain, [...(map.get(n.domain) ?? []), n]);
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([domain, list]) => ({ domain, notes: list }));
}

const REFRESH_KINDS = new Set(["question", "answer", "done", "end", "finished", "error", "status"]);

/** Eventos que mudam status/pergunta: a lista deve ser recarregada na hora. */
export const shouldRefreshRuns = (kind: string) => REFRESH_KINDS.has(kind);
