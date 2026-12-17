// Recálculo de nota das vagas salvas quando o perfil muda.
import type { Profile } from "@radar/contracts";
import type { JobRepository } from "@radar/core";
import { explainScore } from "@radar/domain";

/**
 * Recalcula nota e motivos de todas as vagas salvas com o perfil novo.
 * Status e anotações ficam como estão (o repositório os preserva no upsert).
 */
export async function rescoreAll(repo: JobRepository, profile: Profile): Promise<number> {
  const jobs = await repo.all();
  const next = jobs.map((j) => {
    const { score, reasons } = explainScore(j, profile);
    return { ...j, score, scoreReasons: reasons };
  });
  if (next.length) await repo.upsertMany(next);
  return next.length;
}

export const sameProfile = (a: Profile, b: Profile) => JSON.stringify(a) === JSON.stringify(b);
