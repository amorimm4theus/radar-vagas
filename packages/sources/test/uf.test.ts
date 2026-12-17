import { describe, expect, it } from "vitest";
import { prettyCompany } from "../src/text.js";
import { toUf, ufFromLocation } from "../src/uf.js";

describe("UF e nomes", () => {
  it("ufFromLocation percorre as partes da localização", () => {
    expect(ufFromLocation("Campinas, SP, Brazil")).toBe("SP");
    expect(ufFromLocation("Curitiba, Brazil")).toBe("PR");
    expect(ufFromLocation("Remote, United Kingdom")).toBeNull();
    expect(ufFromLocation(undefined)).toBeNull();
  });
  it("toUf aceita nome, sigla e capital", () => {
    expect(toUf("Minas Gerais")).toBe("MG");
    expect(toUf("rj")).toBe("RJ");
  });
  it("prettyCompany troca hífen e capitaliza", () => {
    expect(prettyCompany("acme-corp")).toBe("Acme Corp");
  });
});
