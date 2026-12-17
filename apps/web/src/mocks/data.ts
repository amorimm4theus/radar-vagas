// Dados de exemplo usados pelos mocks e pelos testes.
import type { ApplicationStatus, Job, LogEvent, Profile, WorkMode } from "@radar/contracts";
import type { Run, SourceInfo } from "../api/types";

const COMPANIES = [
  "Acme Tech",
  "Lumen Pagamentos",
  "Horizonte Digital",
  "Vértice Sistemas",
  "Atlas Dados",
  "Boreal Software",
  "Cobalto Labs",
  "Pixel & Pedra",
];
const TITLES = [
  "Desenvolvedor(a) PHP Pleno",
  "Engenheiro(a) de Software Backend",
  "Desenvolvedor(a) Full Stack TypeScript",
  "Tech Lead Node.js",
  "Desenvolvedor(a) React Sênior",
  "Engenheiro(a) de Plataforma",
];
const TECHS = [
  ["php", "laravel", "mysql", "docker"],
  ["node", "typescript", "postgres", "aws", "kafka", "redis"],
  ["react", "typescript", "node"],
  ["java", "spring", "kafka"],
  ["php", "symfony", "redis"],
];
const MODES: WorkMode[] = ["remoto", "hibrido", "presencial", "remoto"];
const STATUSES: ApplicationStatus[] = [
  "nova",
  "nova",
  "interesse",
  "enviada",
  "processo",
  "entrevista",
  "oferta",
  "eliminada",
  "descartada",
  "pendente",
];
const PLACES: Array<[string | null, string | null]> = [
  ["São Paulo", "SP"],
  ["Curitiba", "PR"],
  ["Florianópolis", "SC"],
  ["Sorocaba", "SP"],
  [null, null],
];

export const sampleJobs: Job[] = Array.from({ length: 40 }, (_, i) => {
  const [city, uf] = PLACES[i % PLACES.length] as [string | null, string | null];
  const hasSalary = i % 3 !== 1;
  return {
    id: `job-${i + 1}`,
    source: i % 2 ? "gupy" : "greenhouse",
    sourceId: String(1000 + i),
    url: `https://example.com/vagas/${1000 + i}`,
    title: TITLES[i % TITLES.length] as string,
    company: COMPANIES[i % COMPANIES.length] as string,
    description: `Sobre a vaga\nVamos construir produtos em escala.\n\nRequisitos\n- Experiência sólida com ${(TECHS[i % TECHS.length] as string[])[0]}\n- Boas práticas de testes\n\nBenefícios\n- VR/VA\n- Plano de saúde`,
    city,
    uf,
    country: "BR",
    mode: MODES[i % MODES.length] as WorkMode,
    contract: i % 2 ? "CLT" : "PJ",
    salary: hasSalary ? { text: "", min: 6000 + (i % 5) * 1000, max: 9000 + (i % 5) * 1000 } : null,
    techs: TECHS[i % TECHS.length] as string[],
    publishedAt: new Date(Date.UTC(2026, 11, 1 + (i % 14))).toISOString(),
    collectedAt: new Date(Date.UTC(2026, 11, 14)).toISOString(),
    beachCity: uf === "SC",
    relocation: city === "Curitiba",
    score: Math.max(8, 96 - i * 2),
    status: STATUSES[i % STATUSES.length] as ApplicationStatus,
    statusBy: "user" as const,
    notes: "",
    scoreReasons: [
      { label: "+30 tecnologias: Node.js, React (2 de 3 do seu perfil)", points: 30, kind: "plus" },
      { label: "+20 modo remoto aceito", points: 20, kind: "plus" },
      { label: "info: exige mudança (você aceita)", points: 0, kind: "info" },
      { label: "−60% evita: Java", points: -20, kind: "minus" },
    ],
  };
});

