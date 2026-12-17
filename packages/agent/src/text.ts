/** Corta o texto em `max` caracteres e deixa um marcador. */
export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n[...truncado: ${text.length - max} caracteres omitidos]`;
}

/** Conserta erros comuns de JSON emitidos por modelos e faz o parse. Lança se impossível. */
export function parseLooseJson(raw: string): unknown {
  let s = raw.trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence?.[1]) s = fence[1].trim();
  if (s === "") return {};
  const tryParse = (t: string) => {
    try {
      return { ok: true as const, value: JSON.parse(t) as unknown };
    } catch {
      return { ok: false as const };
    }
  };
  const first = tryParse(s);
  if (first.ok) return first.value;
  const start = s.indexOf("{");
  const end = s.lastIndexOf("}");
  if (start >= 0) s = end > start ? s.slice(start, end + 1) : `${s.slice(start)}}`;
  const repaired = s
    .replace(/,\s*([}\]])/g, "$1")
    .replace(/([{,]\s*)([A-Za-z_][\w-]*)\s*:/g, '$1"$2":')
    .replace(/'([^'\\]*)'/g, '"$1"');
  const second = tryParse(repaired);
  if (second.ok) return second.value;
  throw new Error("JSON inválido");
}
