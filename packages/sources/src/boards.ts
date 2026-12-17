import type { JobInput, SearchQuery } from "@radar/contracts";
import type { JobSource } from "@radar/core";
import { Diagnostics } from "./diagnostics.js";
import { HttpError } from "./http.js";
import { applyQuery, dedupeById } from "./text.js";

export type BoardFetcher = (token: string, signal?: AbortSignal) => Promise<JobInput[]>;

/** Fonte baseada em lista de "boards" de empresas; filtra por palavra-chave localmente. */
export class BoardsSource implements JobSource {
  constructor(
    readonly id: string,
    readonly label: string,
    private readonly tokens: string[],
    private readonly fetchBoard: BoardFetcher,
    private readonly matches: (job: JobInput, keywords: string[]) => boolean,
    private readonly diag: Diagnostics = new Diagnostics(id),
  ) {}

  get warnings(): readonly string[] {
    return this.diag.warnings;
  }

  async search(query: SearchQuery, signal?: AbortSignal): Promise<JobInput[]> {
    const all: JobInput[] = [];
    for (const token of this.tokens) {
      try {
        const jobs = await this.fetchBoard(token, signal);
        all.push(...jobs.filter((job) => this.matches(job, query.keywords)));
      } catch (error) {
        // Board inexistente não derruba as outras; bloqueio e demais erros sobem.
        if (error instanceof HttpError && error.status === 404) {
          this.diag.warn(`board "${token}" não encontrado em ${this.label} (404)`, { token });
          continue;
        }
        throw error;
      }
    }
    return applyQuery(dedupeById(all), query);
  }
}
