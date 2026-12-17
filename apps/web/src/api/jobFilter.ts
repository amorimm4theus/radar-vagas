// Converte o filtro de vagas de/para a query string da URL.
import { ApplicationStatus, WorkMode } from "@radar/contracts";
import type { JobFilter } from "@radar/core";

export const DEFAULT_PAGE_SIZE = 25;

const SORTS = ["score", "salary", "date", "company"] as const;

const csv = (values: readonly string[] | undefined): string | null =>
  values && values.length > 0 ? values.join(",") : null;

/** Serializa o filtro com os mesmos nomes da API (usado na URL do portal e na query de /api/jobs). */
export function serializeJobFilter(filter: JobFilter): URLSearchParams {
  const p = new URLSearchParams();
  const set = (key: string, value: string | null | undefined) => {
    if (value !== null && value !== undefined && value !== "") p.set(key, value);
  };
  set("text", filter.text?.trim());
  set("status", csv(filter.status));
  set("modes", csv(filter.modes));
  set("uf", filter.uf);
  set("techs", csv(filter.techs));
  set("source", filter.source);
  if (filter.withSalary !== undefined) set("withSalary", String(filter.withSalary));
  if (filter.minSalary !== undefined && filter.minSalary > 0)
    set("minSalary", String(filter.minSalary));
  if (filter.relocation) set("relocation", "true");
  if (filter.beachCity) set("beachCity", "true");
  set("sort", filter.sort);
  if (filter.offset !== undefined && filter.offset > 0) set("offset", String(filter.offset));
  return p;
}

const splitCsv = (value: string | null): string[] =>
  value
    ? value
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

function parseNumber(value: string | null): number | undefined {
  if (value === null || value.trim() === "") return undefined;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

/** Inverso de {@link serializeJobFilter}; ignora valores inválidos. */
export function parseJobFilter(p: URLSearchParams): JobFilter {
  const filter: JobFilter = {};
  const text = p.get("text")?.trim();
  if (text) filter.text = text;

  const status = splitCsv(p.get("status")).flatMap((s) => {
    const r = ApplicationStatus.safeParse(s);
    return r.success ? [r.data] : [];
  });
  if (status.length) filter.status = status;

  const modes = splitCsv(p.get("modes")).flatMap((s) => {
    const r = WorkMode.safeParse(s);
    return r.success ? [r.data] : [];
  });
  if (modes.length) filter.modes = modes;

  const uf = p.get("uf");
  if (uf) filter.uf = uf;
  const techs = splitCsv(p.get("techs"));
  if (techs.length) filter.techs = techs;
  const source = p.get("source");
  if (source) filter.source = source;

  const withSalary = p.get("withSalary");
  if (withSalary === "true") filter.withSalary = true;
  if (withSalary === "false") filter.withSalary = false;

  const minSalary = parseNumber(p.get("minSalary"));
  if (minSalary !== undefined && minSalary > 0) filter.minSalary = minSalary;
  if (p.get("relocation") === "true") filter.relocation = true;
  if (p.get("beachCity") === "true") filter.beachCity = true;

  const sort = SORTS.find((s) => s === p.get("sort"));
  if (sort) filter.sort = sort;

  const offset = parseNumber(p.get("offset"));
  if (offset !== undefined && offset > 0) filter.offset = Math.floor(offset);
  return filter;
}
