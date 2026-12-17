import { describe, expect, it } from "vitest";
import { DEFAULT_PAGE_SIZE, parseJobFilter, serializeJobFilter } from "./jobFilter";

describe("serializeJobFilter", () => {
  it("omite valores vazios", () => {
    expect(serializeJobFilter({}).toString()).toBe("");
    expect(serializeJobFilter({ text: "", status: [], techs: [] }).toString()).toBe("");
  });

  it("serializa listas como csv e booleanos como texto", () => {
    const p = serializeJobFilter({
      text: "dev php",
      status: ["nova", "enviada"],
      modes: ["remoto", "hibrido"],
      techs: ["php", "react"],
      withSalary: false,
      relocation: true,
      minSalary: 8000,
      sort: "salary",
      offset: 50,
    });
    expect(p.get("text")).toBe("dev php");
    expect(p.get("status")).toBe("nova,enviada");
    expect(p.get("modes")).toBe("remoto,hibrido");
    expect(p.get("techs")).toBe("php,react");
    expect(p.get("withSalary")).toBe("false");
    expect(p.get("relocation")).toBe("true");
    expect(p.get("minSalary")).toBe("8000");
    expect(p.get("sort")).toBe("salary");
    expect(p.get("offset")).toBe("50");
  });

  it("não serializa offset 0 nem flags falsas", () => {
    const p = serializeJobFilter({ offset: 0, relocation: false, beachCity: false });
    expect(p.toString()).toBe("");
  });
});

describe("parseJobFilter", () => {
  it("é o inverso de serializeJobFilter", () => {
    const filter = {
      text: "backend",
      status: ["nova" as const],
      modes: ["remoto" as const],
      uf: "SP",
      techs: ["node"],
      source: "gupy",
      withSalary: true,
      minSalary: 5000,
      relocation: true,
      beachCity: true,
      sort: "date" as const,
      offset: 25,
    };
    expect(parseJobFilter(serializeJobFilter(filter))).toEqual(filter);
  });

  it("ignora valores inválidos", () => {
    const p = new URLSearchParams("status=nova,xxx&modes=foo&sort=bar&minSalary=abc&offset=-3");
    expect(parseJobFilter(p)).toEqual({ status: ["nova"] });
  });

  it("DEFAULT_PAGE_SIZE é positivo", () => {
    expect(DEFAULT_PAGE_SIZE).toBeGreaterThan(0);
  });
});
