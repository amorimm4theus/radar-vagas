/** Himalayas: agregador de vagas remotas (jobs/api/search), uma busca por palavra-chave, até 5 páginas. */
import type { JobInput, SearchQuery } from "@radar/contracts";
import type { JobSource } from "@radar/core";
import { z } from "zod";
import { Diagnostics, lenientArray } from "./diagnostics.js";
import { htmlToText } from "./html.js";
import type { HttpClient } from "./http.js";
import { passesQuery, toIso } from "./text.js";

const SOURCE = "himalayas";
const MAX_PAGES = 5;

const Response = z.object({
  jobs: lenientArray(
    z.object({
      title: z.string(),
      companyName: z.string(),
      employmentType: z.string().nullish(),
      minSalary: z.number().nullish(),
      maxSalary: z.number().nullish(),
      salaryPeriod: z.string().nullish(),
      currency: z.string().nullish(),
      description: z.string().default(""),
      excerpt: z.string().default(""),
      pubDate: z.union([z.number(), z.string()]).nullish(),
      applicationLink: z.string(),
      guid: z.string(),
    }),
  ),
});
type HimalayasJob = z.infer<typeof Response>["jobs"]["items"][number];

function salaryOf(job: HimalayasJob): JobInput["salary"] {
  if (job.minSalary == null && job.maxSalary == null) return null;
  const range = [job.minSalary, job.maxSalary].filter((v) => v != null).join("–");
  return {
    text: `${job.currency ?? ""} ${range} / ${job.salaryPeriod ?? "ano"}`.trim(),
    min: job.minSalary ?? null,
    max: job.maxSalary ?? null,
  };
}

export class HimalayasSource implements JobSource {
  readonly id = SOURCE;
  readonly label = "Himalayas";

  constructor(
    private readonly http: HttpClient,
    private readonly now: () => Date,
    private readonly diag: Diagnostics = new Diagnostics(SOURCE),
  ) {}

  get warnings(): readonly string[] {
    return this.diag.warnings;
  }

  async search(query: SearchQuery, signal?: AbortSignal): Promise<JobInput[]> {
    const collected: JobInput[] = [];
    const seen = new Set<string>();
    for (const keyword of query.keywords) {
      for (let page = 1; page <= MAX_PAGES && collected.length < query.limit; page++) {
        const url = `https://himalayas.app/jobs/api/search?q=${encodeURIComponent(keyword)}&page=${page}`;
        const data = Response.parse(await this.http.getJson(url, { source: SOURCE, signal }));
        this.diag.skipped(data.jobs.skipped, "Himalayas");
        if (data.jobs.items.length === 0) break;
        let added = 0;
        for (const raw of data.jobs.items) {
          const job = this.map(raw);
          if (seen.has(job.id)) continue;
          seen.add(job.id);
          added++;
          if (passesQuery(job, query) && collected.length < query.limit) collected.push(job);
        }
        if (added === 0) break; // página sem itens novos
      }
    }
    return collected;
  }

  private map(job: HimalayasJob): JobInput {
    const sourceId = job.guid.replace(/^.*\/companies\//, "");
    return {
      id: `${SOURCE}:${sourceId}`,
      source: SOURCE,
      sourceId,
      url: job.applicationLink,
      title: job.title,
      company: job.companyName,
      description: htmlToText(job.description || job.excerpt),
      country: "INT",
      mode: "remoto",
      contract: job.employmentType ?? null,
      salary: salaryOf(job),
      publishedAt: toIso(job.pubDate),
      collectedAt: this.now().toISOString(),
      notes: "via Himalayas",
    };
  }
}
