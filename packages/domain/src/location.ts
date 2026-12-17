import type { WorkMode } from "@radar/contracts";
import { normalize } from "./text.js";

export const UFS =
  "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PE PI PR RJ RN RS RO RR SC SP SE TO".split(" ");

const CAPITALS: Record<string, string> = {
  "sao paulo": "SP",
  "rio de janeiro": "RJ",
  "belo horizonte": "MG",
  curitiba: "PR",
  "porto alegre": "RS",
  florianopolis: "SC",
  salvador: "BA",
  recife: "PE",
  fortaleza: "CE",
  brasilia: "DF",
  goiania: "GO",
  manaus: "AM",
  belem: "PA",
  vitoria: "ES",
  natal: "RN",
  "joao pessoa": "PB",
  maceio: "AL",
  aracaju: "SE",
  "sao luis": "MA",
  teresina: "PI",
  "campo grande": "MS",
  cuiaba: "MT",
  "porto velho": "RO",
  "rio branco": "AC",
  macapa: "AP",
  "boa vista": "RR",
  palmas: "TO",
  campinas: "SP",
  sorocaba: "SP",
  joinville: "SC",
  blumenau: "SC",
  londrina: "PR",
  maringa: "PR",
  "balneario camboriu": "SC",
  santos: "SP",
};

export function extractUf(...texts: Array<string | null | undefined>): string | null {
  for (const t of texts) {
    if (!t) continue;
    const m =
      /(?:[-,/(]\s*|\b)(A[CLPM]|BA|CE|DF|ES|GO|M[ATSG]|P[ABEIR]|R[JNSOR]|S[CPE]|TO)\b(?!\w)/.exec(
        t,
      );
    if (m?.[1] && UFS.includes(m[1])) return m[1];
    const n = normalize(t);
    for (const [city, uf] of Object.entries(CAPITALS)) if (n.includes(city)) return uf;
  }
  return null;
}

export function extractMode(...texts: Array<string | null | undefined>): WorkMode {
  const t = normalize(texts.filter(Boolean).join(" "));
  if (/hibrid|hybrid/.test(t)) return "hibrido";
  if (/presencial|on.?site/.test(t)) return "presencial";
  if (/remot|home.?office|anywhere|100 online/.test(t)) return "remoto";
  return "desconhecido";
}

const BEACH =
  /florianopolis|balneario|itajai|itapema|navegantes|penha|bombinhas|porto belo|imbituba|garopaba|laguna|sao francisco do sul|joinville|matinhos|guaratuba|paranagua|pontal do parana|santos|sao vicente|guaruja|praia grande|bertioga|ubatuba|caraguatatuba|sao sebastiao|ilhabela|peruibe|itanhaem|mongagua|niteroi|cabo frio|macae|buzios|angra|paraty|vitoria|vila velha|guarapari|salvador|ilheus|porto seguro|aracaju|maceio|recife|olinda|jaboatao|joao pessoa|natal|fortaleza|sao luis|belem|torres|tramandai|capao da canoa|lisboa|cascais|matosinhos|aveiro|faro|algarve|barcelona|valencia|malaga|alicante|montevideo|punta del este|valparaiso|vina del mar|cartagena/;

export function isBeachCity(location: string | null | undefined): boolean {
  const n = normalize(location).replace(/porto alegre|porto velho|porto nacional/g, "");
  return BEACH.test(n);
}

/**
 * Vaga exige mudança quando é presencial/híbrida fora das cidades próximas do usuário,
 * ou quando o texto fala em relocation.
 */
export function needsRelocation(
  mode: WorkMode,
  location: string | null | undefined,
  nearbyCities: readonly string[],
  extra = "",
): boolean {
  if (/mudan[çc]a|relocation|realoca/i.test(extra)) return true;
  if (mode !== "hibrido" && mode !== "presencial") return false;
  const loc = normalize(location);
  if (!/[a-z]{3,}/.test(loc.replace(/hibrido|presencial|remoto|\bpj\b|\bclt\b/g, ""))) return false;
  return !nearbyCities.some((c) => loc.includes(normalize(c)));
}
