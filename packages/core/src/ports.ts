import type {
  ApplicationStatus,
  Job,
  JobInput,
  LogEvent,
  SearchQuery,
  StatusBy,
} from "@radar/contracts";

/** Uma fonte de vagas (API pública, página pública...). Deve respeitar o próprio ritmo. */
export interface JobSource {
  readonly id: string;
  readonly label: string;
  search(query: SearchQuery, signal?: AbortSignal): Promise<JobInput[]>;
}

export interface JobFilter {
  text?: string;
  status?: ApplicationStatus[];
  modes?: Job["mode"][];
  uf?: string;
  techs?: string[];
  source?: string;
  withSalary?: boolean;
  minSalary?: number;
  relocation?: boolean;
  beachCity?: boolean;
  sort?: "score" | "salary" | "date" | "company";
  limit?: number;
  offset?: number;
}

export interface JobRepository {
  upsertMany(jobs: Job[]): Promise<{ inserted: number; updated: number }>;
  list(filter: JobFilter): Promise<{ items: Job[]; total: number }>;
  get(id: string): Promise<Job | null>;
  /** `by` registra quem mudou o status (padrão: user). */
  updateStatus(
    id: string,
    status: ApplicationStatus,
    notes?: string,
    by?: StatusBy,
  ): Promise<Job | null>;
  all(): Promise<Job[]>;
}

export interface LogStore {
  append(e: Omit<LogEvent, "id">): Promise<LogEvent>;
  recent(limit: number, scope?: string): Promise<LogEvent[]>;
}

export interface Logger {
  debug(scope: string, message: string, data?: Record<string, unknown>): void;
  info(scope: string, message: string, data?: Record<string, unknown>): void;
  warn(scope: string, message: string, data?: Record<string, unknown>): void;
  error(scope: string, message: string, data?: Record<string, unknown>): void;
}

export interface Clock {
  now(): Date;
  sleep(ms: number, signal?: AbortSignal): Promise<void>;
}

/** Erro que significa "o site pediu para parar" (429, CAPTCHA, verificação). Nunca repetir automaticamente. */
export class BlockedError extends Error {
  constructor(
    readonly source: string,
    readonly reason: string,
  ) {
    super(`${source} bloqueou: ${reason}`);
    this.name = "BlockedError";
  }
}

/** Elemento interativo de uma página, identificado por ref curto (ex.: "e12"). */
export interface PageElement {
  ref: string;
  role: string;
  name: string;
  value?: string;
  options?: string[];
  required?: boolean;
  /** Campo travado pela página (ex.: resposta já salva). Mostrado para o agente não tentar preencher de novo. */
  disabled?: boolean;
}

export interface PageSnapshot {
  tabId: number;
  url: string;
  title: string;
  /** Texto principal da página, já podado e truncado. */
  text: string;
  elements: PageElement[];
  truncated: boolean;
}

/**
 * Controle do navegador real do usuário (extensão MV3 ou CDP).
 * Enviar candidatura é ação humana; a única exceção é `submitFinal`, opt-in por site.
 */
export interface BrowserDriver {
  isConnected(): boolean;
  listTabs(): Promise<Array<{ tabId: number; url: string; title: string }>>;
  /** Abre aba; com `group`, agrupa no grupo de abas da tarefa (cria se não existir). */
  openTab(url: string, opts?: { group?: string }): Promise<number>;
  navigate(tabId: number, url: string): Promise<void>;
  snapshot(tabId: number, opts?: { maxChars?: number }): Promise<PageSnapshot>;
  click(tabId: number, ref: string): Promise<void>;
  fill(tabId: number, ref: string, value: string): Promise<void>;
  select(tabId: number, ref: string, option: string): Promise<void>;
  upload(tabId: number, ref: string, filePath: string): Promise<void>;
  /** Feedback visual: destaca o elemento em que o agente vai agir (opcional no driver). */
  highlight?(tabId: number, ref: string, label: string): Promise<void>;
  /** Destaca o botão de envio e pede ao humano para revisar e enviar. */
  requestHumanReview(tabId: number, message: string): Promise<void>;
  /**
   * Clica no botão de envio final. Só existe para o envio automático opt-in: o driver confere
   * de novo (lista fixa + servidor) que `domain` está liberado antes de clicar.
   */
  submitFinal?(tabId: number, ref: string, domain: string, jobId?: string): Promise<void>;
  /**
   * Ajusta o cursor animado (opcional no driver). A fila de candidaturas desliga a animação
   * (`animate: false`) para ganhar velocidade e a religa no fim.
   */
  setCursor?(opts: { animate: boolean }): Promise<void>;
}
