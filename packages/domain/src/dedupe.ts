import { normalize, tokens } from "./text.js";

const STOP = new Set(["de", "da", "do", "e", "em", "para", "pessoa", "vaga", "ltda", "sa", "s.a"]);

/** Similaridade de Jaccard entre conjuntos de tokens (0..1). */
export function similarity(a: string, b: string): number {
  const ta = new Set([...tokens(a)].filter((t) => !STOP.has(t)));
  const tb = new Set([...tokens(b)].filter((t) => !STOP.has(t)));
  if (!ta.size || !tb.size) return 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter++;
  return inter / (ta.size + tb.size - inter);
}

export function fingerprint(company: string, title: string): string {
  return `${normalize(company)}|${normalize(title)}`;
}

export interface Dedupable {
  company: string;
  title: string;
  url: string;
  source?: string;
  sourceId?: string;
}

const LEVEL: Record<string, string> = {
  junior: "jr",
  jr: "jr",
  pleno: "pl",
  pl: "pl",
  senior: "sr",
  sr: "sr",
  especialista: "esp",
  lead: "lead",
  lider: "lead",
  i: "1",
  ii: "2",
  iii: "3",
  iv: "4",
};

/** Marcadores que distinguem vagas parecidas: nível (Pleno x Sênior) e códigos de requisição. */
function markers(title: string): string {
  const n = normalize(title);
  const levels = n
    .split(" ")
    .map((t) => LEVEL[t])
    .filter(Boolean)
    .sort();
  const codes = (n.match(/\d{4,}/g) ?? []).sort();
  return `${[...new Set(levels)].join(",")}|${codes.join(",")}`;
}

/** Mesma vaga quando a URL bate, ou mesma empresa e títulos muito parecidos. */
export function isSameJob(a: Dedupable, b: Dedupable, threshold = 0.6): boolean {
  if (a.url && a.url === b.url) return true;
  // Na mesma fonte, ids diferentes são vagas diferentes (a fonte já identifica cada uma).
  if (a.source && a.source === b.source && a.sourceId && b.sourceId && a.sourceId !== b.sourceId)
    return false;
  if (markers(a.title) !== markers(b.title)) return false;
  if (similarity(a.company, b.company) < 0.5) return false;
  return similarity(a.title, b.title) >= threshold;
}

export function dedupe<T extends Dedupable>(items: readonly T[]): T[] {
  const out: T[] = [];
  for (const item of items) if (!out.some((o) => isSameJob(o, item))) out.push(item);
  return out;
}

const GENERIC_COMPANY = new Set([
  "grupo",
  "group",
  "brasil",
  "latam",
  "tecnologia",
  "solutions",
  "sistemas",
  "oficial",
  "empresa",
  "confidencial",
  "venha",
  "novas",
  "oportunidades",
]);

function companyTokens(s: string): Set<string> {
  return new Set(
    normalize(s)
      .split(/[\s/|]+/)
      .filter((t) => t.length > 3 && !GENERIC_COMPANY.has(t)),
  );
}

/**
 * Procura, entre as candidaturas já registradas, uma vaga provavelmente igual (nomes de empresa
 * e título escritos de outro jeito, ex.: "ALLSTRATEGY / Prophix" x "Prophix Latam").
 */
export function findSimilarApplied<T extends Dedupable>(
  job: Dedupable,
  applied: readonly T[],
): T | undefined {
  const ct = companyTokens(job.company);
  if (!ct.size) return undefined;
  return applied.find((a) => {
    const at = companyTokens(a.company);
    if (![...ct].some((t) => at.has(t))) return false;
    if (markers(a.title) !== markers(job.title)) return false;
    return similarity(a.title, job.title) >= 0.5;
  });
}
