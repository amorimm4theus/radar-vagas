/** Normaliza texto para comparação: minúsculas, sem acento, sem pontuação extra. */
export function normalize(s: string | null | undefined): string {
  return (s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9#+.\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokens(s: string): Set<string> {
  return new Set(
    normalize(s)
      .split(" ")
      .filter((t) => t.length > 1),
  );
}
