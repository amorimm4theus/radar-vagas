import { type Job, Profile } from "@radar/contracts";
import { describe, expect, it } from "vitest";
import {
  dedupe,
  enrichJob,
  explainScore,
  extractMode,
  extractSalary,
  extractTechs,
  extractUf,
  isBeachCity,
  isSameJob,
  needsRelocation,
  scoreJob,
  similarity,
} from "../src/index.js";

describe("extractSalary", () => {
  it("lê faixa em reais", () => {
    expect(extractSalary("Salário: R$ 7.000,00 a R$ 9.500,00 PJ")).toEqual({
      text: "R$ 7.000,00 a R$ 9.500,00",
      min: 7000,
      max: 9500,
    });
  });
  it("lê notação k", () => {
    expect(extractSalary("Faixa 8k - 10k")?.max).toBe(10000);
  });
  it("ignora valor de benefício", () => {
    expect(extractSalary("Vale refeição de R$ 1.800,00 por mês")).toBeNull();
  });
  it("ignora 'a combinar' e valores implausíveis", () => {
    expect(extractSalary("Salário a combinar")).toBeNull();
    expect(extractSalary("R$ 900.000,00")).toBeNull();
  });
});

describe("extractTechs", () => {
  it("separa React de React Native e Java de JavaScript", () => {
    expect(extractTechs("Dev React e Node.js com JavaScript")).toEqual([
      "Node.js",
      "React",
      "JavaScript",
    ]);
    expect(extractTechs("Mobile React Native")).toEqual(["React Native"]);
  });
});

describe("localização", () => {
  it("extrai UF por sigla e por capital", () => {
    expect(extractUf("Curitiba - PR")).toBe("PR");
    expect(extractUf("Belo Horizonte")).toBe("MG");
    expect(extractUf("Remoto")).toBeNull();
  });
  it("detecta modo", () => {
    expect(extractMode("Modelo híbrido, 2x por semana")).toBe("hibrido");
    expect(extractMode("100% remoto")).toBe("remoto");
    expect(extractMode("Presencial em BH")).toBe("presencial");
  });
  it("praia sem falso positivo de Porto Alegre", () => {
    expect(isBeachCity("Florianópolis - SC")).toBe(true);
    expect(isBeachCity("Porto Alegre - RS")).toBe(false);
  });
  it("mudança quando presencial fora das cidades próximas", () => {
    const near = ["Tatuí", "Sorocaba"];
    expect(needsRelocation("presencial", "Curitiba - PR", near)).toBe(true);
    expect(needsRelocation("hibrido", "Sorocaba - SP", near)).toBe(false);
    expect(needsRelocation("remoto", "Curitiba", near)).toBe(false);
    expect(needsRelocation("remoto", "", near, "oferecemos relocation")).toBe(true);
  });
});

describe("dedupe", () => {
  it("une vagas iguais com títulos levemente diferentes", () => {
    expect(
      similarity("Desenvolvedor Full Stack Pleno", "Pessoa Desenvolvedora Full Stack Pleno"),
    ).toBeGreaterThan(0.5);
    const out = dedupe([
      { company: "VERO", title: "Desenvolvedor Full Stack Pleno", url: "a" },
      { company: "Vero S.A.", title: "Desenvolvedor(a) Full Stack Pleno", url: "b" },
      { company: "VERO", title: "Analista de Dados", url: "c" },
    ]);
    expect(out.map((o) => o.url)).toEqual(["a", "c"]);
  });
});

const profile = Profile.parse({
  homeCity: "Tatuí",
  nearbyCities: ["Sorocaba"],
  acceptsRelocation: true,
  preferredCities: ["Curitiba"],
  skills: ["Node.js", "React", "TypeScript", "PHP", "Laravel"],
  avoidSkills: ["Java"],
  keywords: ["full stack"],
  modes: ["remoto", "hibrido"],
  minSalary: 8000,
});

describe("score e enrich", () => {
  it("pontua alto vaga aderente e baixo vaga fora do stack", () => {
    const good = enrichJob(
      {
        id: "1",
        source: "gupy",
        sourceId: "1",
        url: "https://x.gupy.io/jobs/1",
        title: "Desenvolvedor Full Stack Node.js React",
        company: "Prophix",
        description: "Híbrido em Curitiba. TypeScript. Salário R$ 9.000 a R$ 11.000",
        city: "Curitiba",
        collectedAt: "2026-12-15T00:00:00Z",
      },
      profile,
    );
    expect(good.uf).toBe("PR");
    expect(good.mode).toBe("hibrido");
    expect(good.relocation).toBe(true);
    expect(good.salary?.max).toBe(11000);
    expect(good.score).toBeGreaterThanOrEqual(80);

    const bad = scoreJob(
      { ...good, techs: ["Java"], title: "Dev Java", description: "", city: "Recife" },
      profile,
    );
    expect(bad).toBeLessThan(30);
  });
});

