// Modo IA e extensão: configuração (env, token), montagem do RunManager/ApplyQueue e registro das rotas.
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import {
  type AgentDeps,
  type AgentRunOptions,
  type AnswersMemory,
  type AutoSubmitPort,
  createClient,
  type Human,
  type LlmConfig,
  runAgent,
  type SiteNotes,
} from "@radar/agent";
import type { BrowserBridge } from "@radar/browser-bridge";
import type { Candidate } from "@radar/contracts";
import type { Clock, JobRepository, Logger } from "@radar/core";
import type { FastifyInstance } from "fastify";
import { ApplyQueue } from "./apply-queue.js";
import { PortalHuman } from "./portal-human.js";
import { registerAgentRoutes, registerQueueRoutes } from "./routes/agent.js";
import { registerExtensionRoutes } from "./routes/extension.js";
import { type RunContext, type RunHistory, RunManager } from "./runs.js";

export { type PendingQuestion, PortalHuman } from "./portal-human.js";

/** Lê ou cria o token de pareamento da extensão (arquivo local, permissão 600). */
export function loadPairingToken(path: string): string {
  if (existsSync(path)) return readFileSync(path, "utf8").trim();
  const token = randomBytes(24).toString("base64url");
  writeFileSync(path, token, { mode: 0o600 });
  return token;
}

export function llmConfigFromEnv(env: NodeJS.ProcessEnv): LlmConfig | null {
  const baseURL = env.LLM_BASE_URL;
  const modelLarge = env.LLM_MODEL_LARGE || env.LLM_MODEL_SMALL;
  if (!baseURL || !modelLarge) return null;
  return {
    baseURL,
    apiKey: env.LLM_API_KEY ?? "",
    modelLarge,
    ...(env.LLM_MODEL_SMALL ? { modelSmall: env.LLM_MODEL_SMALL } : {}),
    toolMode: env.LLM_TOOL_MODE === "json" ? "json" : "native",
  };
}

export interface SiteNotesStore extends SiteNotes {
  list(
    domain?: string,
  ): Promise<Array<{ id: number; domain: string; note: string; createdAt: string }>>;
  delete(id: number): Promise<boolean>;
}

/** Memória persistente de respostas (banco SQL) exposta ao agente e à API. */
export interface AnswersStore extends AnswersMemory {
  list(): Promise<Array<{ id: number; question: string; answer: string; updatedAt: string }>>;
  delete(id: number): Promise<boolean>;
}

export interface IntegrationDeps {
  bridge: BrowserBridge;
  jobs: JobRepository;
  logger: Logger;
  llm: LlmConfig | null;
  resumes: Record<string, string>;
  profileText: () => Promise<string>;
  /** Token de pareamento exibido no portal (rota protegida pela checagem de Host). */
  pairingToken?: string;
  /** Humano do registry MCP (/api/tools). Cada tarefa do agente tem o seu próprio. */
  human?: Human;
  clock?: Clock;
  newId?: () => string;
  /** Máximo de tarefas simultâneas (RADAR_MAX_RUNS). */
  maxRuns?: number;
  history?: RunHistory;
  /** Notas por site aprendidas pelo agente. */
  siteNotes?: SiteNotesStore;
  /** Respostas lembradas (ask_user com "lembrar", lookup_answer). */
  answers?: AnswersStore;
  /** Ficha do candidato lida a cada tarefa (e a cada chamada de lookup_answer). */
  candidate?: () => Promise<Candidate | undefined>;
  /** Envio automático opt-in: só vai para o agente se algum site estiver ligado no início da tarefa. */
  autoSubmit?: AutoSubmitPort & {
    anyEnabled(): Promise<boolean>;
    /** Nota mínima do perfil, usada como padrão na fila de candidaturas. */
    minScore(): Promise<number>;
  };
  /** Pausas entre preenchimentos e espera da URL estável (padrões em @radar/agent). */
  pacing?: AgentRunOptions["pacing"];
  nav?: AgentRunOptions["nav"];
  /** Injetável para testes. */
  run?: typeof runAgent;
  /** Modelo do planejador (1 chamada por tarefa). Executor usa LLM_MODEL_LARGE. */
  plannerModel?: string;
}

