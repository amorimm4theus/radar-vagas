// Cliente HTTP da API local do Radar: uma função tipada por rota.
import type { ApplicationStatus, AutoSubmitMode, Job, LogEvent, Profile } from "@radar/contracts";
import type { JobFilter } from "@radar/core";
import { DEFAULT_PAGE_SIZE, serializeJobFilter } from "./jobFilter";
import type {
  AgentAnswer,
  AgentRun,
  AgentRunDetail,
  AgentStatus,
  CollectRequest,
  Facets,
  JobsPage,
  RememberedAnswer,
  Run,
  SiteNote,
  SourceInfo,
} from "./types";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

type QueryValue = string | number | boolean | null | undefined;

/** Monta "?a=b&c=d" ignorando undefined, null e string vazia. */
export function buildQuery(params: Record<string, QueryValue>): string {
  const p = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    p.set(key, String(value));
  }
  const s = p.toString();
  return s ? `?${s}` : "";
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      headers: { "content-type": "application/json", "x-radar-client": "1", ...init?.headers },
    });
  } catch {
    throw new ApiError("Servidor indisponível. Ele está rodando em 127.0.0.1:4319?", 0);
  }
  if (!res.ok) {
    let message =
      res.status >= 502 && res.status <= 504
        ? "Servidor indisponível. Ele está rodando em 127.0.0.1:4319?"
        : `Erro ${res.status}`;
    try {
      const body: unknown = await res.json();
      if (body && typeof body === "object" && "error" in body && typeof body.error === "string") {
        message = body.error;
      } else if (
        body &&
        typeof body === "object" &&
        "message" in body &&
        typeof body.message === "string"
      ) {
        message = body.message;
      }
    } catch {
      /* corpo não é JSON */
    }
    throw new ApiError(message, res.status);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

const body = (data: unknown): RequestInit => ({ body: JSON.stringify(data) });

export function listJobs(filter: JobFilter, limit = DEFAULT_PAGE_SIZE): Promise<JobsPage> {
  const p = serializeJobFilter(filter);
  p.set("limit", String(limit));
  return request<JobsPage>(`/api/jobs?${p.toString()}`);
}

export const updateJob = (id: string, data: { status: ApplicationStatus; notes?: string }) =>
  request<Job>(`/api/jobs/${encodeURIComponent(id)}`, { method: "PATCH", ...body(data) });

export const getFacets = () => request<Facets>("/api/facets");
export const getProfile = () => request<Profile>("/api/profile");
export const saveProfile = (profile: Profile) =>
  request<Profile>("/api/profile", { method: "PUT", ...body(profile) });
export interface AutoSubmitStatus {
  mode: AutoSubmitMode;
  minScore: number;
  dailyLimit: number;
  usedToday: number;
  requireReviewedCount: number;
  domains: Array<{ domain: string; enabled: boolean; reviewed: number; canEnable: boolean }>;
}
export const getAutoSubmit = () => request<AutoSubmitStatus>("/api/auto-submit");
export const getSources = () => request<SourceInfo[]>("/api/sources");
export const startCollect = (query: CollectRequest) =>
  request<{ runId: string | number }>("/api/collect", { method: "POST", ...body(query) });
export const getRuns = () => request<Run[]>("/api/runs");

export function getLogs(opts: { limit?: number; scope?: string } = {}): Promise<LogEvent[]> {
  return request<LogEvent[]>(`/api/logs${buildQuery({ limit: opts.limit, scope: opts.scope })}`);
}

export const getAgentStatus = () => request<AgentStatus>("/api/agent/status");
export const startAgentRun = (task: string) =>
  request<{ id: string }>("/api/agent/runs", { method: "POST", ...body({ task }) });
export const getAgentRuns = () => request<AgentRun[]>("/api/agent/runs");
export const getAgentRun = (id: string) =>
  request<AgentRunDetail>(`/api/agent/runs/${encodeURIComponent(id)}`);
export const answerAgentRun = (id: string, data: AgentAnswer) =>
  request<unknown>(`/api/agent/runs/${encodeURIComponent(id)}/answer`, {
    method: "POST",
    ...body({ questionId: data.id, answer: data.answer, remember: data.remember }),
  });
export const stopAgentRun = (id: string) =>
  request<unknown>(`/api/agent/runs/${encodeURIComponent(id)}/stop`, { method: "POST" });
export const getSiteNotes = (domain?: string) =>
  request<SiteNote[]>(`/api/site-notes${buildQuery({ domain })}`);
export const deleteSiteNote = (id: number) =>
  request<unknown>(`/api/site-notes/${id}`, { method: "DELETE" });
export const getAnswers = () => request<RememberedAnswer[]>("/api/answers");
export const saveAnswer = (question: string, answer: string) =>
  request<unknown>("/api/answers", { method: "PUT", ...body({ question, answer }) });
export const deleteAnswer = (id: number) =>
  request<unknown>(`/api/answers/${id}`, { method: "DELETE" });
export const getExtensionStatus = () => request<{ connected: boolean }>("/api/extension/status");
export const getExtensionToken = () => request<{ token: string | null }>("/api/extension/token");

export interface RestoreCounts {
  dryRun: boolean;
  jobs: { added: number; updated: number; unchanged: number };
  siteNotes: { added: number; skipped: number };
  agentRuns: { added: number; skipped: number };
  profile: { replaced: boolean };
}
export const restoreBackup = (
  backup: unknown,
  opts: { dryRun?: boolean; profile?: boolean } = {},
) =>
  request<RestoreCounts>(
    `/api/restore${buildQuery({ dryRun: opts.dryRun ? 1 : undefined, profile: opts.profile ? 1 : undefined })}`,
    { method: "POST", ...body(backup) },
  );

export const BACKUP_URL = "/api/backup";
export const AGENT_STREAM_URL = "/api/agent/stream";
export const LOG_STREAM_URL = "/api/logs/stream";
export const REPORT_URL = "/api/report.html";

export type QueueItemState =
  "queued" | "running" | "submitted" | "awaiting_review" | "failed" | "cancelled";

export interface QueueStatus {
  state: "idle" | "running" | "paused" | "stopped" | "done" | "failed";
  reason: string | null;
  startedAt: string | null;
  minScore: number | null;
  total: number;
  done: number;
  submitted: number;
  awaitingReview: number;
  failed: number;
  items: Array<{
    jobId: string;
    title: string;
    company: string;
    score: number;
    url: string;
    state: QueueItemState;
    runId?: string;
    detail?: string;
  }>;
}

export const getApplyQueue = () => request<QueueStatus>("/api/apply-queue");
export const startApplyQueue = (data: { minScore?: number; max?: number; resume?: boolean }) =>
  request<QueueStatus>("/api/apply-queue", { method: "POST", ...body(data) });
export const stopApplyQueue = () =>
  request<QueueStatus>("/api/apply-queue/stop", { method: "POST", ...body({}) });
