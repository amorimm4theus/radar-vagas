/** Tipos das tabelas e do banco (Kysely). */
import type { Generated, Kysely } from "kysely";

/** Dialetos suportados. */
export type Dialect = "sqlite" | "postgres" | "mysql";

export interface JobsTable {
  id: string;
  source: string;
  status: string;
  /** Quem definiu o status: user, agent ou auto. */
  status_by: string;
  mode: string;
  uf: string | null;
  salary_max: number | null;
  score: number;
  relocation: number;
  beach_city: number;
  company: string;
  title: string;
  description: string;
  published_at: string | null;
  collected_at: string;
  /** Vaga completa em JSON (texto); nenhum filtro lê daqui. */
  data: string;
}

export interface JobTechsTable {
  job_id: string;
  /** Sempre em minúsculas. */
  tech: string;
}

export interface LogsTable {
  id: Generated<number>;
  at: string;
  level: string;
  scope: string;
  message: string;
  data: string | null;
}

export interface RunsTable {
  id: string;
  started_at: string;
  finished_at: string | null;
  query: string;
  result: string | null;
}

export interface ProfileTable {
  id: number;
  data: string;
}

export interface AgentRunsTable {
  id: string;
  task: string;
  status: string;
  started_at: string;
  finished_at: string | null;
  steps: number;
  usage: string | null;
  summary: string;
  tabs: string;
}

export interface SiteNotesTable {
  id: Generated<number>;
  domain: string;
  note: string;
  created_at: string;
}

export interface AnswersTable {
  id: Generated<number>;
  question_norm: string;
  question: string;
  answer: string;
  updated_at: string;
}

export interface Database {
  jobs: JobsTable;
  job_techs: JobTechsTable;
  logs: LogsTable;
  runs: RunsTable;
  profile: ProfileTable;
  agent_runs: AgentRunsTable;
  site_notes: SiteNotesTable;
  answers: AnswersTable;
}

export type Db = Kysely<Database>;

/** Tabelas de dados (sem as do migrador), na ordem de importação. */
export const DATA_TABLES = [
  "jobs",
  "job_techs",
  "logs",
  "runs",
  "profile",
  "agent_runs",
  "site_notes",
  "answers",
] as const;
