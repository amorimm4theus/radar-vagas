/** Remotive: agregador de vagas remotas. Regra da API: no máximo ~4 chamadas por dia (janela de 6h). */
import type { JobInput, SearchQuery } from "@radar/contracts";
import type { Clock, JobSource } from "@radar/core";
import { z } from "zod";
import { Diagnostics, lenientArray } from "./diagnostics.js";
import { htmlToText } from "./html.js";
import type { HttpClient } from "./http.js";
import { applyQuery, dedupeById, toIso } from "./text.js";

const SOURCE = "remotive";
/** Armazenamento chave/valor para persistir a janela de 6h entre processos. */
export interface SourceState {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

export class MemoryState implements SourceState {
  private readonly values = new Map<string, string>();
  async get(key: string): Promise<string | null> {
    return this.values.get(key) ?? null;
  }
  async set(key: string, value: string): Promise<void> {
    this.values.set(key, value);
  }
}

const LAST_CALL_KEY = "remotive:lastCallAt";

export const REMOTIVE_MIN_INTERVAL_MS = 6 * 60 * 60 * 1000;

const Response = z.object({
  jobs: lenientArray(
    z.object({
      id: z.number(),
      url: z.string(),
      title: z.string(),
      company_name: z.string(),
      job_type: z.string().nullish(),
      publication_date: z.string().nullish(),
      candidate_required_location: z.string().nullish(),
      salary: z.string().nullish(),
      description: z.string().default(""),
    }),
  ),
});
type RemotiveJob = z.infer<typeof Response>["jobs"]["items"][number];

/**
 * Remotive exige atribuição e no mínimo 6h entre chamadas. O último instante fica em memória:
 * dentro da janela, search devolve [] sem tocar na rede. Uma única chamada por busca
 * (usa a primeira palavra-chave).
 */
export class RemotiveSource implements JobSource {
  readonly id = SOURCE;
  readonly label = "Remotive";

  constructor(
    private readonly http: HttpClient,
    private readonly clock: Clock,
    private readonly diag: Diagnostics = new Diagnostics(SOURCE),
    private readonly state: SourceState = new MemoryState(),
  ) {}

  get warnings(): readonly string[] {
    return this.diag.warnings;
  }

  async search(query: SearchQuery, signal?: AbortSignal): Promise<JobInput[]> {
    const now = this.clock.now().getTime();
    const last = Number(await this.state.get(LAST_CALL_KEY));
    if (Number.isFinite(last) && last > 0 && now - last < REMOTIVE_MIN_INTERVAL_MS) return [];
    await this.state.set(LAST_CALL_KEY, String(now));
    const keyword = query.keywords[0] ?? "";
    const url = `https://remotive.com/api/remote-jobs?search=${encodeURIComponent(keyword)}`;
    const data = Response.parse(await this.http.getJson(url, { source: SOURCE, signal }));
    const collectedAt = this.clock.now().toISOString();
    this.diag.skipped(data.jobs.skipped, "Remotive");
    return applyQuery(dedupeById(data.jobs.items.map((job) => this.map(job, collectedAt))), query);
  }

  private map(job: RemotiveJob, collectedAt: string): JobInput {
    return {
      id: `${SOURCE}:${job.id}`,
      source: SOURCE,
      sourceId: String(job.id),
      url: job.url,
      title: job.title,
      company: job.company_name.trim(),
      description: htmlToText(job.description),
      country: "INT",
      mode: "remoto",
      contract: job.job_type ?? null,
      salary: job.salary ? { text: job.salary, min: null, max: null } : null,
      publishedAt: toIso(job.publication_date),
      collectedAt,
      notes: "via Remotive",
    };
  }
}
