// Agrupa e ordena os motivos da nota para exibição.
import type { ScoreReason } from "@radar/contracts";

/** Motivos de maior impacto (em módulo) primeiro; empate mantém a ordem original. */
export function topReasons(reasons: ScoreReason[], n: number): ScoreReason[] {
  return [...reasons].sort((a, b) => Math.abs(b.points) - Math.abs(a.points)).slice(0, n);
}
