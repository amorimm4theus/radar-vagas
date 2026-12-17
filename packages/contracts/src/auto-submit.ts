/**
 * Regras do envio automático que nunca dependem de configuração.
 * Agente, servidor e extensão importam daqui (fonte única).
 */

/** Jamais liberados, nem por configuração. */
export const NEVER_AUTO_SUBMIT = ["linkedin.com", "indeed.com", "catho.com.br"] as const;

/** ATS elegíveis: só estes podem ser ligados. Qualquer outro domínio é recusado. */
export const AUTO_SUBMIT_ATS = [
  "gupy.io",
  "inhire.app",
  "solides.com.br",
  "greenhouse.io",
  "lever.co",
  "ashbyhq.com",
  "workable.com",
] as const;

/** Status que contam como "candidatura já revisada por você". */
export const REVIEWED_STATUSES = ["enviada", "processo", "entrevista", "oferta"] as const;

/** `host` é o próprio domínio ou subdomínio dele (sufixo com ponto: `gupy.io.evil.com` não casa). */
export function hostMatches(host: string, domain: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  const d = domain.toLowerCase();
  return h === d || h.endsWith(`.${d}`);
}

/** Host minúsculo de uma URL ou host puro; vazio se inválido (ex.: `evil.com@gupy.io`). */
export const hostOf = (input: string): string => {
  const raw = input.trim();
  // sem esquema só vale um host puro: `evil.com@gupy.io` não pode virar `gupy.io`
  if (!raw.includes("://") && /[@/?#\\\s]/.test(raw)) return "";
  try {
    return new URL(raw.includes("://") ? raw : `https://${raw}`).hostname
      .toLowerCase()
      .replace(/\.$/, ""); // "linkedin.com." é o mesmo host
  } catch {
    return "";
  }
};

export function isNeverAutoSubmit(input: string): boolean {
  const host = hostOf(input);
  return !host || NEVER_AUTO_SUBMIT.some((d) => hostMatches(host, d));
}

/** Domínio ATS elegível de uma URL ou host (ex.: `https://acme.gupy.io/x` -> `gupy.io`); senão null. */
export function eligibleAtsDomain(input: string): string | null {
  const host = hostOf(input);
  if (!host || isNeverAutoSubmit(host)) return null;
  return AUTO_SUBMIT_ATS.find((d) => hostMatches(host, d)) ?? null;
}

/** Marca que a coleta grava nas notas de uma vaga parecida com uma candidatura já registrada. */
export const SIMILAR_MARK = "Parecida com candidatura já registrada";

/** Nota mínima padrão do modo volume. */
export const DEFAULT_MIN_SCORE = 60;

export interface GateJob {
  score: number;
  status: string;
  notes?: string;
}

/**
 * Portão por vaga do modo volume: nota suficiente, sem aviso de candidatura parecida e
 * status nova ou interesse (o que já foi enviado ou descartado nunca volta).
 */
export function volumeGate(
  job: GateJob | null | undefined,
  minScore: number,
): { ok: true } | { ok: false; reason: string } {
  if (!job) return { ok: false, reason: "a vaga não está salva no Radar, então não há nota" };
  if (job.status !== "nova" && job.status !== "interesse")
    return { ok: false, reason: `a vaga está com status ${job.status}` };
  if (job.notes?.includes(SIMILAR_MARK))
    return { ok: false, reason: "a vaga é parecida com uma candidatura já registrada" };
  if (job.score < minScore)
    return { ok: false, reason: `nota ${job.score} abaixo do mínimo de ${minScore}` };
  return { ok: true };
}

/** Origem + caminho, sem barra final, para comparar a URL de uma aba com a de uma vaga salva. */
export function jobUrlKey(raw: string): string {
  try {
    const u = new URL(raw);
    return `${u.origin}${u.pathname.replace(/\/+$/, "")}`.toLowerCase();
  } catch {
    return "";
  }
}

/**
 * Vaga da URL da aba: primeiro a igualdade exata; senão o MAIOR prefixo, mas só quando o resto
 * é a etapa de candidatura (`/apply...`), nunca outra página sob o mesmo caminho
 * (ex.: a vaga raiz de um quadro de vagas não casa com `/jobs/2/apply`).
 */
export function findJobByUrl<T extends { url: string }>(jobs: T[], url: string): T | undefined {
  const key = jobUrlKey(url);
  if (!key) return undefined;
  const exact = jobs.find((j) => jobUrlKey(j.url) === key);
  if (exact) return exact;
  let best: { job: T; len: number } | undefined;
  for (const j of jobs) {
    const k = jobUrlKey(j.url);
    if (!k || !key.startsWith(k)) continue;
    const rest = key.slice(k.length);
    if (!/^\/apply(\/|$)/.test(rest)) continue;
    if (!best || k.length > best.len) best = { job: j, len: k.length };
  }
  return best?.job;
}

/** ATS em que a empresa vai no caminho da URL (e não em subdomínio próprio). */
const PATH_SLUG_ATS = ["greenhouse.io", "lever.co", "ashbyhq.com", "workable.com"];

/**
 * A aba está na mesma empresa da vaga? Hosts iguais (sem `www.` nem ponto final) e, nos ATS
 * compartilhados (Greenhouse, Lever, Ashby, Workable), o mesmo primeiro segmento do caminho.
 */
export function tabMatchesJob(jobUrl: string, tabUrl: string): boolean {
  try {
    const norm = (h: string) =>
      h
        .toLowerCase()
        .replace(/\.$/, "")
        .replace(/^www\./, "");
    const a = new URL(jobUrl);
    const b = new URL(tabUrl);
    const host = norm(a.hostname);
    if (!host || host !== norm(b.hostname)) return false;
    const ats = eligibleAtsDomain(host);
    if (ats && PATH_SLUG_ATS.includes(ats)) {
      const slug = (u: URL) => u.pathname.split("/").find(Boolean)?.toLowerCase();
      const s = slug(a);
      return s !== undefined && s === slug(b);
    }
    return true;
  } catch {
    return false;
  }
}
