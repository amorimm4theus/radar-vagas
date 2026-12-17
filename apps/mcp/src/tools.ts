import { ApplicationStatus, LogLevel, Profile, WorkMode } from "@radar/contracts";
import { z } from "zod";
import { type Api, EXTENSION_HINT, PortalError } from "./api.js";
import {
  type JobLike,
  jobDetail,
  jobsTable,
  type LogLike,
  logLine,
  reasonsBlock,
  UNTRUSTED_NOTE,
  untrusted,
} from "./format.js";

export interface Tool {
  name: string;
  description: string;
  /** JSON Schema exposto ao cliente. */
  inputSchema: Record<string, unknown>;
  /** Valida e executa. Devolve texto. */
  run(args: unknown, extra?: RunExtra): Promise<string>;
}

export interface RunExtra {
  signal?: AbortSignal;
  /** Envia notificação de progresso (só quando o cliente pediu). */
  progress?: (n: number, message: string) => Promise<void>;
}

export interface ToolContext {
  api: Api;
  /** Injetável nos testes. */
  sleep: (ms: number) => Promise<void>;
  pollMs?: number;
}

export function defineTool<S extends z.ZodObject>(
  name: string,
  description: string,
  schema: S,
  handler: (args: z.infer<S>, extra: RunExtra) => Promise<string>,
): Tool {
  const { $schema: _s, ...inputSchema } = z.toJSONSchema(schema, { io: "input" }) as Record<
    string,
    unknown
  >;
  return {
    name,
    description,
    inputSchema,
    async run(args, extra = {}) {
      const parsed = schema.safeParse(args ?? {});
      if (!parsed.success)
        throw new PortalError(`Argumentos inválidos: ${z.prettifyError(parsed.error)}`, 400);
      return handler(parsed.data, extra);
    },
  };
}

/** Profile com todos os campos opcionais e sem defaults (senão um parcial sobrescreveria o resto). */
const ProfilePatch = z.object(
  Object.fromEntries(
    Object.entries(Profile.shape).map(([k, v]) => [
      k,
      v instanceof z.ZodDefault ? v.removeDefault().optional() : (v as z.ZodType).optional(),
    ]),
  ),
);

const CONFIRM = new Set(["enviada", "oferta"]);

const csv = (a?: string[]) => (a?.length ? a.join(",") : undefined);

export function qs(params: Record<string, string | number | boolean | undefined>): string {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined) u.set(k, String(v));
  const s = u.toString();
  return s ? `?${s}` : "";
}

interface Run {
  id: string;
  startedAt: string;
  finishedAt: string | null;
  query?: { keywords?: string[] };
  result: null | {
    error?: string;
    inserted?: number;
    updated?: number;
    skipped?: number;
    perSource?: Record<string, { found: number; error?: string; blocked?: boolean }>;
  };
}

