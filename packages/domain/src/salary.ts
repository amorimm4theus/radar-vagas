import type { Salary } from "@radar/contracts";

const MON = String.raw`R\$\s?\d{1,3}(?:\.\d{3})+(?:,\d{2})?|R\$\s?\d{4,6}(?:,\d{2})?|\b\d{1,2}(?:[.,]\d)?\s?k\b`;
const SAL_RX = new RegExp(`(${MON})(\\s*(?:a|até|-|–|e)\\s*(?:${MON}))?`, "gi");
const MON_RX = new RegExp(MON, "gi");
const BENEFIT =
  /(vale|aux[íi]lio|benef[íi]cio|\bvr\b|\bva\b|alimenta|refei|b[ôo]nus|ajuda|reembolso|gympass|plano|subs[íi]dio|cr[ée]dito|flex|wellhub|educa|home.?office de|day.?off|premia)/i;
const MIN_PLAUSIBLE = 1500;
const MAX_PLAUSIBLE = 60000;

export function parseMoney(raw: string): number {
  const s = raw.trim();
  const k = /^(\d{1,2}(?:[.,]\d)?)\s?k$/i.exec(s);
  if (k?.[1]) return Number.parseFloat(k[1].replace(",", ".")) * 1000;
  const intPart = s.replace(/[^\d,]/g, "").split(",")[0] ?? "";
  return intPart ? Number.parseInt(intPart, 10) : 0;
}

/**
 * Encontra a primeira faixa salarial plausível no texto, ignorando valores
 * de benefícios (VR, auxílio, bônus...). Retorna null quando não há valor numérico.
 */
export function extractSalary(...texts: Array<string | null | undefined>): Salary | null {
  for (const t of texts) {
    if (!t) continue;
    for (const m of t.matchAll(SAL_RX)) {
      const start = m.index ?? 0;
      if (BENEFIT.test(t.slice(Math.max(0, start - 60), start))) continue;
      const values = [...m[0].matchAll(MON_RX)]
        .map((x) => parseMoney(x[0]))
        .filter((v) => v >= MIN_PLAUSIBLE && v <= MAX_PLAUSIBLE);
      if (values.length) {
        return { text: m[0].trim(), min: Math.min(...values), max: Math.max(...values) };
      }
    }
  }
  return null;
}
