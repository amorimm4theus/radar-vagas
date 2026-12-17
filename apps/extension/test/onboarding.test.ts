import { describe, expect, it } from "vitest";
import { buildOnboarding, onboardingDone, profileReady } from "../lib/onboarding";

const base = "http://127.0.0.1:4319";
const ready = {
  online: true,
  paired: true,
  agent: { configured: true, model: "gpt-x" },
  profile: { homeCity: "Sorocaba", skills: ["php"] },
  base,
};
const states = (i: Parameters<typeof buildOnboarding>[0]) => buildOnboarding(i).map((s) => s.state);

describe("onboarding", () => {
  it("tudo pronto", () => {
    expect(onboardingDone(buildOnboarding(ready))).toBe(true);
    expect(buildOnboarding(ready)[2]?.label).toContain("gpt-x");
  });
  it("checando: tudo carregando exceto pareamento", () => {
    expect(states({ ...ready, online: null, agent: null, profile: null })).toEqual([
      "loading",
      "ok",
      "loading",
      "loading",
    ]);
  });
  it("servidor fora: dependentes pendentes", () => {
    expect(states({ ...ready, online: false, agent: null, profile: null })).toEqual([
      "pending",
      "ok",
      "pending",
      "pending",
    ]);
  });
  it("IA sem configurar e perfil vazio", () => {
    const s = buildOnboarding({
      ...ready,
      agent: { configured: false, model: null },
      profile: { homeCity: "", skills: [] },
    });
    expect(s.map((x) => x.state)).toEqual(["ok", "ok", "pending", "pending"]);
    expect(s[3]?.href).toBe(`${base}/perfil`);
    expect(onboardingDone(s)).toBe(false);
  });
  it("profileReady exige cidade e skills", () => {
    expect(profileReady({ homeCity: "X", skills: [] })).toBe(false);
    expect(profileReady({ homeCity: " ", skills: ["a"] })).toBe(false);
    expect(profileReady(null)).toBe(false);
    expect(profileReady({ homeCity: "X", skills: ["a"] })).toBe(true);
  });
});
