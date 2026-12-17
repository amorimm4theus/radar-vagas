/** Lever: vagas públicas de cada empresa (api.lever.co): URL -> fetch -> Job, filtro por palavra-chave local. */
import type { JobInput } from "@radar/contracts";
import { z } from "zod";
import { BoardsSource } from "./boards.js";
import { Diagnostics, lenientArray } from "./diagnostics.js";
import type { HttpClient } from "./http.js";
import { matchesKeywords, prettyCompany, toIso, workModeOf } from "./text.js";
import { ufFromLocation } from "./uf.js";

const SOURCE = "lever";

const Postings = lenientArray(
  z.object({
    id: z.string(),
    text: z.string(),
    hostedUrl: z.string(),
    applyUrl: z.string().optional(),
    descriptionPlain: z.string().default(""),
    createdAt: z.number().optional(),
    country: z.string().nullish(),
    workplaceType: z.string().nullish(),
    categories: z
      .object({
        commitment: z.string().optional(),
        location: z.string().optional(),
        team: z.string().optional(),
      })
      .default({}),
  }),
);

export function createLeverSource(
  http: HttpClient,
  now: () => Date,
  sites: string[],
  diag: Diagnostics = new Diagnostics(SOURCE),
): BoardsSource {
  const fetchBoard = async (site: string, signal?: AbortSignal): Promise<JobInput[]> => {
    const url = `https://api.lever.co/v0/postings/${encodeURIComponent(site)}?mode=json`;
    const postings = Postings.parse(await http.getJson(url, { source: SOURCE, signal }));
    const collectedAt = now().toISOString();
    diag.skipped(postings.skipped, `Lever/${site}`);
    return postings.items.map((job) => {
      const mode = workModeOf(job.workplaceType);
      const location = job.categories.location ?? "";
      return {
        id: `${SOURCE}:${job.id}`,
        source: SOURCE,
        sourceId: job.id,
        url: job.hostedUrl,
        title: job.text,
        company: prettyCompany(site),
        description: job.descriptionPlain,
        city: mode === "remoto" ? null : location.split(",")[0]?.trim() || null,
        uf: ufFromLocation(location),
        country: job.country ?? "INT",
        mode,
        contract: job.categories.commitment ?? null,
        publishedAt: toIso(job.createdAt),
        collectedAt,
      } satisfies JobInput;
    });
  };
  return new BoardsSource(
    SOURCE,
    "Lever",
    sites,
    fetchBoard,
    (job, keywords) => matchesKeywords(keywords, job.title, job.description ?? ""),
    diag,
  );
}
