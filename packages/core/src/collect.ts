import type { Job, Profile, SearchQuery } from "@radar/contracts";
import { dedupe, enrichJob, findSimilarApplied, isSameJob, normalize } from "@radar/domain";
import {
  BlockedError,
  type Clock,
  type JobRepository,
  type JobSource,
  type Logger,
} from "./ports.js";

export const DEFAULT_MAX_AGE_DAYS = 30;
const DAY_MS = 86_400_000;

/** Vaga publicada há mais de maxAgeDays. Sem data (ou data inválida) não é considerada velha. */
export function isStale(
  publishedAt: string | null | undefined,
  now: Date,
  maxAgeDays = DEFAULT_MAX_AGE_DAYS,
): boolean {
  const published = publishedAt ? Date.parse(publishedAt) : Number.NaN;
  return Number.isFinite(published) && now.getTime() - published > maxAgeDays * DAY_MS;
}

export interface CollectDeps {
  sources: JobSource[];
  repo: JobRepository;
  logger: Logger;
  clock: Clock;
  profile: () => Promise<Profile> | Profile;
  /** Vagas publicadas há mais dias que isso são descartadas (padrão 30). */
  maxAgeDays?: number | undefined;
}

export interface CollectResult {
  perSource: Record<string, { found: number; error?: string; blocked?: boolean }>;
  inserted: number;
  updated: number;
  skipped: number;
}

/**
 * Caso de uso: roda as fontes em sequência, enriquece, deduplica e grava.
 * Uma fonte bloqueada ou com erro não derruba as outras.
 */
export async function collectJobs(
  deps: CollectDeps,
  query: SearchQuery,
  signal?: AbortSignal,
): Promise<CollectResult> {
  const profile = await deps.profile();
  const perSource: CollectResult["perSource"] = {};
  const jobs: Job[] = [];
  for (const source of deps.sources) {
    if (signal?.aborted) break;
    deps.logger.info("collect", `buscando em ${source.label}`, {
      source: source.id,
      keywords: query.keywords,
    });
    try {
      const now = deps.clock.now();
      const raw = (await source.search(query, signal)).filter(
        (r) => !isStale(r.publishedAt, now, deps.maxAgeDays),
      );
      const enriched = raw.map((r) =>
        enrichJob({ ...r, collectedAt: r.collectedAt ?? now.toISOString() }, profile),
      );
      jobs.push(...enriched);
      perSource[source.id] = { found: enriched.length };
      deps.logger.info("collect", `${source.label}: ${enriched.length} vagas`, {
        source: source.id,
      });
    } catch (err) {
      const blocked = err instanceof BlockedError;
      const msg = err instanceof Error ? err.message : String(err);
      perSource[source.id] = { found: 0, error: msg, blocked };
      deps.logger[blocked ? "warn" : "error"]("collect", `${source.label}: ${msg}`, {
        source: source.id,
        blocked,
      });
    }
  }
  // Vaga já salva com outro id (ex.: importada ou de outra fonte) não volta como "nova".
  // Índice por URL e por primeira palavra da empresa evita comparar com todas as vagas salvas.
  const existing = await deps.repo.all();
  const byId = new Set(existing.map((j) => j.id));
  const byUrl = new Set(existing.map((j) => j.url));
  const byCompany = new Map<string, Job[]>();
  for (const e of existing) {
    const k = companyKey(e.company);
    byCompany.set(k, [...(byCompany.get(k) ?? []), e]);
  }
  const batch = dedupe(jobs);
  const unique = batch.filter(
    (j) =>
      byId.has(j.id) ||
      (!byUrl.has(j.url) &&
        !(byCompany.get(companyKey(j.company)) ?? []).some((e) => isSameJob(e, j))),
  );
  const skipped = batch.length - unique.length;
  // Aviso (sem mudar status): parecida com candidatura já registrada com outro nome.
  const applied = existing.filter((e) => !["nova", "interesse", "descartada"].includes(e.status));
  for (const j of unique) {
    if (byId.has(j.id)) continue;
    const twin = findSimilarApplied(j, applied);
    if (twin)
      j.notes =
        `⚠ Parecida com candidatura já registrada (${twin.status}): ${twin.company} — ${twin.title}`.slice(
          0,
          500,
        );
  }
  if (skipped) deps.logger.info("collect", `${skipped} vagas já conhecidas ignoradas`);
  const { inserted, updated } = await deps.repo.upsertMany(unique);
  deps.logger.info("collect", `concluído: ${inserted} novas, ${updated} atualizadas`, {
    total: unique.length,
  });
  return { perSource, inserted, updated, skipped };
}

function companyKey(company: string): string {
  return normalize(company).split(" ")[0] ?? "";
}
