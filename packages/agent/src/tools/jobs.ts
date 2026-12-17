// Ferramentas de vagas salvas: buscar, detalhar e mudar status (o agente só sai de "nova").
import { ApplicationStatus, SIMILAR_MARK } from "@radar/contracts";
import { z } from "zod";
import type { Tool } from "../types.js";
import type { Ctx } from "./context.js";
import { json } from "./helpers.js";

/** Status que o agente pode definir; o resto conta como candidatura revisada e é do humano. */
const AGENT_STATUSES = ["interesse", "descartada", "nova"];

export function jobsTools(c: Ctx): Tool[] {
  const { jobs } = c.deps;
  return [
    {
      name: "search_saved_jobs",
      description: "Busca vagas salvas.",
      schema: z.object({
        text: z.string().optional(),
        status: ApplicationStatus.optional(),
        mode: z.enum(["remoto", "hibrido", "presencial", "desconhecido"]).optional(),
        minSalary: z.number().optional(),
        limit: z.number().int().positive().max(50).default(10),
      }),
      handler: async (a) => {
        const r = await jobs.list({
          text: a.text as string | undefined,
          status: a.status ? [a.status as never] : undefined,
          modes: a.mode ? [a.mode as never] : undefined,
          minSalary: a.minSalary as number | undefined,
          limit: Number(a.limit ?? 10),
          sort: "score",
        });
        return json({
          total: r.total,
          items: r.items.map((j) => ({
            id: j.id,
            title: j.title,
            company: j.company,
            mode: j.mode,
            status: j.status,
            score: j.score,
            url: j.url,
          })),
        });
      },
    },
    {
      name: "get_job",
      description: "Detalhes de uma vaga salva.",
      schema: z.object({ id: z.string() }),
      handler: async (a) => {
        const j = await jobs.get(String(a.id));
        return j ? json(j) : `Erro: vaga "${String(a.id)}" não encontrada.`;
      },
    },
    {
      name: "set_job_status",
      description:
        "Atualiza o status (e notas) de uma vaga. Só interesse, descartada ou nova: enviada, processo, entrevista e oferta são do humano.",
      schema: z.object({ id: z.string(), status: ApplicationStatus, notes: z.string().optional() }),
      handler: async (a) => {
        if (!AGENT_STATUSES.includes(a.status as never)) {
          return `Erro: o agente não pode marcar "${String(a.status)}". Use interesse, descartada ou nova; para os outros status peça ao humano (ask_user).`;
        }
        const cur = await jobs.get(String(a.id));
        if (!cur) return `Erro: vaga "${String(a.id)}" não encontrada.`;
        // o agente só sai de "nova"; nunca reabre vaga enviada, em processo ou descartada
        if (cur.status !== a.status && cur.status !== "nova") {
          return `Erro: a vaga está "${cur.status}" e o agente só pode mudar vagas "nova". Peça ao humano (ask_user).`;
        }
        if (cur.status === "nova" && a.status === "nova") return "ok: nova";
        // nota com o aviso de candidatura parecida nunca é sobrescrita: só recebe acréscimo
        const notes =
          typeof a.notes === "string" && cur.notes.includes(SIMILAR_MARK)
            ? `${cur.notes}\n${a.notes}`
            : (a.notes as string | undefined);
        const j = await jobs.updateStatus(cur.id, a.status as never, notes, "agent");
        return j ? `ok: ${j.status}` : `Erro: vaga "${String(a.id)}" não encontrada.`;
      },
    },
  ];
}
