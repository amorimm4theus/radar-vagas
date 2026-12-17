/** Greenhouse: vagas públicas de cada empresa (boards-api): URL -> fetch -> Job, filtro por palavra-chave local. */
import type { JobInput } from "@radar/contracts";
import { z } from "zod";
import { BoardsSource } from "./boards.js";
import { Diagnostics, lenientArray } from "./diagnostics.js";
import { htmlToText } from "./html.js";
import type { HttpClient } from "./http.js";
import { matchesKeywords, prettyCompany, toIso } from "./text.js";
import { ufFromLocation } from "./uf.js";

const SOURCE = "greenhouse";

const Board = z.object({
  jobs: lenientArray(
    z.object({
      id: z.number(),
      title: z.string(),
      absolute_url: z.string(),
      company_name: z.string().optional(),
      location: z.object({ name: z.string().default("") }).optional(),
      first_published: z.string().nullable().optional(),
      updated_at: z.string().nullable().optional(),
      content: z.string().default(""),
    }),
  ),
});

export function createGreenhouseSource(
  http: HttpClient,
  now: () => Date,
  tokens: string[],
  diag: Diagnostics = new Diagnostics(SOURCE),
): BoardsSource {
  const fetchBoard = async (token: string, signal?: AbortSignal): Promise<JobInput[]> => {
    const url = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs?content=true`;
    const board = Board.parse(await http.getJson(url, { source: SOURCE, signal }));
    const collectedAt = now().toISOString();
    diag.skipped(board.jobs.skipped, `Greenhouse/${token}`);
    return board.jobs.items.map((job) => {
      const location = job.location?.name ?? "";
      return {
        id: `${SOURCE}:${job.id}`,
        source: SOURCE,
        sourceId: String(job.id),
        url: job.absolute_url,
        title: job.title,
        company: job.company_name || prettyCompany(token),
        description: htmlToText(job.content),
        city: /remote/i.test(location) ? null : location || null,
        uf: ufFromLocation(location),
        country: "INT",
        mode: /remote|remoto/i.test(location) ? "remoto" : "desconhecido",
        publishedAt: toIso(job.first_published ?? job.updated_at),
        collectedAt,
      } satisfies JobInput;
    });
  };
  return new BoardsSource(
    SOURCE,
    "Greenhouse",
    tokens,
    fetchBoard,
    (job, keywords) => matchesKeywords(keywords, job.title, job.description ?? ""),
    diag,
  );
}
