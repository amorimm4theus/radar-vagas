import { describe, expect, it } from "vitest";
import { toIso, workModeOf } from "../src/text.js";

describe("toIso (data de publicação de qualquer fonte)", () => {
  it.each([
    ["epoch em segundos", 1_765_800_000, "2025-12-15T12:00:00.000Z"],
    ["epoch em ms", 1_765_800_000_000, "2025-12-15T12:00:00.000Z"],
    ["epoch como texto", "1765800000", "2025-12-15T12:00:00.000Z"],
    ["ISO com Z", "2026-12-15T10:00:00.000Z", "2026-12-15T10:00:00.000Z"],
    ["ISO com fuso", "2026-12-15T10:00:00-03:00", "2026-12-15T13:00:00.000Z"],
    ["sem fuso vira UTC", "2026-12-15T10:00:00", "2026-12-15T10:00:00.000Z"],
    ["data e hora com espaço", "2026-12-15 10:00:00", "2026-12-15T10:00:00.000Z"],
    ["só a data", "2026-12-15", "2026-12-15T00:00:00.000Z"],
  ])("%s", (_nome, entrada, esperado) => {
    expect(toIso(entrada)).toBe(esperado);
  });

  it.each([[null], [undefined], [""], ["ontem"], [{}]])("%j vira null", (entrada) => {
    expect(toIso(entrada)).toBeNull();
  });
});

describe("workModeOf", () => {
  it.each([
    ["remote", "remoto"],
    ["Hybrid", "hibrido"],
    ["on-site", "presencial"],
    ["onsite", "presencial"],
    ["outro", "desconhecido"],
    [undefined, "desconhecido"],
  ])("%s -> %s", (entrada, esperado) => {
    expect(workModeOf(entrada)).toBe(esperado);
  });
});
