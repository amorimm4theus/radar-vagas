// Regras compartilhadas do envio: botões, domínios elegíveis/proibidos e portão do modo volume.
import { describe, expect, it } from "vitest";
import {
  AUTO_SUBMIT_ATS,
  eligibleAtsDomain,
  isEntryButton,
  isFinalSubmit,
  isNeverAutoSubmit,
  SIMILAR_MARK,
  volumeGate,
} from "../src/index.js";

describe("domínios do envio automático", () => {
  it("nunca libera LinkedIn, Indeed e Catho", () => {
    for (const u of [
      "https://www.linkedin.com/jobs/1",
      "https://br.indeed.com/x",
      "https://www.catho.com.br/vagas",
      "linkedin.com",
      "https://www.linkedin.com./jobs/1",
      "",
    ]) {
      expect(isNeverAutoSubmit(u), u).toBe(true);
      expect(eligibleAtsDomain(u), u).toBeNull();
    }
  });

  it("casa ATS por sufixo", () => {
    expect(eligibleAtsDomain("https://acme.gupy.io/x")).toBe("gupy.io");
    expect(eligibleAtsDomain("boards.greenhouse.io")).toBe("greenhouse.io");
    expect(eligibleAtsDomain("jobs.lever.co")).toBe("lever.co");
    expect(AUTO_SUBMIT_ATS).toHaveLength(7);
  });

  it("rejeita imitações", () => {
    for (const bad of [
      "https://gupy.io.evil.com/x",
      "https://evilgupy.io/x",
      "notgupy.io",
      "https://evil.com/gupy.io",
      "https://gupy.io@evil.com/",
      "evil.com@gupy.io",
      "https://exemplo.com.br",
      "https://linkedin.com.gupy.io.evil.com",
    ])
      expect(eligibleAtsDomain(bad), bad).toBeNull();
  });
});

describe("isEntryButton: botão que só avança", () => {
  it("libera só a entrada em ATS conhecido e a etapa por site", () => {
    const table: Array<[string, string | undefined, boolean]> = [
      ["Candidatar-se", "https://2024conf.gupy.io/job/x", true],
      ["Candidatar-se", "empresa.gupy.io", true],
      ["Apply for this job", "https://jobs.lever.co/acme/1", true],
      ["Candidatar-se", "https://www.catho.com.br/vagas/x", false],
      ["Candidatar-se", "https://www.linkedin.com/jobs/view/1", false],
      ["Candidatar-se", "https://gupy.io.evil.com/x", false],
      ["Candidatar-se", "https://site-desconhecido.com/x", false],
      ["Candidatar-se", undefined, false],
      ["Enviar candidatura", "https://2024conf.gupy.io/job/x", false],
      ["Finalizar candidatura", "https://2024conf.gupy.io/job/x", false],
      // etapa por site: na Gupy avança, na Sólides ENVIA
      ["Salvar e continuar", "https://x.gupy.io/candidates/applications/1", true],
      ["Salvar e continuar", "x.gupy.io", true],
      ["Salvar e continuar", "https://perfil.vagas.solides.com.br/curriculo", false],
      ["Enviar candidatura", "https://x.gupy.io/candidates/applications/1", false],
    ];
    for (const [label, url, expected] of table)
      expect(isEntryButton(label, url), `${label} em ${url}`).toBe(expected);
  });
});

describe("isFinalSubmit: clique que enviaria", () => {
  const gupy = "https://x.gupy.io/a";
  it("bloqueia envio final e libera etapas; sem nome só bloqueia se pedido", () => {
    const table: Array<[string, string, boolean, boolean]> = [
      ["Enviar candidatura", gupy, false, true],
      ["Candidatar-se", "https://www.catho.com.br/x", false, true],
      ["Apply now", "https://www.linkedin.com/x", false, true],
      ["Finalizar", gupy, false, true],
      ["Salvar", gupy, false, true],
      ["Candidatura simplificada", gupy, false, true],
      ["Salvar e continuar", "https://perfil.vagas.solides.com.br/c", false, true],
      ["Candidatar-se", gupy, false, false],
      ["Salvar e continuar", gupy, false, false],
      ["Continuar", gupy, false, false],
      ["Próximo", gupy, false, false],
      ["Next", gupy, false, false],
      ["Avançar", gupy, false, false],
      ["", gupy, true, true],
      ["  ", gupy, true, true],
      ["", gupy, false, false],
    ];
    for (const [label, url, unnamed, expected] of table)
      expect(isFinalSubmit(label, url, unnamed), `${label} em ${url}`).toBe(expected);
  });
});

describe("volumeGate", () => {
  const job = { score: 80, status: "nova" };
  it("exige nota, status nova/interesse e vaga sem aviso de parecida", () => {
    const table: Array<[string, Parameters<typeof volumeGate>[0], boolean]> = [
      ["nota suficiente e nova", job, true],
      ["interesse passa", { ...job, status: "interesse" }, true],
      ["nota exata do mínimo", { ...job, score: 60 }, true],
      ["nota abaixo", { ...job, score: 59 }, false],
      ["já enviada", { ...job, status: "enviada" }, false],
      ["descartada", { ...job, status: "descartada" }, false],
      ["parecida", { ...job, notes: `x ${SIMILAR_MARK}` }, false],
      ["vaga não salva", null, false],
      ["vaga indefinida", undefined, false],
    ];
    for (const [name, j, ok] of table) expect(volumeGate(j, 60).ok, name).toBe(ok);
  });
});
