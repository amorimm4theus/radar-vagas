import { z } from "zod";

export const WorkMode = z.enum(["remoto", "hibrido", "presencial", "desconhecido"]);
export type WorkMode = z.infer<typeof WorkMode>;

export const ApplicationStatus = z.enum([
  "nova",
  "interesse",
  "pendente",
  "enviada",
  "processo",
  "entrevista",
  "oferta",
  "eliminada",
  "descartada",
]);
export type ApplicationStatus = z.infer<typeof ApplicationStatus>;

/** Quem definiu o status: você, o agente ou o envio automático. */
export const StatusBy = z.enum(["user", "agent", "auto"]);
export type StatusBy = z.infer<typeof StatusBy>;

export const Salary = z.object({
  text: z.string(),
  min: z.number().nonnegative().nullable(),
  max: z.number().nonnegative().nullable(),
});
export type Salary = z.infer<typeof Salary>;

/** Vaga normalizada, independente da fonte. */
export const ScoreReason = z.object({
  label: z.string(),
  points: z.number(),
  kind: z.enum(["plus", "minus", "info"]),
});
export type ScoreReason = z.infer<typeof ScoreReason>;

export const Job = z.object({
  id: z.string(),
  source: z.string(),
  sourceId: z.string(),
  url: z.url(),
  title: z.string().min(1),
  company: z.string().min(1),
  description: z.string().default(""),
  city: z.string().nullable().default(null),
  uf: z.string().length(2).nullable().default(null),
  country: z.string().default("BR"),
  mode: WorkMode.default("desconhecido"),
  contract: z.string().nullable().default(null),
  salary: Salary.nullable().default(null),
  techs: z.array(z.string()).default([]),
  publishedAt: z.string().nullable().default(null),
  collectedAt: z.string(),
  beachCity: z.boolean().default(false),
  relocation: z.boolean().default(false),
  score: z.number().min(0).max(100).default(0),
  scoreReasons: z.array(ScoreReason).default([]),
  status: ApplicationStatus.default("nova"),
  statusBy: StatusBy.default("user"),
  notes: z.string().default(""),
});
export type Job = z.infer<typeof Job>;
export type JobInput = z.input<typeof Job>;

export const LanguageLevel = z.enum(["nenhum", "básico", "intermediário", "avançado", "fluente"]);
export type LanguageLevel = z.infer<typeof LanguageLevel>;

export const DEFAULT_SALARY_RULE = "Se a vaga publicar faixa, use o topo da faixa.";

/**
 * Ficha do candidato: respostas prontas para formulários, usadas pelo agente sem perguntar.
 * Tudo opcional. NUNCA entram aqui CPF, RG, senhas ou dados de documentos:
 * esses são sempre digitados pelo humano (o agente usa ask_user).
 */
export const Candidate = z.object({
  fullName: z.string().max(200).optional(),
  email: z.string().max(200).optional(),
  phone: z.string().max(60).optional(),
  city: z.string().max(120).optional(),
  state: z.string().max(60).optional(),
  linkedin: z.string().max(300).optional(),
  github: z.string().max(300).optional(),
  portfolio: z.string().max(300).optional(),
  /** "Possui CNPJ/empresa aberta?" */
  hasCompany: z.boolean().optional(),
  englishLevel: LanguageLevel.optional(),
  spanishLevel: LanguageLevel.optional(),
  relocation: z.boolean().optional(),
  relocationNotes: z.string().max(500).optional(),
  yearsExperience: z.number().nonnegative().optional(),
  summary: z.string().max(1200).optional(),
  salary: z
    .object({
      cltRemote: z.number().nonnegative().optional(),
      pj: z.number().nonnegative().optional(),
      hybrid: z.number().nonnegative().optional(),
      onsiteCapital: z.number().nonnegative().optional(),
      outsideSpecialty: z.number().nonnegative().optional(),
    })
    .optional(),
  salaryRule: z.string().max(300).default(DEFAULT_SALARY_RULE),
  noticePeriod: z.string().max(200).optional(),
});
export type Candidate = z.infer<typeof Candidate>;

/** Modo do envio automático: desligado, por site (revisão prévia) ou volume (portão de nota). */
export const AutoSubmitMode = z.enum(["off", "por-site", "volume"]);
export type AutoSubmitMode = z.infer<typeof AutoSubmitMode>;

/** Perfis antigos não têm `mode`: com sites ligados continuam no modo por site. */
const withLegacyMode = (v: unknown): unknown => {
  if (typeof v !== "object" || v === null || "mode" in v) return v;
  const domains = (v as { domains?: unknown }).domains;
  return { ...v, mode: Array.isArray(domains) && domains.length > 0 ? "por-site" : "off" };
};

/** Envio automático (opt-in). Desligado por padrão (`mode: "off"`). */
export const AutoSubmit = z.preprocess(
  withLegacyMode,
  z.object({
    mode: AutoSubmitMode.default("off"),
    /** ATS com envio automático ligado no modo por site (domínios da lista de elegíveis). */
    domains: z.array(z.string()).default([]),
    /** Máximo de envios automáticos por dia, somando todos os sites (teto fixo de 100). */
    dailyLimit: z.number().int().min(1).max(100).default(30),
    /** Modo volume: nota mínima da vaga para enviar sem revisão humana. */
    minScore: z.number().int().min(0).max(100).default(60),
    /** Modo por site: candidaturas já revisadas por você no site antes de poder ligar. */
    requireReviewedCount: z.number().int().min(3).max(50).default(3),
    /** Contador do dia (controlado pelo servidor). */
    history: z.object({ date: z.string(), count: z.number().int().nonnegative() }).optional(),
  }),
);
export type AutoSubmit = z.infer<typeof AutoSubmit>;

/** Preferências do usuário usadas para pontuar e filtrar vagas. */
export const Profile = z.object({
  name: z.string().default(""),
  homeCity: z.string().default(""),
  nearbyCities: z.array(z.string()).default([]),
  acceptsRelocation: z.boolean().default(false),
  preferredCities: z.array(z.string()).default([]),
  skills: z.array(z.string()).default([]),
  avoidSkills: z.array(z.string()).default([]),
  keywords: z.array(z.string()).default([]),
  modes: z.array(WorkMode).default(["remoto"]),
  minSalary: z.number().nonnegative().default(0),
  candidate: Candidate.optional(),
  autoSubmit: AutoSubmit.default(() => AutoSubmit.parse({})),
});
export type Profile = z.infer<typeof Profile>;

export const LogLevel = z.enum(["debug", "info", "warn", "error"]);
export const LogEvent = z.object({
  id: z.number().int().optional(),
  at: z.string(),
  level: LogLevel,
  scope: z.string(),
  message: z.string(),
  data: z.record(z.string(), z.unknown()).optional(),
});
export type LogEvent = z.infer<typeof LogEvent>;

export const SearchQuery = z.object({
  keywords: z.array(z.string()).min(1),
  cities: z.array(z.string()).default([]),
  remoteOnly: z.boolean().default(false),
  limit: z.number().int().positive().max(500).default(100),
});
export type SearchQuery = z.infer<typeof SearchQuery>;

export * from "./auto-submit.js";
export * from "./submit-rules.js";
