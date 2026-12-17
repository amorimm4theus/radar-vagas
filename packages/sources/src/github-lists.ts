/** Listas de vagas no GitHub (issues abertas de backend-br/vagas etc.): URL -> fetch -> Job. */
import type { JobInput, SearchQuery, WorkMode } from "@radar/contracts";
import type { JobSource } from "@radar/core";
import { z } from "zod";
import { Diagnostics, lenientArray } from "./diagnostics.js";
import type { HttpClient } from "./http.js";
import { applyQuery, dedupeById, matchesKeywords, normalize, toIso } from "./text.js";
import { toUf } from "./uf.js";

const SOURCE = "github";
export const DEFAULT_REPOS = ["backend-br/vagas", "frontendbr/vagas", "react-brasil/vagas"];

const Issues = lenientArray(
  z.object({
    number: z.number(),
    title: z.string(),
    html_url: z.string(),
    created_at: z.string().nullish(),
    body: z.string().nullish(),
    labels: z.array(z.union([z.string(), z.object({ name: z.string().optional() })])).default([]),
    state: z.string().optional(),
    pull_request: z.unknown().optional(),
  }),
);
type Issue = z.infer<typeof Issues>["items"][number];

const CLOSED_TEXT =
  /recebimento encerrado|vaga (?:encerrada|fechada|preenchida|congelada)|inscri[cç][oõ]es encerradas|processo seletivo encerrado/;
const CLOSED_LABEL = /encerrad|closed|preenchid|fechad/;

/** Issue fechada, com label ou texto de vaga encerrada ("Recebimento Encerrado", "preenchida"...). */
function isClosed(issue: Issue, labels: string[]): boolean {
  return (
    issue.state === "closed" ||
    labels.some((l) => CLOSED_LABEL.test(normalize(l))) ||
    CLOSED_TEXT.test(normalize(issue.body ?? ""))
  );
}

export interface ParsedTitle {
  title: string;
  company: string | null;
  city: string | null;
  uf: string | null;
  mode: WorkMode;
}

function modeOf(text: string): WorkMode | null {
  const t = normalize(text);
  if (/remot|home office|anywhere/.test(t)) return "remoto";
  if (/hibrid|hybrid/.test(t)) return "hibrido";
  if (/presencial|on-?site/.test(t)) return "presencial";
  return null;
}

/** Extrai tags "[Remoto]", "[São Paulo - Híbrido]" e a empresa ("... na Empresa" / "... - Empresa"). */
export function parseIssueTitle(raw: string): ParsedTitle {
  let rest = raw.trim();
  const tags: string[] = [];
  for (let m = rest.match(/^\[([^\]]+)\]\s*/); m; m = rest.match(/^\[([^\]]+)\]\s*/)) {
    tags.push(
      ...(m[1] ?? "")
        .split(/\s*[-–|/,]\s*/)
        .map((t) => t.trim())
        .filter(Boolean),
    );
    rest = rest.slice(m[0].length);
  }
  let mode: WorkMode = "desconhecido";
  let city: string | null = null;
  let uf: string | null = null;
  for (const tag of tags) {
    const tagMode = modeOf(tag);
    if (tagMode) mode = mode === "desconhecido" || tagMode !== "remoto" ? tagMode : mode;
    else if (toUf(tag) && tag.length === 2) uf = toUf(tag);
    else city = city ?? tag;
  }
  if (city && !uf) uf = toUf(city);
  const at = rest.match(/^(.*\S)\s+(?:na|no|@|at)\s+(\S.*)$/i);
  const dash = rest.match(/^(.*\S)\s+[-–—|:]\s+([^-–—|:]+)$/);
  const split = at ?? dash;
  return {
    title: (split?.[1] ?? rest).trim(),
    company: split?.[2]?.trim() || null,
    city,
    uf,
    mode,
  };
}

export class GithubListsSource implements JobSource {
  readonly id = SOURCE;
  readonly label = "Listas do GitHub";

  constructor(
    private readonly http: HttpClient,
    private readonly now: () => Date,
    private readonly opts: { repos?: string[]; token?: string } = {},
    private readonly diag: Diagnostics = new Diagnostics(SOURCE),
  ) {}

  get warnings(): readonly string[] {
    return this.diag.warnings;
  }

  async search(query: SearchQuery, signal?: AbortSignal): Promise<JobInput[]> {
    const all: JobInput[] = [];
    for (const repo of this.opts.repos ?? DEFAULT_REPOS) {
      const url = `https://api.github.com/repos/${repo}/issues?state=open&per_page=50`;
      const headers: Record<string, string> = { accept: "application/vnd.github+json" };
      if (this.opts.token) headers.authorization = `Bearer ${this.opts.token}`;
      const issues = Issues.parse(
        await this.http.getJson(url, { source: SOURCE, headers, signal }),
      );
      this.diag.skipped(issues.skipped, repo);
      for (const issue of issues.items) {
        if (issue.pull_request) continue;
        const labels = issue.labels
          .map((l) => (typeof l === "string" ? l : (l.name ?? "")))
          .filter(Boolean);
        if (isClosed(issue, labels)) continue;
        if (!matchesKeywords(query.keywords, issue.title, labels.join(" "), issue.body ?? ""))
          continue;
        all.push(this.map(repo, issue, labels));
      }
    }
    return applyQuery(dedupeById(all), query);
  }

  private map(repo: string, issue: Issue, labels: string[]): JobInput {
    const parsed = parseIssueTitle(issue.title);
    const labelMode = parsed.mode === "desconhecido" ? modeOf(labels.join(" ")) : null;
    const contract =
      labels.find((l) => /^(pj|clt|est[aá]gio|contrato|freelancer)$/i.test(l)) ?? null;
    const sourceId = `${repo}#${issue.number}`;
    return {
      id: `${SOURCE}:${sourceId}`,
      source: SOURCE,
      sourceId,
      url: issue.html_url,
      title: parsed.title,
      company: parsed.company ?? "Não informada",
      description: issue.body ?? "",
      city: parsed.city,
      uf: parsed.uf,
      mode: labelMode ?? parsed.mode,
      contract,
      techs: [],
      publishedAt: toIso(issue.created_at),
      collectedAt: this.now().toISOString(),
      notes: `via ${repo}`,
    };
  }
}
