import { extractTechs } from "@radar/domain";

/** Normaliza a pergunta: minúsculas, sem acentos nem pontuação, espaços colapsados. */
export function normalizeQuestion(q: string): string {
  return q
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Similaridade de Jaccard entre os conjuntos de palavras de duas perguntas normalizadas. */
export function tokenJaccard(a: string, b: string): number {
  const A = new Set(a.split(" ").filter(Boolean));
  const B = new Set(b.split(" ").filter(Boolean));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter);
}

export const FUZZY_THRESHOLD = 0.7;
/** Limiar para perguntas com menos de 6 palavras relevantes. */
export const STRICT_THRESHOLD = 0.85;

/** Palavras sem carga de significado numa pergunta de formulário (pt-BR e en). */
const STOPWORDS = new Set(
  (
    "voce vc o a os as um uma de da do das dos na no nas nos em nesta neste nessa nesse esta este essa esse " +
    "atualmente atual hoje ja para por com que e ou se sua seu suas seus ao aos qual quais " +
    "the you your an of at are is currently this that to"
  ).split(" "),
);

/** Nomes genéricos que as plataformas usam no lugar da empresa. */
const PLACEHOLDER_COMPANY =
  /\b(?:empresa|companhia)\s+(?:confidencial|anonima|sigilosa)\b|\bconfidencial\b/g;

/** Chave de comparação da PERGUNTA digitada: só tira marcadores genéricos de empresa oculta. */
export function matchKey(question: string): string {
  return normalizeQuestion(question).replace(PLACEHOLDER_COMPANY, " ").replace(/\s+/g, " ").trim();
}

const EXTRA_TECHS = new Set(
  (
    "ruby rails rust scala elixir css html sass redis mongodb git linux excel figma jira scrum " +
    "kafka rabbitmq graphql terraform jenkins django flask spring symfony wordpress sap " +
    "oracle powerbi tableau pandas spark android ios"
  ).split(" "),
);
const NEGATIONS = new Set(["nao", "nunca", "sem"]);

/** Tecnologias, números e negações: precisam ser idênticos entre duas perguntas para casarem. */
function criticalSignature(tokens: string[]): string {
  const techs = extractTechs(tokens.join(" ")).map((t) => t.toLowerCase());
  const extra = tokens.filter((t) => EXTRA_TECHS.has(t));
  const nums = tokens.filter((t) => /\d/.test(t));
  const negs = tokens.filter((t) => NEGATIONS.has(t));
  return JSON.stringify([techs, extra, nums, negs].map((l) => [...new Set(l)].sort()));
}

/**
 * Palavras relevantes de uma pergunta já normalizada: sem stopwords nem o nome da empresa
 * ("Você trabalha na empresa Acme?" ~ "Você trabalha atualmente nesta empresa?").
 */
export function matchTokens(norm: string, company?: string): string[] {
  const own = new Set(company ? normalizeQuestion(company).split(" ").filter(Boolean) : []);
  const all = norm.split(" ").filter(Boolean);
  const kept = all.filter((t) => !STOPWORDS.has(t) && !own.has(t));
  return kept.length ? kept : all;
}

const jaccard = (a: string[], b: string[]): number => {
  const A = new Set(a);
  const B = new Set(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter);
};

/**
 * Escolhe a melhor correspondência aproximada (Jaccard ≥ 0,7, sem stopwords e sem o nome da
 * empresa da vaga) entre candidatas normalizadas.
 */
export function bestFuzzy<T extends { questionNorm: string }>(
  norm: string,
  candidates: T[],
  company?: string,
): T | undefined {
  const q = matchTokens(matchKey(norm), company);
  const sig = criticalSignature(q);
  let best: T | undefined;
  let score = 0;
  for (const c of candidates) {
    const ct = matchTokens(matchKey(c.questionNorm), company);
    if (criticalSignature(ct) !== sig) continue;
    // pergunta curta tem pouco contexto: exige quase igualdade
    const min = Math.max(q.length, ct.length) < 6 ? STRICT_THRESHOLD : FUZZY_THRESHOLD;
    const s = jaccard(q, ct);
    if (s >= min && s > score) {
      best = c;
      score = s;
    }
  }
  return best;
}