export const sampleProfile: Profile = {
  name: "Pessoa Exemplo",
  homeCity: "Sorocaba",
  nearbyCities: ["Votorantim", "Itu"],
  acceptsRelocation: true,
  preferredCities: ["Curitiba", "Florianópolis"],
  skills: ["php", "typescript", "node", "react"],
  avoidSkills: ["cobol"],
  keywords: ["backend", "full stack"],
  modes: ["remoto", "hibrido"],
  minSalary: 8000,
  autoSubmit: { mode: "off", domains: [], dailyLimit: 30, minScore: 60, requireReviewedCount: 3 },
};

export const sampleSources: SourceInfo[] = [
  { id: "gupy", label: "Gupy", enabled: true },
  { id: "greenhouse", label: "Greenhouse", enabled: true },
  { id: "himalayas", label: "Himalayas", enabled: true },
  { id: "remotive", label: "Remotive", enabled: false },
];

export const sampleRuns: Run[] = [
  {
    id: 3,
    startedAt: "2026-12-14T16:00:00.000Z",
    finishedAt: null,
    query: { keywords: ["node"], cities: [], remoteOnly: true, limit: 50 },
    result: null,
  },
  {
    id: 2,
    startedAt: "2026-12-14T14:00:00.000Z",
    finishedAt: "2026-12-14T14:03:10.000Z",
    query: { keywords: ["php", "laravel"], cities: ["Curitiba"], remoteOnly: false, limit: 100 },
    result: {
      perSource: {
        gupy: { found: 54 },
        greenhouse: { found: 30 },
        himalayas: { found: 0, blocked: true },
        remotive: { found: 0, error: "timeout" },
      },
      inserted: 31,
      updated: 12,
    },
  },
  {
    id: 1,
    startedAt: "2026-12-13T09:00:00.000Z",
    finishedAt: "2026-12-13T09:01:40.000Z",
    query: { keywords: ["typescript"], cities: [], remoteOnly: true, limit: 50 },
    result: { perSource: { gupy: { found: 40 } }, inserted: 40, updated: 0 },
  },
];

export const sampleLogs: LogEvent[] = [
  {
    id: 90,
    at: "2026-12-14T14:10:00.000Z",
    level: "info",
    scope: "agent",
    message: "iniciando: Leia a vaga da aba atual e salve como interesse",
  },
  {
    id: 91,
    at: "2026-12-14T14:10:03.000Z",
    level: "info",
    scope: "agent",
    message: "passo",
    data: { step: 1, prompt: 980, completion: 42 },
  },
  {
    id: 92,
    at: "2026-12-14T14:10:05.000Z",
    level: "debug",
    scope: "agent",
    message: "ferramenta",
    data: { name: "ler_pagina" },
  },
  {
    id: 93,
    at: "2026-12-14T14:10:09.000Z",
    level: "info",
    scope: "agent",
    message: "passo",
    data: { step: 2, prompt: 1240, completion: 87 },
  },
  {
    id: 94,
    at: "2026-12-14T14:10:10.000Z",
    level: "warn",
    scope: "agent",
    message: "pergunta para você: Qual é a sua pretensão salarial para esta vaga?",
  },
  {
    id: 1,
    at: "2026-12-14T14:00:00.000Z",
    level: "info",
    scope: "collect",
    message: "Coleta iniciada",
  },
  {
    id: 2,
    at: "2026-12-14T14:00:04.000Z",
    level: "debug",
    scope: "gupy",
    message: "GET portal.gupy.io/job-search?term=php",
  },
  {
    id: 3,
    at: "2026-12-14T14:01:10.000Z",
    level: "warn",
    scope: "gupy",
    message: "Resposta lenta, aplicando backoff",
  },
  {
    id: 4,
    at: "2026-12-14T14:03:10.000Z",
    level: "info",
    scope: "collect",
    message: "Coleta concluída: 84 vagas",
  },
  {
    id: 5,
    at: "2026-12-14T14:03:11.000Z",
    level: "error",
    scope: "himalayas",
    message: "HTTP 429: parando esta fonte",
  },
];
