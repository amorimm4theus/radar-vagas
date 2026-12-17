import { normalize } from "./text.js";

const STATES: Record<string, string> = {
  acre: "AC",
  alagoas: "AL",
  amapa: "AP",
  amazonas: "AM",
  bahia: "BA",
  ceara: "CE",
  "distrito federal": "DF",
  "espirito santo": "ES",
  goias: "GO",
  maranhao: "MA",
  "mato grosso": "MT",
  "mato grosso do sul": "MS",
  "minas gerais": "MG",
  para: "PA",
  paraiba: "PB",
  parana: "PR",
  pernambuco: "PE",
  piaui: "PI",
  "rio de janeiro": "RJ",
  "rio grande do norte": "RN",
  "rio grande do sul": "RS",
  rondonia: "RO",
  roraima: "RR",
  "santa catarina": "SC",
  "sao paulo": "SP",
  sergipe: "SE",
  tocantins: "TO",
};

const CAPITALS: Record<string, string> = {
  "rio branco": "AC",
  maceio: "AL",
  macapa: "AP",
  manaus: "AM",
  salvador: "BA",
  fortaleza: "CE",
  brasilia: "DF",
  vitoria: "ES",
  goiania: "GO",
  "sao luis": "MA",
  cuiaba: "MT",
  "campo grande": "MS",
  "belo horizonte": "MG",
  belem: "PA",
  "joao pessoa": "PB",
  curitiba: "PR",
  recife: "PE",
  teresina: "PI",
  natal: "RN",
  "porto alegre": "RS",
  "porto velho": "RO",
  "boa vista": "RR",
  florianopolis: "SC",
  aracaju: "SE",
  palmas: "TO",
  campinas: "SP",
  sorocaba: "SP",
  santos: "SP",
  joinville: "SC",
  londrina: "PR",
};

const UFS = new Set([...Object.values(STATES)]);

/** Tenta cada parte da localização ("São Paulo, SP, Brazil") e devolve a primeira UF reconhecida. */
export function ufFromLocation(location: string | null | undefined): string | null {
  if (!location) return null;
  for (const part of location.split(/[,/]| - /)) {
    const uf = toUf(part);
    if (uf) return uf;
  }
  return null;
}

/** Sigla da UF a partir do nome do estado ("São Paulo"), sigla ("sp") ou de uma capital conhecida. */
export function toUf(value: string | null | undefined): string | null {
  if (!value) return null;
  const key = normalize(value.trim());
  if (!key) return null;
  const upper = key.toUpperCase();
  if (upper.length === 2 && UFS.has(upper)) return upper;
  return STATES[key] ?? CAPITALS[key] ?? null;
}
