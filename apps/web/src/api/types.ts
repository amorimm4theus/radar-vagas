// Tipos das respostas da API que só o web usa (os do domínio vêm de @radar/contracts).
import type { ApplicationStatus, Job, SearchQuery } from "@radar/contracts";

export interface Facets {
  sources: string[];
  ufs: string[];
  techs: string[];
  counts: Partial<Record<ApplicationStatus, number>>;
}

export interface SourceInfo {
  id: string;
  label: string;
  enabled: boolean;
}

export interface Run {
  id: string | number;
  startedAt: string;
  finishedAt: string | null;
  query: { keywords?: string[]; cities?: string[]; remoteOnly?: boolean; limit?: number } & Record<
    string,
    unknown
  >;
  result: RunResult | null;
}

export interface JobsPage {
  items: Job[];
  total: number;
}

export type CollectRequest = SearchQuery & { sources?: string[] };

export interface SourceResult {
  found: number;
  error?: string;
  blocked?: boolean;
}

export interface RunResult {
  perSource: Record<string, SourceResult>;
  inserted: number;
  updated: number;
}

export type AgentRunStatus =
  | "running"
  | "awaiting_answer"
  | "finished"
  | "awaiting_human"
  | "blocked"
  | "loop"
  | "max_steps"
  | "no_tool_calls"
  | "cancelled"
  | "error";

export interface AgentUsage {
  promptTokens: number;
  completionTokens: number;
  calls: number;
}

export interface AgentStatus {
  configured: boolean;
  model: string | null;
  baseURL: string | null;
  browserConnected: boolean;
  running: { task: string; startedAt: string } | null;
  question: { id: number; text: string; askedAt: string } | null;
  last: {
    task: string;
    status: AgentRunStatus;
    summary: string;
    steps: number;
    usage: AgentUsage | null;
    finishedAt: string;
  } | null;
}

export interface AgentAnswer {
  id: number;
  answer: string;
  remember?: boolean;
}

export interface AgentEvent {
  at: string;
  step: number;
  kind: string;
  text: string;
  tokens?: number;
}

export interface AgentRun {
  id: string;
  task: string;
  status: AgentRunStatus;
  startedAt: string;
  finishedAt: string | null;
  steps: number;
  usage: AgentUsage | null;
  question: { id: number; text: string; askedAt: string } | null;
  summary: string;
  tabs: number[];
  /** Último passo recebido pelo stream (só no cliente). */
  lastText?: string;
}

export interface AgentRunDetail extends AgentRun {
  events: AgentEvent[];
}

export interface AgentStepEvent {
  runId: string;
  step: number;
  kind: string;
  text: string;
  tokens?: number;
  at: string;
}

export interface SiteNote {
  id: number;
  domain: string;
  note: string;
  createdAt: string;
}

export interface RememberedAnswer {
  id: number;
  question: string;
  answer: string;
  updatedAt: string;
}