describe("explainScore", () => {
  const p = Profile.parse({
    skills: ["node.js", "react", "typescript"],
    avoidSkills: ["java"],
    keywords: ["full stack"],
    modes: ["remoto"],
    preferredCities: ["Curitiba"],
    minSalary: 8000,
    acceptsRelocation: true,
  });
  const base: Pick<
    Job,
    "title" | "description" | "techs" | "mode" | "salary" | "city" | "relocation"
  > = {
    title: "Dev Full Stack",
    description: "",
    techs: ["Node.js", "React"],
    mode: "remoto" as const,
    salary: { text: "", min: 9000, max: 10000 },
    city: "Curitiba",
    relocation: false,
  };
  const labels = (j: typeof base, prof = p) => explainScore(j, prof).reasons.map((r) => r.label);

  it("soma dos pontos bate com scoreJob e a nota", () => {
    const fixtures = [
      base,
      { ...base, salary: null, city: "Recife" },
      { ...base, techs: ["Java"], mode: "presencial" as const },
      { ...base, techs: ["Java", "React"], relocation: true },
      { ...base, techs: [], mode: "desconhecido" as const },
    ];
    for (const j of fixtures) {
      const e = explainScore(j, p);
      expect(e.score).toBe(scoreJob(j, p));
      expect(e.reasons.reduce((a, r) => a + r.points, 0)).toBe(e.score);
    }
  });

  it("descreve cada parcela em pt-BR", () => {
    const l = labels(base);
    expect(l).toContain("+45 tecnologias: Node.js, React (2 de 2 do seu perfil)");
    expect(l).toContain("+15 palavras-chave: full stack");
    expect(l).toContain("+20 modo remoto aceito");
    expect(l).toContain("+10 salário ≥ sua pretensão");
    expect(l).toContain("+10 cidade preferida: Curitiba");
  });

  it("uma única tecnologia em comum não vale os 45 pontos inteiros", () => {
    expect(labels({ ...base, techs: ["Node.js"] })).toContain(
      "+23 tecnologias: Node.js (1 de 2 do seu perfil)",
    );
  });

  it("título que não é de desenvolvimento perde 60% (ex.: Analista de Compliance)", () => {
    const e = explainScore({ ...base, title: "Analista de Integridade Pleno | Compliance" }, p);
    const penalty = e.reasons.at(-1);
    expect(penalty?.label).toBe("\u221260% título não parece vaga de desenvolvimento");
    expect(e.score).toBe(Math.round((e.score - (penalty?.points ?? 0)) * 0.4));
    for (const t of [
      "Tech Lead Full Stack",
      "Engenheiro de Software Sênior",
      "Back-end PHP Sênior",
    ]) {
      const labelsOf = explainScore({ ...base, title: t }, p).reasons.map((r) => r.label);
      expect(
        labelsOf.some((l) => l.includes("não parece vaga")),
        t,
      ).toBe(false);
    }
  });

  it("salário ausente ou abaixo", () => {
    expect(labels({ ...base, salary: null })).toContain("+5 sem salário informado");
    expect(labels({ ...base, salary: { text: "", min: 1, max: 2 } })).toContain(
      "+2 salário abaixo da sua pretensão",
    );
  });

  it("evita tecnologia: penalidade de 60%", () => {
    const e = explainScore({ ...base, techs: ["Java"] }, p);
    const r = e.reasons.find((x) => x.kind === "minus" && x.label.startsWith("\u221260%"));
    expect(r?.label).toBe("\u221260% evita: Java");
    expect(r?.points).toBeLessThan(0);
  });

  it("mudança vira info quando aceita e minus quando não", () => {
    const e = explainScore({ ...base, relocation: true }, p);
    expect(e.reasons).toContainEqual({
      label: "info: exige mudança (você aceita)",
      points: 0,
      kind: "info",
    });
    const n = explainScore({ ...base, relocation: true }, { ...p, acceptsRelocation: false });
    expect(n.reasons.find((r) => r.label.includes("não aceita"))?.kind).toBe("minus");
  });

  it("enrichJob preenche scoreReasons e linhas antigas continuam válidas", async () => {
    const { Job } = await import("@radar/contracts");
    const old = Job.parse({
      id: "1",
      source: "x",
      sourceId: "1",
      url: "https://x.test/1",
      title: "t",
      company: "c",
      collectedAt: "2026-12-15T00:00:00Z",
    });
    expect(old.scoreReasons).toEqual([]);
    const j = enrichJob({ ...old, title: "Dev Node.js React", city: "Curitiba" }, p);
    expect(j.scoreReasons.length).toBeGreaterThan(0);
  });
});