export function runSummary(r: Run): string {
  if (!r.finishedAt) return `coleta ${r.id.slice(0, 8)} em andamento desde ${r.startedAt}`;
  const res = r.result;
  if (!res) return `coleta ${r.id.slice(0, 8)} terminou sem resultado`;
  if (res.error) return `coleta ${r.id.slice(0, 8)} falhou: ${res.error}`;
  const per = Object.entries(res.perSource ?? {})
    .map(
      ([s, v]) =>
        `${s}=${v.found}${v.blocked ? " (BLOQUEADA)" : v.error ? ` (erro: ${v.error})` : ""}`,
    )
    .join(", ");
  const blocked = Object.entries(res.perSource ?? {})
    .filter(([, v]) => v.blocked)
    .map(([s]) => s);
  return [
    `coleta ${r.id.slice(0, 8)} concluída: ${res.inserted ?? 0} novas, ${res.updated ?? 0} atualizadas, ${res.skipped ?? 0} ignoradas`,
    `por fonte: ${per || "-"}`,
    blocked.length ? `BLOQUEADAS (ação humana necessária): ${blocked.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export function buildLocalTools(ctx: ToolContext): Tool[] {
  const { api } = ctx;
  const ok = async (p: Promise<unknown>, msg = "ok") => {
    await p;
    return msg;
  };

  return [
    defineTool(
      "radar_status",
      "Saúde do portal, agente IA e extensão do navegador.",
      z.object({}),
      async () => {
        const [h, a, e] = await Promise.all([
          api.request<{ ok: boolean; version: string }>("GET", "/api/health"),
          api.request<{
            configured: boolean;
            model: string | null;
            running: { task: string } | null;
            question: { id: number; text: string } | null;
            last: { status: string; summary: string } | null;
          }>("GET", "/api/agent/status"),
          api.request<{ connected: boolean }>("GET", "/api/extension/status"),
        ]);
        return [
          `portal: ${h.ok ? "ok" : "falha"} v${h.version}`,
          `agente: ${a.configured ? `configurado (${a.model})` : "não configurado"}${a.running ? `, rodando "${a.running.task}"` : ", ocioso"}`,
          a.question ? `pergunta pendente #${a.question.id}: ${a.question.text}` : "",
          a.last ? `última execução: ${a.last.status} — ${a.last.summary}` : "",
          `extensão: ${e.connected ? "conectada" : `desconectada (${EXTENSION_HINT})`}`,
        ]
          .filter(Boolean)
          .join("\n");
      },
    ),

    defineTool(
      "buscar_vagas",
      "Lista vagas salvas (compacto, sem descrição). Use ver_vaga para detalhes.",
      z.object({
        text: z.string().optional().describe("busca livre"),
        status: z.array(ApplicationStatus).optional(),
        modes: z.array(WorkMode).optional(),
        uf: z.string().length(2).optional(),
        techs: z.array(z.string()).optional(),
        source: z.string().optional(),
        withSalary: z.boolean().optional(),
        minSalary: z.number().nonnegative().optional(),
        relocation: z.boolean().optional(),
        beachCity: z.boolean().optional(),
        sort: z.enum(["score", "salary", "date", "company"]).optional(),
        limit: z.number().int().positive().max(100).default(10),
        offset: z.number().int().nonnegative().optional(),
      }),
      async (a) => {
        const r = await api.request<{ items: JobLike[]; total: number }>(
          "GET",
          `/api/jobs${qs({
            text: a.text,
            status: csv(a.status),
            modes: csv(a.modes),
            uf: a.uf,
            techs: csv(a.techs),
            source: a.source,
            withSalary: a.withSalary,
            minSalary: a.minSalary,
            relocation: a.relocation,
            beachCity: a.beachCity,
            sort: a.sort,
            limit: a.limit,
            offset: a.offset,
          })}`,
        );
        return jobsTable(r.items, r.total, a.offset);
      },
    ),

    defineTool(
      "ver_vaga",
      `Vaga completa (descrição truncada em 4000 caracteres).${UNTRUSTED_NOTE}`,
      z.object({ id: z.string() }),
      async ({ id }) => {
        const j = await api.request<JobLike>("GET", `/api/jobs/${encodeURIComponent(id)}`);
        return `${reasonsBlock(j)}${untrusted(jobDetail(j))}`;
      },
    ),

    defineTool(
      "mudar_status",
      "Muda o status de uma vaga e opcionalmente as notas.",
      z.object({
        id: z.string(),
        status: ApplicationStatus,
        notes: z.string().optional(),
        confirmado: z
          .boolean()
          .optional()
          .describe("true só após o usuário confirmar (enviada/oferta)"),
      }),
      async ({ id, status, notes, confirmado }) => {
        if (CONFIRM.has(status) && confirmado !== true)
          throw new PortalError(
            `Marcar como "${status}" exige confirmação: pergunte ao usuário e repita com confirmado: true.`,
            400,
          );
        const j = await api.request<JobLike>("PATCH", `/api/jobs/${encodeURIComponent(id)}`, {
          status,
          by: "agent",
          ...(notes !== undefined ? { notes } : {}),
        });
        return `${j.id} agora está "${j.status}"`;
      },
    ),

    defineTool(
      "coletar",
      "Inicia coleta nas fontes e aguarda o resultado (polling). Não use sem necessidade: acessa sites externos.",
      z.object({
        keywords: z.array(z.string()).min(1),
        cities: z.array(z.string()).optional(),
        remoteOnly: z.boolean().optional(),
        limit: z.number().int().positive().max(500).optional(),
        sources: z.array(z.string()).optional(),
        waitSeconds: z.number().int().min(0).max(55).default(45),
      }),
      async ({ waitSeconds, ...body }, extra) => {
        let runId: string;
        try {
          ({ runId } = await api.request<{ runId: string }>("POST", "/api/collect", body));
        } catch (e) {
          if (e instanceof PortalError && e.status === 409)
            throw new PortalError("coleta já em andamento", 409);
          throw e;
        }
        const poll = ctx.pollMs ?? 3000;
        for (let waited = 0; ; waited += poll) {
          if (extra.signal?.aborted)
            return `coleta ${runId.slice(0, 8)} segue em segundo plano (requisição cancelada); consulte com listar_coletas`;
          const runs = await api.request<Run[]>("GET", "/api/runs");
          const mine = runs.find((r) => r.id === runId);
          if (mine?.finishedAt) return runSummary(mine);
          if (waited + poll > waitSeconds * 1000)
            return `coleta ${runId.slice(0, 8)} ainda em andamento após ${waitSeconds}s; consulte com listar_coletas`;
          await extra.progress?.(waited / 1000, `coleta em andamento (${waited / 1000}s)`);
          await ctx.sleep(poll);
        }
      },
    ),

    defineTool("listar_coletas", "Últimas coletas e seus resultados.", z.object({}), async () => {
      const runs = await api.request<Run[]>("GET", "/api/runs");
      return runs.length
        ? runs.map((r) => `${r.startedAt} ${runSummary(r).split("\n")[0]}`).join("\n")
        : "nenhuma coleta";
    }),

    defineTool(
      "ver_logs",
      "Últimos logs do portal.",
      z.object({
        limit: z.number().int().positive().max(200).default(40),
        scope: z.string().optional(),
        level: LogLevel.optional(),
      }),
      async ({ limit, scope, level }) => {
        const logs = await api.request<LogLike[]>("GET", `/api/logs${qs({ limit, scope })}`);
        const f = level ? logs.filter((l) => l.level === level) : logs;
        return f.length ? f.map(logLine).join("\n") : "sem logs";
      },
    ),

    defineTool("ver_perfil", "Perfil e preferências usados no score.", z.object({}), async () =>
      JSON.stringify(await api.request("GET", "/api/profile")),
    ),

    defineTool(
      "atualizar_perfil",
      "Atualiza campos do perfil (mescla com o atual).",
      z.object({ perfil: ProfilePatch }),
      async ({ perfil }) => {
        const cur = await api.request<Record<string, unknown>>("GET", "/api/profile");
        const next = { ...cur, ...perfil };
        return JSON.stringify(await api.request("PUT", "/api/profile", next));
      },
    ),

    defineTool(
      "importar_legado",
      "Importa found.json do mutirão antigo (arquivo .json dentro do home).",
      z.object({ path: z.string().min(1) }),
      async ({ path }) => {
        const r = await api.request<{ total: number; inserted: number; updated: number }>(
          "POST",
          "/api/import/legacy",
          { path },
        );
        return `${r.total} vagas: ${r.inserted} novas, ${r.updated} existentes`;
      },
    ),

    defineTool(
      "relatorio_html",
      "URL do relatório HTML e KPIs por status.",
      z.object({}),
      async () => {
        const f = await api.request<{ counts: Record<string, number> }>("GET", "/api/facets");
        const total = Object.values(f.counts).reduce((s, n) => s + n, 0);
        const kpis = Object.entries(f.counts)
          .map(([k, v]) => `${k}=${v}`)
          .join(" ");
        return `${api.baseUrl}/api/report.html\ntotal=${total} ${kpis}`;
      },
    ),

    defineTool(
      "agente_iniciar",
      "Inicia o agente IA do portal (consome créditos de LLM).",
      z.object({ task: z.string().min(3).max(2000) }),
      async ({ task }) => ok(api.request("POST", "/api/agent/run", { task }), "agente iniciado"),
    ),

    defineTool(
      "agente_status",
      "Estado do agente IA, pergunta pendente e última execução.",
      z.object({}),
      async () => JSON.stringify(await api.request("GET", "/api/agent/status")),
    ),

    defineTool(
      "agente_responder",
      "Responde a pergunta pendente do agente.",
      z.object({
        id: z.number().int(),
        answer: z.string().min(1).max(2000),
        remember: z.boolean().optional(),
      }),
      async (a) => ok(api.request("POST", "/api/agent/answer", a), "resposta enviada"),
    ),

    defineTool("agente_parar", "Para o agente IA em execução.", z.object({}), async () =>
      ok(api.request("POST", "/api/agent/stop"), "parada solicitada"),
    ),
  ];
}
