import type { Job, JobInput, Profile } from "@radar/contracts";
import { Job as JobSchema } from "@radar/contracts";
import { extractMode, extractUf, isBeachCity, needsRelocation } from "./location.js";
import { extractSalary } from "./salary.js";
import { explainScore } from "./score.js";
import { extractTechs } from "./techs.js";

/** Completa campos derivados (modo, UF, salário, techs, praia, mudança, score) de uma vaga bruta. */
export function enrichJob(input: JobInput, profile: Profile): Job {
  const base = JobSchema.parse(input);
  const where = [base.city, base.uf].filter(Boolean).join(" - ");
  const mode =
    base.mode !== "desconhecido"
      ? base.mode
      : extractMode(base.title, where, base.description.slice(0, 1500));
  const job: Job = {
    ...base,
    mode,
    uf: base.uf ?? extractUf(base.city, base.title),
    salary: base.salary ?? extractSalary(base.title, base.description),
    techs: base.techs.length ? base.techs : extractTechs(base.title, base.description),
    beachCity: isBeachCity(where),
    relocation: needsRelocation(
      mode,
      where,
      [profile.homeCity, ...profile.nearbyCities].filter(Boolean),
    ),
  };
  const { score, reasons } = explainScore(job, profile);
  return { ...job, score, scoreReasons: reasons };
}