describe("dedupe não junta vagas diferentes", () => {
  it("nível diferente (Pleno x Sênior) não é a mesma vaga", () => {
    expect(
      isSameJob(
        { company: "VERO BY ORIGO", title: "Desenvolvedor Full Stack Pleno", url: "a" },
        { company: "VERO BY ORIGO", title: "Desenvolvedor Full Stack Sênior", url: "b" },
      ),
    ).toBe(false);
  });
  it("códigos de requisição diferentes não são a mesma vaga", () => {
    expect(
      isSameJob(
        { company: "MTP", title: "12888211 - Desenvolvedor Full Stack Pleno", url: "a" },
        { company: "MTP", title: "12888219 - Desenvolvedor Full Stack Pleno", url: "b" },
      ),
    ).toBe(false);
  });
  it("mesma fonte com ids diferentes nunca é duplicata", () => {
    expect(
      isSameJob(
        {
          company: "Stefanini Group",
          title: "DESENVOLVEDOR FULL STACK SR",
          url: "a",
          source: "gupy",
          sourceId: "1",
        },
        {
          company: "Stefanini Group",
          title: "DESENVOLVEDOR FULL STACK SR (1)",
          url: "b",
          source: "gupy",
          sourceId: "2",
        },
      ),
    ).toBe(false);
  });
  it("fontes diferentes com mesmo título e nível continuam unidas", () => {
    expect(
      isSameJob(
        {
          company: "VERO",
          title: "Desenvolvedor Full Stack Sênior",
          url: "a",
          source: "gupy",
          sourceId: "1",
        },
        {
          company: "Vero S.A.",
          title: "Desenvolvedor(a) Full Stack Sênior",
          url: "b",
          source: "linkedin",
          sourceId: "9",
        },
      ),
    ).toBe(true);
  });
});

describe("tecnologia evitada no título", () => {
  it("Java/React com Java no título é penalizada mesmo tendo React", () => {
    const p = Profile.parse({
      skills: ["React", "Node.js"],
      avoidSkills: ["Java", ".NET / C#"],
      modes: ["remoto"],
    });
    const base = {
      title: "DESENVOLVEDOR FULLSTACK SR - JAVA/REACT",
      description: "",
      techs: ["React", "Java"],
      mode: "remoto" as const,
      salary: null,
      city: null,
      relocation: false,
    };
    const s = explainScore(base, p);
    expect(s.score).toBeLessThan(40);
    expect(s.reasons.some((r) => r.label.includes("Java"))).toBe(true);
    const ok = explainScore(
      {
        ...base,
        title: "Desenvolvedor Fullstack (Node/React)",
        techs: ["React", "Node.js", "Java"],
      },
      p,
    );
    expect(ok.score).toBeGreaterThan(s.score);
  });
});

describe("findSimilarApplied", () => {
  it("reconhece candidatura registrada com nomes diferentes", async () => {
    const { findSimilarApplied } = await import("../src/index.js");
    const applied = [
      {
        company: "ALLSTRATEGY / Prophix",
        title: "Desenvolvedor Full Stack Sr. II (híbrido Curitiba)",
        url: "x",
      },
    ];
    expect(
      findSimilarApplied(
        {
          company: "Prophix Latam",
          title: "Desenvolvedor de Software Full Stack Sr. II",
          url: "y",
        },
        applied,
      ),
    ).toBeDefined();
    expect(
      findSimilarApplied(
        { company: "Prophix Latam", title: "Analista de Dados Pleno", url: "z" },
        applied,
      ),
    ).toBeUndefined();
    expect(
      findSimilarApplied(
        { company: "Outra Empresa Brasil", title: "Desenvolvedor Full Stack Sr. II", url: "w" },
        applied,
      ),
    ).toBeUndefined();
  });
});