/** Rotas da extensão e do modo IA. Várias tarefas do agente em paralelo. */
export function registerIntegrations(
  app: FastifyInstance,
  deps: IntegrationDeps,
): { flush(): Promise<void> } {
  const toolsHuman = deps.human ?? new PortalHuman(deps.logger);
  const clock: Clock = deps.clock ?? {
    now: () => new Date(),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  };
  const runAgentFn = deps.run ?? runAgent;
  const envMax = Number(process.env.RADAR_MAX_RUNS);
  const maxRuns = deps.maxRuns ?? (Number.isInteger(envMax) && envMax > 0 ? envMax : 3);
  const envNum = (k: string) => {
    const v = process.env[k];
    return v !== undefined && v !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined;
  };
  // ritmo configurável: RADAR_PACING_MIN_MS / RADAR_PACING_MAX_MS (0 desliga) / RADAR_PACING_FIELDS
  const pacing = {
    ...(envNum("RADAR_PACING_MIN_MS") !== undefined
      ? { minMs: envNum("RADAR_PACING_MIN_MS") as number }
      : {}),
    ...(envNum("RADAR_PACING_MAX_MS") !== undefined
      ? { maxMs: envNum("RADAR_PACING_MAX_MS") as number }
      : {}),
    ...(envNum("RADAR_PACING_FIELDS") !== undefined
      ? { largeFormFields: envNum("RADAR_PACING_FIELDS") as number }
      : {}),
    ...deps.pacing,
  };

  const manager = new RunManager({
    clock,
    logger: deps.logger,
    newId: deps.newId ?? randomUUID,
    browser: deps.bridge,
    maxRuns,
    ...(deps.history ? { history: deps.history } : {}),
    run: async (ctx: RunContext) => {
      const llm = deps.llm as LlmConfig;
      const base = {
        client: createClient(llm),
        config: llm,
        logger: deps.logger,
        browser: ctx.browser,
        jobs: deps.jobs,
        human: ctx.human,
        resumes: deps.resumes,
        profile: await deps.profileText(),
        signal: ctx.signal,
        pacing,
        ...(deps.nav ? { nav: deps.nav } : {}),
        ...(ctx.meta.company ? { company: ctx.meta.company } : {}),
        ...(ctx.meta.jobId ? { jobId: ctx.meta.jobId } : {}),
        ...(deps.answers ? { answers: deps.answers } : {}),
        ...(deps.candidate ? { candidate: await deps.candidate() } : {}),
        ...(deps.autoSubmit && (await deps.autoSubmit.anyEnabled())
          ? { autoSubmit: deps.autoSubmit }
          : {}),
      };
      const opts: AgentRunOptions = {
        runId: ctx.runId,
        group: ctx.group,
        onEvent: ctx.onEvent,
        ...(deps.siteNotes ? { notes: deps.siteNotes } : {}),
        ...(deps.plannerModel ? { plannerModel: deps.plannerModel } : {}),
      };
      return runAgentFn({ ...base, ...opts } as AgentDeps & AgentRunOptions, ctx.task);
    },
  });

  const queue = new ApplyQueue({
    runs: manager,
    jobs: deps.jobs,
    logger: deps.logger,
    clock,
    browser: deps.bridge,
    defaultMinScore: async () => (await deps.autoSubmit?.minScore()) ?? 60,
    hasRoom: async (domain) => (deps.autoSubmit ? deps.autoSubmit.check(domain) : { ok: true }),
  });

  registerExtensionRoutes(app, {
    bridge: deps.bridge,
    jobs: deps.jobs,
    logger: deps.logger,
    human: toolsHuman,
    resumes: deps.resumes,
    pairingToken: deps.pairingToken,
    siteNotes: deps.siteNotes,
    answers: deps.answers,
    candidate: deps.candidate,
  });
  registerAgentRoutes(app, { manager, llm: deps.llm, bridge: deps.bridge, maxRuns });
  registerQueueRoutes(app, { queue, llm: deps.llm, bridge: deps.bridge });

  return {
    flush: async () => {
      queue.stop();
      await manager.flush();
    },
  };
}
