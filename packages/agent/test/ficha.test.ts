import type { Candidate } from "@radar/contracts";
import { normalizeQuestion, tokenJaccard } from "@radar/core";
import { describe, expect, it } from "vitest";
import { runAgent } from "../src/loop.js";
import { MemoryAnswers } from "../src/memory.js";
import { buildSystemPrompt, renderCandidateSheet } from "../src/prompt.js";
import { buildRegistry } from "../src/registry.js";
import { makeDeps } from "./helpers.js";

const cand: Candidate = {
  fullName: "Fulano de Tal",
  email: "fulano@example.com",
  hasCompany: true,
  englishLevel: "avançado",
  relocation: true,
  salary: { cltRemote: 8000, pj: 9000, onsiteCapital: 9500 },
  salaryRule: "Se a vaga publicar faixa, use o topo da faixa.",
};

describe("ficha do candidato no prompt", () => {
  it("é estável: mesma ficha, mesmos bytes", () => {
    expect(buildSystemPrompt("{}", { ...cand })).toBe(buildSystemPrompt("{}", { ...cand }));
  });

  it("vem antes das regras e traz a orientação de pretensão salarial", () => {
    const p = buildSystemPrompt("{}", cand);
    expect(p.indexOf("Ficha do candidato")).toBeGreaterThan(-1);
    expect(p.indexOf("Ficha do candidato")).toBeLessThan(p.indexOf("Regras:"));
    expect(p).toContain("CLT remoto R$ 8.000");
    expect(p).toMatch(/tipo da vaga.*CLT remoto.*PJ.*híbrido.*capital.*fora da especialidade/s);
    expect(p).toContain("topo da faixa");
    expect(p).toContain("lookup_answer");
    expect(p).toMatch(/CPF, RG.*ask_user/);
    expect(renderCandidateSheet(undefined)).toBe("");
  });

  it("o prefixo enviado ao modelo não muda entre tarefas", async () => {
    const a = makeDeps([{ content: "x" }], { candidate: cand });
    const b = makeDeps([{ content: "y" }], { candidate: cand });
    await runAgent(a.deps, "tarefa 1");
    await runAgent(b.deps, "tarefa 2");
    const sys = (r: Array<Record<string, unknown>>) =>
      ((r[0]?.messages ?? []) as Array<{ content: string }>)[0]?.content;
    expect(sys(a.llm.requests)).toBe(sys(b.llm.requests));
    expect(sys(a.llm.requests)).toContain("Fulano de Tal");
  });
});

describe("normalização e busca aproximada", () => {
  it("minúsculas, sem acento nem pontuação", () => {
    expect(normalizeQuestion("  Você  possui CNPJ?! ")).toBe("voce possui cnpj");
    expect(tokenJaccard("a b c d e", "a b c d")).toBe(0.8);
  });

  it("ignora stopwords, o nome da empresa e marcadores como EMPRESA CONFIDENCIAL", async () => {
    const m = new MemoryAnswers();
    await m.set("Você trabalha atualmente nesta empresa?", "Não");
    expect(await m.get("Você trabalha na empresa EMPRESA CONFIDENCIAL?")).toBe("Não");
    expect(await m.get("Você trabalha na empresa Acme?", { company: "Acme" })).toBe("Não");
    expect(await m.get("Você já foi demitido da empresa?")).toBeUndefined();
    expect(await m.get("Você possui CNPJ?")).toBeUndefined();
  });

  it("não confunde tecnologias, números nem negações", async () => {
    const m = new MemoryAnswers();
    await m.set('Você tem experiência com "Python" em projetos de produção?', "Sim");
    expect(await m.get('Você tem experiência com "Java" em projetos de produção?')).toBeUndefined();
    await m.set("Você tem experiência com React Native em projetos de produção?", "Sim");
    expect(await m.get("Você tem experiência com Vue em projetos de produção?")).toBeUndefined();
    await m.set("Você tem 5 anos de experiência com sistemas web em produção?", "Sim");
    expect(
      await m.get("Você tem 3 anos de experiência com sistemas web em produção?"),
    ).toBeUndefined();
    await m.set("Você tem disponibilidade para trabalhar presencialmente?", "Sim");
    expect(
      await m.get("Você não tem disponibilidade para trabalhar presencialmente?"),
    ).toBeUndefined();
  });

  it("perguntas curtas exigem quase igualdade (0,85)", async () => {
    const m = new MemoryAnswers();
    await m.set("Qual seu nível de inglês?", "avançado");
    expect(await m.get("Qual seu nível de inglês atual?")).toBe("avançado");
    expect(await m.get("Qual seu nível de inglês escrito?")).toBeUndefined();
  });

  it("MemoryAnswers: exata e aproximada", async () => {
    const m = new MemoryAnswers();
    await m.set("Qual sua pretensão salarial mensal?", "9000");
    expect(await m.get("qual sua PRETENSAO salarial mensal")).toBe("9000");
    expect(
      await m.get("Qual sua pretensão salarial mensal para vaga internacional?"),
    ).toBeUndefined();
    expect(await m.get("Qual a cor do céu?")).toBeUndefined();
  });
});

describe("lookup_answer", () => {
  const find = (deps: Parameters<typeof buildRegistry>[0]) =>
    buildRegistry(deps).find((t) => t.name === "lookup_answer");

  it("memória primeiro, depois ficha, senão ask_user", async () => {
    const answers = new MemoryAnswers();
    await answers.set("Como conheceu a vaga?", "LinkedIn");
    const t = find({ ...makeDeps([]).deps, answers, candidate: cand });
    expect(await t?.handler({ question: "Como conheceu a vaga?" })).toBe("LinkedIn");
    expect(await t?.handler({ question: "Você possui CNPJ?" })).toBe("Sim");
    expect(await t?.handler({ question: "Nível de inglês" })).toBe("avançado");
    expect(await t?.handler({ question: "Pretensão salarial" })).toContain("PJ: 9000");
    expect(await t?.handler({ question: "Qual seu CPF?" })).toBe("não sei, use ask_user");
    expect(await t?.handler({ question: "Nível de espanhol" })).toBe("não sei, use ask_user");
  });

  it("aceita ficha lazy (função)", async () => {
    const t = find({ ...makeDeps([]).deps, candidate: async () => cand });
    expect(await t?.handler({ question: "E-mail" })).toBe("fulano@example.com");
  });
});
