/** Utilitários comuns às fontes: normalização, filtros da consulta, datas e modo de trabalho. */
import type { JobInput, SearchQuery, WorkMode } from "@radar/contracts";

export function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

/** Verdadeiro se qualquer palavra-chave aparece em algum dos textos. */
export function matchesKeywords(keywords: string[], ...texts: string[]): boolean {
  const haystack = normalize(texts.join(" \n "));
  return keywords.some((keyword) => haystack.includes(normalize(keyword.trim())));
}

/** Filtro por item: remoteOnly descarta modo explicitamente híbrido/presencial. */
export function passesQuery(job: JobInput, query: SearchQuery): boolean {
  if (!query.remoteOnly) return true;
  return job.mode === undefined || job.mode === "remoto" || job.mode === "desconhecido";
}

/** Aplica filtros locais comuns da consulta (remoteOnly e limit). */
export function applyQuery(jobs: JobInput[], query: SearchQuery): JobInput[] {
  return jobs.filter((job) => passesQuery(job, query)).slice(0, query.limit);
}

export function dedupeById(jobs: JobInput[]): JobInput[] {
  const seen = new Set<string>();
  return jobs.filter((job) => {
    if (seen.has(job.id)) return false;
    seen.add(job.id);
    return true;
  });
}

/** "acme-corp" -> "Acme Corp" (slug de board vira nome legível). */
export function prettyCompany(slug: string): string {
  return slug
    .replace(/[-_]+/g, " ")
    .trim()
    .replace(/\b\p{L}/gu, (c) => c.toUpperCase());
}

/**
 * Converte qualquer data de fonte (epoch em s/ms, número em texto, ISO com ou sem fuso) em ISO UTC.
 * Sem fuso explícito assume UTC. Devolve null se vazio ou inválido.
 */
export function toIso(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  let ms: number;
  if (typeof value === "number" || (typeof value === "string" && /^\d+(\.\d+)?$/.test(value))) {
    const n = Number(value);
    ms = n < 1e12 ? n * 1000 : n;
  } else if (typeof value === "string") {
    const text = value.trim();
    ms = Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(text) ? text : `${text.replace(" ", "T")}Z`);
  } else return null;
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

const MODES: Record<string, WorkMode> = {
  remote: "remoto",
  hybrid: "hibrido",
  onsite: "presencial",
};

/** "remote" | "hybrid" | "on-site" | "onsite" (qualquer caixa) -> modo do Radar. */
export function workModeOf(raw: string | null | undefined): WorkMode {
  return MODES[(raw ?? "").toLowerCase().replace("-", "")] ?? "desconhecido";
}
