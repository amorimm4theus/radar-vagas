import type { Job, Profile, ScoreReason } from "@radar/contracts";
import { extractTechs } from "./techs.js";
import { normalize } from "./text.js";

type ScorableJob = Pick<
  Job,
  "title" | "description" | "techs" | "mode" | "salary" | "city" | "relocation"
>;

export interface ScoreExplanation {
  score: number;
  reasons: ScoreReason[];
}

const MINUS = "−";
const MIN_TECH_DENOM = 2;

/** Título de vaga de desenvolvimento de software (o resto, ex.: "Analista de Compliance", perde 60%). */
const DEV_TITLE =
  /\b(desenvolvedora?|desenvolvedor\(a\)|developer|dev|programador(a)?|engenheir[oa](\(a\))? de software|software|full[- ]?stack|back[- ]?end|front[- ]?end|tech lead|l[ií]der t[eé]cnic[oa]|arquitet[oa](\(a\))? de (software|solu[cç][oõ]es)|engineer|cto|head de tecnologia)\b/i;

export const isDevTitle = (title: string): boolean => DEV_TITLE.test(title);
const plus = (n: number) => `+${n}`;

/**
 * Pontua de 0 a 100 o quanto a vaga combina com o perfil e explica cada parcela.
 * Pesos: tecnologias 45, modo de trabalho 20, palavras-chave 15, salário 10, cidade preferida 10.
 * Cada parcela é arredondada, então a soma dos pontos positivos é a nota (antes do fator "evita").
 */
export function explainScore(job: ScorableJob, p: Profile): ScoreExplanation {
  const reasons: ScoreReason[] = [];
  const skills = p.skills.map(normalize);
  const techNames = job.techs.map((t) => ({ name: t, key: normalize(t) }));

  const hits = techNames.filter((t) => skills.includes(t.key));
  // Mínimo 3: uma vaga que cita uma única tecnologia (ex.: "IA") não ganha os 45 pontos inteiros.
  const denom = Math.min(skills.length, Math.max(techNames.length, MIN_TECH_DENOM));
  const techRatio = skills.length ? Math.min(hits.length / denom, 1) : 0;
  const techPts = Math.round(45 * techRatio);
  if (techPts > 0) {
    reasons.push({
      label: `${plus(techPts)} tecnologias: ${hits.map((t) => t.name).join(", ")} (${hits.length} de ${denom} do seu perfil)`,
      points: techPts,
      kind: "plus",
    });
  } else if (techNames.length) {
    reasons.push({ label: "nenhuma tecnologia do seu perfil", points: 0, kind: "minus" });
  }

  const avoid = p.avoidSkills.map(normalize);
  const avoided = techNames.filter((t) => avoid.includes(t.key));
  // Evitada no título = é o foco da vaga (ex.: "Java/React"): penaliza mesmo havendo afinidade.
  const inTitle = extractTechs(job.title).filter((n) => avoid.includes(normalize(n)));
  const avoidHit = (avoided.length > 0 && hits.length === 0) || inTitle.length > 0;
  const avoidNames = inTitle.length ? inTitle : avoided.map((t) => t.name);

  const text = normalize(`${job.title} ${job.description}`);
  const kwHits = p.keywords.filter((k) => text.includes(normalize(k)));
  const kwPts = p.keywords.length ? Math.round((15 * kwHits.length) / p.keywords.length) : 0;
  if (kwPts > 0) {
    reasons.push({
      label: `${plus(kwPts)} palavras-chave: ${kwHits.join(", ")}`,
      points: kwPts,
      kind: "plus",
    });
  }

  const modeKnown = job.mode !== "desconhecido";
  const modeOk = p.modes.includes(job.mode) || !modeKnown;
  const relocationOk = !job.relocation || p.acceptsRelocation;
  if (modeOk && relocationOk) {
    reasons.push({
      label: modeKnown ? `${plus(20)} modo ${job.mode} aceito` : `${plus(20)} modo não informado`,
      points: 20,
      kind: "plus",
    });
  } else if (!modeOk) {
    reasons.push({ label: `modo ${job.mode} fora do seu perfil`, points: 0, kind: "minus" });
  }
  if (job.relocation) {
    reasons.push({
      label: `info: exige mudança (você ${p.acceptsRelocation ? "aceita" : "não aceita"})`,
      points: 0,
      kind: p.acceptsRelocation ? "info" : "minus",
    });
  }

  let salaryPts: number;
  if (job.salary?.max == null) {
    salaryPts = 5;
    reasons.push({ label: `${plus(5)} sem salário informado`, points: 5, kind: "plus" });
  } else if (job.salary.max >= p.minSalary) {
    salaryPts = 10;
    reasons.push({ label: `${plus(10)} salário ≥ sua pretensão`, points: 10, kind: "plus" });
  } else {
    salaryPts = 2;
    reasons.push({ label: `${plus(2)} salário abaixo da sua pretensão`, points: 2, kind: "plus" });
  }

  const city = p.preferredCities.find((c) => normalize(job.city).includes(normalize(c)));
  const cityPts = city ? 10 : 0;
  if (city) {
    reasons.push({ label: `${plus(10)} cidade preferida: ${city}`, points: 10, kind: "plus" });
  }

  const base = techPts + kwPts + (modeOk && relocationOk ? 20 : 0) + salaryPts + cityPts;
  let score = base;
  if (avoidHit) {
    score = Math.round(base * 0.4);
    reasons.push({
      label: `${MINUS}60% evita: ${avoidNames.join(", ")}`,
      points: score - base,
      kind: "minus",
    });
  }
  if (!isDevTitle(job.title)) {
    const before = score;
    score = Math.round(score * 0.4);
    reasons.push({
      label: `${MINUS}60% título não parece vaga de desenvolvimento`,
      points: score - before,
      kind: "minus",
    });
  }
  return { score: Math.max(0, Math.min(100, score)), reasons };
}

export function scoreJob(job: ScorableJob, p: Profile): number {
  return explainScore(job, p).score;
}
