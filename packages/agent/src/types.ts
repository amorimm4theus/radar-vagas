import type { Candidate } from "@radar/contracts";
import type { BrowserDriver, JobRepository, Logger } from "@radar/core";
import type { z } from "zod";

/** Porta para falar com o humano (CAPTCHA, dúvida, aprovação). */
export interface Human {
  ask(question: string): Promise<string | { answer: string; remember?: boolean }>;
}

/** Cache chave→valor (ex.: extração por hash de conteúdo). */
export interface CachePort {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
}

/** Memória de respostas aprovadas: rótulo da pergunta → resposta. */
export interface AnswersMemory {
  /** `company`: nome da empresa da vaga, ignorado na comparação aproximada. */
  get(question: string, opts?: { company?: string }): Promise<string | undefined>;
  set(question: string, answer: string): Promise<void>;
}

export interface Tool {
  name: string;
  description: string;
  schema: z.ZodObject;
  /** Encerra o loop após a execução com este status. */
  terminal?: "finished" | "awaiting_human";
  /** Disponibilidade dinâmica: ausente = sempre. Falso = fora da lista enviada ao modelo. */
  available?(): Promise<boolean>;
  /** Texto curto em pt-BR para o painel de progresso ("Clicando em 'Continuar'"). */
  describe?(args: Record<string, unknown>): string;
  handler(args: Record<string, unknown>): Promise<string>;
}

/** Envio automático opt-in: o servidor decide se o domínio está ligado e dentro do limite diário. */
export interface AutoSubmitPort {
  /** O site está ligado e o limite diário (já confirmado) permite? Não reserva nada. */
  check(domain: string): Promise<{ ok: true } | { ok: false; reason: string }>;
  /**
   * Portão por vaga (modo volume: nota mínima, sem "parecida", status nova/interesse).
   * Ausente ou fora do modo volume, não restringe nada.
   */
  gateJob?(
    job: { score: number; status: string; notes?: string } | null,
  ): Promise<{ ok: true } | { ok: false; reason: string }>;
  /** Reserva atomicamente uma vaga do limite diário, antes do clique. */
  reserve(domain: string): Promise<{ ok: true } | { ok: false; reason: string }>;
  /** Devolve a reserva quando o clique falha. */
  release(domain: string): Promise<void>;
  /** Confirma o envio: a reserva vira contagem do dia. */
  record(domain: string): Promise<void>;
}

/** Espera pela URL estável depois de uma navegação (cadeias de redirecionamento, ex.: Gupy). */
export interface NavSettle {
  /** Quanto a URL precisa ficar parada. */
  stableMs: number;
  /** Teto total da espera. */
  capMs: number;
  /** Intervalo entre consultas de listTabs. */
  pollMs: number;
  /** Depois de um clique, espera um instante para ver se a URL mudou antes de decidir esperar. */
  probeMs: number;
}

export const DEFAULT_NAV_SETTLE: NavSettle = {
  stableMs: 1500,
  capMs: 8000,
  pollMs: 250,
  probeMs: 400,
};

/** Ritmo entre preenchimentos: só em formulários grandes, para respeitar o site. */
export interface Pacing {
  /** Formulários com mais campos que isso ganham pausa; menores não têm atraso algum. */
  largeFormFields: number;
  minMs: number;
  maxMs: number;
}

export const DEFAULT_PACING: Pacing = { largeFormFields: 15, minMs: 300, maxMs: 700 };

export interface ToolDeps {
  browser: BrowserDriver;
  jobs: JobRepository;
  human: Human;
  /** resumeId → caminho do arquivo. Única forma de enviar currículo. */
  resumes: Record<string, string>;
  answers?: AnswersMemory;
  /** Empresa da vaga em foco (fila de candidaturas): sai da comparação de perguntas. */
  company?: string;
  /** Id da vaga em foco (fila): identifica a vaga no envio automático quando a URL da aba não a traz. */
  jobId?: string;
  /** Ficha do candidato: consultada por lookup_answer. */
  candidate?: Candidate | (() => Promise<Candidate | undefined>);
  /** Presente só com opt-in: habilita submit_application. Sem isso o agente nunca envia. */
  autoSubmit?: AutoSubmitPort;
}

export type ToolMode = "native" | "json";

export interface LlmConfig {
  baseURL: string;
  apiKey: string;
  modelLarge: string;
  modelSmall?: string;
  toolMode?: ToolMode;
  maxSteps?: number;
  maxToolChars?: number;
  /** Faz uma chamada de planejamento antes do loop. Padrão: ligado. */
  planner?: boolean;
}

export interface Usage {
  promptTokens: number;
  completionTokens: number;
  calls: number;
}

export type RunStatus =
  "finished" | "awaiting_human" | "blocked" | "max_steps" | "no_tool_calls" | "cancelled" | "loop";

export interface RunResult {
  status: RunStatus;
  summary: string;
  steps: number;
  usage: Usage;
}

export type { BrowserDriver, JobRepository, Logger };

/** Evento de progresso de uma tarefa (painel lateral, portal, logs). */
export interface AgentEvent {
  step: number;
  kind: "plan" | "tool" | "result" | "question" | "info" | "warn" | "error" | "done";
  text: string;
  tokens?: { prompt: number; completion: number };
}

/** Notas curtas por domínio, aprendidas pelo agente e reaproveitadas nas próximas visitas. */
export interface SiteNotes {
  get(domain: string): Promise<string[]>;
  add(domain: string, note: string): Promise<void>;
}

/** Extras opcionais do agente v2 (multitarefa). */
export interface AgentRunOptions {
  /** Identificador da tarefa; também nomeia o grupo de abas. */
  runId?: string;
  /** Título curto do grupo de abas no Chrome. */
  group?: string;
  onEvent?: (e: AgentEvent) => void;
  notes?: SiteNotes;
  /** Modelo do planejador (1 chamada no início). Padrão: modelLarge. */
  plannerModel?: string;
  /** Espera da URL estável depois de navegar ou clicar. */
  nav?: Partial<NavSettle>;
  /** Ritmo entre preenchimentos em formulários grandes (maxMs 0 desliga). */
  pacing?: Partial<Pacing>;
  /** Injetáveis para testes. */
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}
