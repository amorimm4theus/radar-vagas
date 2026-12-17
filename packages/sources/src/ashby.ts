/** Ashby: vagas públicas de cada empresa (posting-api): URL -> fetch -> Job, filtro por palavra-chave local. */
import type { JobInput, WorkMode } from "@radar/contracts";
import { z } from "zod";
import { BoardsSource } from "./boards.js";
import { Diagnostics, lenientArray } from "./diagnostics.js";
import type { HttpClient } from "./http.js";
import { matchesKeywords, prettyCompany, toIso, workModeOf } from "./text.js";
import { ufFromLocation } from "./uf.js";

const SOURCE = "ashby";

const Board = z.object({
  jobs: lenientArray(
    z.object({
      id: z.string(),
      title: z.string(),
      jobUrl: z.string(),
      location: z.string().default(""),
      employmentType: z.string().nullish(),
      isRemote: z.boolean().nullish(),
      workplaceType: z.string().nullish(),
      publishedAt: z.string().nullish(),
      descriptionPlain: z.string().default(""),
      address: z
        .object({
          postalAddress: z
            .object({
              addressLocality: z.string().optional(),
              addressCountry: z.string().optional(),
            })
            .optional(),
        })
        .nullish(),
      compensation: z.object({ compensationTierSummary: z.string().nullish() }).nullish(),
    }),
  ),
});

export function createAshbySource(
  http: HttpClient,
  now: () => Date,
  boards: string[],
  diag: Diagnostics = new Diagnostics(SOURCE),
): BoardsSource {
  const fetchBoard = async (board: string, signal?: AbortSignal): Promise<JobInput[]> => {
    const url = `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(board)}?includeCompensation=true`;
    const data = Board.parse(await http.getJson(url, { source: SOURCE, signal }));
    const collectedAt = now().toISOString();
    diag.skipped(data.jobs.skipped, `Ashby/${board}`);
    return data.jobs.items.map((job) => {
      const mode: WorkMode = job.isRemote ? "remoto" : workModeOf(job.workplaceType);
      const summary = job.compensation?.compensationTierSummary;
      return {
        id: `${SOURCE}:${job.id}`,
        source: SOURCE,
        sourceId: job.id,
        url: job.jobUrl,
        title: job.title,
        company: prettyCompany(board),
        description: job.descriptionPlain,
        city: mode === "remoto" ? null : job.address?.postalAddress?.addressLocality || null,
        uf:
          ufFromLocation(job.location) ??
          ufFromLocation(job.address?.postalAddress?.addressLocality),
        country: job.address?.postalAddress?.addressCountry || "INT",
        mode,
        contract: job.employmentType ?? null,
        salary: summary ? { text: summary, min: null, max: null } : null,
        publishedAt: toIso(job.publishedAt),
        collectedAt,
      } satisfies JobInput;
    });
  };
  return new BoardsSource(
    SOURCE,
    "Ashby",
    boards,
    fetchBoard,
    (job, keywords) => matchesKeywords(keywords, job.title, job.description ?? ""),
    diag,
  );
}
