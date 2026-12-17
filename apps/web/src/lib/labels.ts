// Rótulos e formatadores de texto exibidos na interface.
import type { ApplicationStatus, Job, WorkMode } from "@radar/contracts";

export const STATUS_LABEL: Record<ApplicationStatus, string> = {
  nova: "Nova",
  interesse: "Interesse",
  pendente: "Pendente",
  enviada: "Enviada",
  processo: "Em processo",
  entrevista: "Entrevista",
  oferta: "Oferta",
  eliminada: "Eliminada",
  descartada: "Descartada",
};

export const STATUS_COLOR: Record<ApplicationStatus, string> = {
  nova: "gray",
  interesse: "accent",
  pendente: "yellow",
  enviada: "cyan",
  processo: "violet",
  entrevista: "orange",
  oferta: "green",
  eliminada: "red",
  descartada: "gray",
};

export const ALL_STATUSES = Object.keys(STATUS_LABEL) as ApplicationStatus[];

export const MODE_LABEL: Record<WorkMode, string> = {
  remoto: "Remoto",
  hibrido: "Híbrido",
  presencial: "Presencial",
  desconhecido: "Não informado",
};

export const FILTERABLE_MODES: WorkMode[] = ["remoto", "hibrido", "presencial"];

export function scoreColor(score: number): string {
  if (score >= 75) return "green";
  if (score >= 50) return "yellow";
  if (score >= 25) return "orange";
  return "gray";
}

export function formatLocation(job: Pick<Job, "city" | "uf" | "country">): string {
  const parts = [job.city, job.uf].filter(Boolean);
  return parts.length ? parts.join(" - ") : job.country;
}

const brl = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  maximumFractionDigits: 0,
});

export function formatSalary(salary: Job["salary"]): string | null {
  if (!salary) return null;
  const { min, max, text } = salary;
  if (min && max) return min === max ? brl.format(min) : `${brl.format(min)} – ${brl.format(max)}`;
  if (min) return `a partir de ${brl.format(min)}`;
  if (max) return `até ${brl.format(max)}`;
  return text || null;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}
