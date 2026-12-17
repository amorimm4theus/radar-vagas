export interface Msg {
  role: string;
  content?: unknown;
  [k: string]: unknown;
}

const SNAP = /^(Resultado de snapshot:\n)?\[snapshot\] url=(\S+) elementos=(\d+)(?: aba=(\d+))?/;

/**
 * Mantém só o último snapshot completo de cada aba; os anteriores viram uma linha.
 * Diffs (`[snapshot-diff]`) são pequenos e ficam como estão.
 */
export function compactSnapshots<T extends Msg>(messages: T[]): T[] {
  const last = new Map<string, number>();
  messages.forEach((m, i) => {
    if (typeof m.content !== "string") return;
    const hit = SNAP.exec(m.content);
    if (hit) last.set(hit[4] ?? "", i);
  });
  return messages.map((m, i) => {
    if (typeof m.content !== "string") return m;
    const hit = SNAP.exec(m.content);
    if (!hit || last.get(hit[4] ?? "") === i) return m;
    return { ...m, content: `${hit[1] ?? ""}[snapshot antigo] url=${hit[2]} elementos=${hit[3]}` };
  });
}
