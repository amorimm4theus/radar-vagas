/**
 * Gupy (portal.gupy.io): lê o JSON embutido (__NEXT_DATA__) da busca por termo.
 * O portal já devolve as vagas da mais nova para a mais velha; por isso a coleta é em rodadas:
 * página 1 de TODAS as palavras, depois página 2 etc., e dentro de cada rodada vale a mais nova.
 * Vagas velhas (maxAgeDays) e inativas são descartadas; um bloqueio no meio não perde o já coletado.
 */
import type { JobInput, SearchQuery } from "@radar/contracts";
import { BlockedError, DEFAULT_MAX_AGE_DAYS, isStale, type JobSource } from "@radar/core";
import { z } from "zod";
import { Diagnostics, lenientArray } from "./diagnostics.js";
import { htmlToText } from "./html.js";
import type { HttpClient } from "./http.js";
import { passesQuery, toIso, workModeOf } from "./text.js";
import { toUf } from "./uf.js";

const SOURCE = "gupy";
const MAX_PAGES = 20;

const GupyJob = z.object({
  id: z.number(),
  name: z.string(),
  description: z.string().default(""),
  careerPageName: z.string().default(""),
  type: z.string().optional(),
  careerPageUrl: z.string().nullish(),
  publishedDate: z.string().nullable().optional(),
  workplaceType: z.string().optional(),
  // Sinais de vaga encerrada (nomes variam; todos opcionais).
  isActive: z.boolean().nullish(),
  status: z.string().nullish(),
  city: z.string().default(""),
  state: z.string().default(""),
  jobUrl: z.string(),
});
type GupyJob = z.infer<typeof GupyJob>;

const NextData = z.object({
  props: z.object({
    pageProps: z.object({
      initialJobList: z.object({
        data: lenientArray(GupyJob),
        pagination: z.object({ total: z.number().optional() }).optional(),
      }),
    }),
  }),
});

const CONTRACTS: Record<string, string> = {
  vacancy_type_effective: "CLT",
  vacancy_legal_entity: "PJ",
  vacancy_type_internship: "Estágio",
  vacancy_type_apprentice: "Aprendiz",
  vacancy_type_temporary: "Temporário",
};

export function parseGupyPage(
  html: string,
  diag: Diagnostics = new Diagnostics(SOURCE),
): { jobs: GupyJob[]; total: number | undefined } {
  const match = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!match?.[1])
    throw new BlockedError(SOURCE, "página sem __NEXT_DATA__ (possível verificação)");
  let json: unknown;
  try {
    json = JSON.parse(match[1]);
  } catch {
    throw new Error("Gupy: JSON inválido em __NEXT_DATA__ (o formato da página pode ter mudado)");
  }
  const parsed = NextData.safeParse(json);
  if (!parsed.success) throw new Error(`Formato inesperado da Gupy: ${parsed.error.message}`);
  const list = parsed.data.props.pageProps.initialJobList;
  diag.skipped(list.data.skipped, "Gupy");
  return { jobs: list.data.items, total: list.pagination?.total };
}

const CLOSED_STATUS = /closed|inactive|expired|finished|cancel|encerr/i;

/** Vaga marcada como inativa pela própria Gupy (subdomínio/URL com "inactive", isActive falso, status). */
export function isInactiveGupyJob(job: GupyJob): boolean {
  return (
    job.isActive === false ||
    CLOSED_STATUS.test(job.status ?? "") ||
    /inactive/i.test(`${job.jobUrl} ${job.careerPageUrl ?? ""}`)
  );
}

export function mapGupyJob(job: GupyJob, collectedAt: string): JobInput {
  return {
    id: `${SOURCE}:${job.id}`,
    source: SOURCE,
    sourceId: String(job.id),
    url: job.jobUrl,
    title: job.name,
    company: job.careerPageName || "Não informada",
    description: htmlToText(job.description),
    city: job.city || null,
    uf: toUf(job.state) ?? toUf(job.city),
    mode: workModeOf(job.workplaceType),
    contract: (job.type && CONTRACTS[job.type]) || null,
    publishedAt: toIso(job.publishedDate),
    collectedAt,
  };
}

export class GupySource implements JobSource {
  readonly id = SOURCE;
  readonly label = "Gupy";

  constructor(
    private readonly http: HttpClient,
    private readonly now: () => Date,
    private readonly diag: Diagnostics = new Diagnostics(SOURCE),
    private readonly maxAgeDays = DEFAULT_MAX_AGE_DAYS,
  ) {}

  get warnings(): readonly string[] {
    return this.diag.warnings;
  }

  async search(query: SearchQuery, signal?: AbortSignal): Promise<JobInput[]> {
    const collected: JobInput[] = [];
    const seen = new Set<string>();
    const fetched = new Map<string, number>();
    let active = [...new Set(query.keywords)];
    let round: JobInput[] = [];
    // Fecha a rodada: as mais novas primeiro, até o limite.
    const flush = () => {
      round.sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""));
      collected.push(...round.slice(0, query.limit - collected.length));
      round = [];
    };
    try {
      for (
        let page = 1;
        page <= MAX_PAGES && active.length && collected.length < query.limit;
        page++
      ) {
        const next: string[] = [];
        for (const keyword of active) {
          const more = await this.readPage(keyword, page, query, seen, fetched, round, signal);
          if (more) next.push(keyword);
        }
        active = next;
        flush();
      }
    } catch (error) {
      if (!(error instanceof BlockedError) || collected.length + round.length === 0) throw error;
      this.diag.warn(`Gupy bloqueou no meio da coleta; mantendo o que já veio: ${error.message}`);
    }
    flush();
    return collected;
  }

  /** Lê uma página, empilha as vagas válidas em `round` e diz se vale pedir a próxima. */
  private async readPage(
    keyword: string,
    page: number,
    query: SearchQuery,
    seen: Set<string>,
    fetched: Map<string, number>,
    round: JobInput[],
    signal?: AbortSignal,
  ): Promise<boolean> {
    const url = `https://portal.gupy.io/job-search/term=${encodeURIComponent(keyword)}?page=${page}`;
    const { jobs, total } = parseGupyPage(
      await this.http.getText(url, { source: SOURCE, signal }),
      this.diag,
    );
    const now = this.now();
    const seenCount = (fetched.get(keyword) ?? 0) + jobs.length;
    fetched.set(keyword, seenCount);
    let added = 0;
    let reachedOld = false;
    for (const job of jobs) {
      const key = String(job.id);
      if (seen.has(key)) continue;
      seen.add(key);
      added++;
      const mapped = mapGupyJob(job, now.toISOString());
      if (isStale(mapped.publishedAt, now, this.maxAgeDays)) {
        reachedOld = true; // resultados vêm do mais novo ao mais velho: o resto também é velho
        continue;
      }
      if (!isInactiveGupyJob(job) && passesQuery(mapped, query)) round.push(mapped);
    }
    return added > 0 && !reachedOld && (total === undefined || seenCount < total);
  }
}
