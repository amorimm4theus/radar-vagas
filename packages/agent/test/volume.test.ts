import { type Job, SIMILAR_MARK, volumeGate } from "@radar/contracts";
import type { BrowserDriver, PageElement } from "@radar/core";
import { describe, expect, it } from "vitest";
import { buildSystemPrompt, PRESENTATION_RULES } from "../src/prompt.js";
import { buildRegistry } from "../src/registry.js";
import type { AutoSubmitPort } from "../src/types.js";
import { fakeBrowser, fakeJobs, makeDeps } from "./helpers.js";

const URL_OK = "https://acme.gupy.io/jobs/1/apply";
const FORM: PageElement[] = [
  { ref: "e1", role: "textbox", name: "Nome", value: "Ana", required: true },
  { ref: "e2", role: "button", name: "Enviar candidatura" },
];

function submitSetup(
  job: Partial<Job> | null,
  gate: AutoSubmitPort["gateJob"],
  opts: { url?: string; jobId?: string } = {},
) {
  const tabUrl = opts.url ?? URL_OK;
  const calls: string[] = [];
  const updates: Array<[string, string, string | undefined, string | undefined]> = [];
  const browser = fakeBrowser({
    listTabs: async () => [{ tabId: 1, url: tabUrl, title: "V" }],
    snapshot: async (tabId) => ({
      tabId,
      url: tabUrl,
      title: "V",
      text: "t",
      elements: FORM,
      truncated: false,
    }),
    submitFinal: async (_t, r, _d, jobId) => {
      calls.push(`submitFinal ${r}${jobId ? ` ${jobId}` : ""}`);
    },
  } as Partial<BrowserDriver>);
  const jobs = {
    ...fakeJobs(),
    all: async () =>
      job ? [{ id: "j1", title: "Dev", url: "https://acme.gupy.io/jobs/1", ...job } as Job] : [],
    updateStatus: async (id: string, s: string, n?: string, by?: string) => {
      updates.push([id, s, n, by]);
      return null;
    },
  };
  const port: AutoSubmitPort = {
    check: async () => ({ ok: true }),
    reserve: async () => ({ ok: true }),
    release: async () => {},
    record: async () => {},
    ...(gate ? { gateJob: gate } : {}),
  };
  const tools = buildRegistry({
    ...makeDeps([]).deps,
    browser,
    jobs,
    autoSubmit: port,
    ...(opts.jobId ? { jobId: opts.jobId } : {}),
  });
  const tool = (n: string) => tools.find((t) => t.name === n);
  return { calls, updates, tool };
}

const gateWith =
  (min: number): AutoSubmitPort["gateJob"] =>
  async (j) =>
    volumeGate(j, min);

describe("submit_application no modo volume", () => {
  it("envia vaga com nota suficiente e marca como enviada por 'auto'", async () => {
    const s = submitSetup({ score: 75, status: "nova", notes: "" }, gateWith(60));
    await s.tool("snapshot")?.handler({ tabId: 1 });
    const r = await s.tool("submit_application")?.handler({ tabId: 1, ref: "e2" });
    expect(r).toContain("ok");
    expect(s.calls).toEqual(["submitFinal e2"]);
    expect(s.updates[0]?.[1]).toBe("enviada");
    expect(s.updates[0]?.[3]).toBe("auto");
  });

  it("recusa nota baixa, parecida, status errado e vaga desconhecida", async () => {
    const cases: Array<[Partial<Job> | null, string]> = [
      [{ score: 40, status: "nova" }, "nota 40"],
      [{ score: 90, status: "nova", notes: `⚠ ${SIMILAR_MARK} (enviada)` }, "parecida"],
      [{ score: 90, status: "descartada" }, "status descartada"],
      [null, "não está salva"],
    ];
    for (const [job, why] of cases) {
      const s = submitSetup(job, gateWith(60));
      await s.tool("snapshot")?.handler({ tabId: 1 });
      const r = await s.tool("submit_application")?.handler({ tabId: 1, ref: "e2" });
      expect(r, why).toContain("recusado");
      expect(r, why).toContain(why);
      expect(s.calls).toEqual([]);
    }
  });

  it("sem gateJob (modo por site) não restringe por vaga", async () => {
    const s = submitSetup(null, undefined);
    await s.tool("snapshot")?.handler({ tabId: 1 });
    expect(await s.tool("submit_application")?.handler({ tabId: 1, ref: "e2" })).toContain("ok");
  });
});

describe("submit_application com jobId da execução", () => {
  const APPLY = "https://acme.gupy.io/candidates/applications/785/steps/44/curriculum";
  const run = async (job: Partial<Job>, jobId = "j1") => {
    const s = submitSetup(job, gateWith(60), { url: APPLY, jobId });
    await s.tool("snapshot")?.handler({ tabId: 1 });
    const r = await s.tool("submit_application")?.handler({ tabId: 1, ref: "e2" });
    return { s, r };
  };
  it("envia pela vaga do jobId mesmo com a URL de candidatura sem o id", async () => {
    const { s, r } = await run({ score: 75, status: "nova" });
    expect(r).toContain("ok");
    expect(s.calls).toEqual(["submitFinal e2 j1"]);
    expect(s.updates[0]?.[0]).toBe("j1");
  });
  it("recusa se a vaga do jobId é de outro domínio", async () => {
    const { s, r } = await run({ score: 75, status: "nova", url: "https://jobs.lever.co/x/1" });
    expect(r).toContain("a aba não é do site da vaga");
    expect(s.calls).toEqual([]);
  });
  it("recusa se a aba foi parar na vaga de outra empresa do mesmo ATS", async () => {
    const s = submitSetup(
      { score: 75, status: "nova", url: "https://onfly.gupy.io/jobs/1" },
      gateWith(60),
      { url: "https://rival.gupy.io/candidates/applications/9", jobId: "j1" },
    );
    await s.tool("snapshot")?.handler({ tabId: 1 });
    const r = await s.tool("submit_application")?.handler({ tabId: 1, ref: "e2" });
    expect(r).toContain("a aba não é da vaga desta tarefa");
    expect(s.calls).toEqual([]);
  });
  it("recusa jobId desconhecido", async () => {
    const { s, r } = await run({ score: 75, status: "nova" }, "outro");
    expect(r).toContain("recusado");
    expect(s.calls).toEqual([]);
  });
});

describe("apresentação por padrão", () => {
  it("o prompt manda escrever texto direcionado de 600 a 1000 caracteres, sem inventar", () => {
    const p = buildSystemPrompt("{}");
    expect(p).toContain("Nunca envie candidatura");
    // Com envio automático ligado, a proibição não pode ficar no prompt: o modelo seguia a mais restritiva.
    const auto = buildSystemPrompt("{}", undefined, { autoSubmit: true });
    expect(auto).not.toContain("Nunca envie candidatura");
    expect(auto).toMatch(/envie você mesmo com submit_application/);
    expect(p).toContain(PRESENTATION_RULES);
    expect(p).toMatch(/Apresente-se/);
    expect(p).toMatch(/600 a 1000 caracteres/);
    expect(p).toMatch(/descrição da vaga/);
    expect(p).toMatch(/Nunca marque habilidade que o candidato não tem/);
    expect(p).toMatch(/Nunca invente experiência/);
  });
});

describe("espera pela URL estável", () => {
  function clockBrowser(urlAt: (t: number) => string) {
    let t = 0;
    const polls: number[] = [];
    const browser = fakeBrowser({
      listTabs: async () => {
        polls.push(t);
        return [{ tabId: 1, url: urlAt(t), title: "x" }];
      },
    });
    const sleep = async (ms: number) => {
      t += ms;
    };
    return { browser, polls, now: () => t, sleep };
  }

  it("depois de um clique que navega, espera a cadeia de redirecionamentos assentar", async () => {
    // click em t=0; URL muda em 600 ms e de novo em 1500 ms (candidates/auth -> login)
    const c = clockBrowser((t) =>
      t < 600
        ? "https://a.gupy.io/jobs/1"
        : t < 1500
          ? "https://a.gupy.io/candidates/auth"
          : "https://a.gupy.io/candidates/form",
    );
    const reg = buildRegistry({
      ...makeDeps([]).deps,
      browser: c.browser,
      now: c.now,
      sleep: c.sleep,
      nav: { probeMs: 700, stableMs: 1500, capMs: 8000, pollMs: 250 },
    });
    await reg.find((x) => x.name === "snapshot")?.handler({ tabId: 1 });
    await reg.find((x) => x.name === "click")?.handler({ tabId: 1, ref: "e1" });
    // só retorna depois de 1500 ms sem mudança, contados a partir da última troca (1500)
    expect(c.now()).toBeGreaterThanOrEqual(3000);
    expect(c.now()).toBeLessThanOrEqual(8000);
  });

  it("clique sem navegação não espera além do instante de sondagem", async () => {
    const c = clockBrowser(() => "https://a.gupy.io/jobs/1");
    const reg = buildRegistry({
      ...makeDeps([]).deps,
      browser: c.browser,
      now: c.now,
      sleep: c.sleep,
      nav: { probeMs: 300, stableMs: 1500, capMs: 8000, pollMs: 250 },
    });
    await reg.find((x) => x.name === "snapshot")?.handler({ tabId: 1 });
    await reg.find((x) => x.name === "click")?.handler({ tabId: 1, ref: "e1" });
    expect(c.now()).toBe(300);
  });

  it("respeita o teto de 8 s mesmo com a URL mudando sempre", async () => {
    const c = clockBrowser(() => `https://a.gupy.io/r${Math.random()}`);
    const reg = buildRegistry({
      ...makeDeps([]).deps,
      browser: c.browser,
      now: c.now,
      sleep: c.sleep,
      nav: { probeMs: 0, stableMs: 1500, capMs: 8000, pollMs: 250 },
    });
    await reg.find((x) => x.name === "navigate")?.handler({ tabId: 1, url: "https://a.gupy.io/x" });
    expect(c.now()).toBeGreaterThanOrEqual(8000);
    expect(c.now()).toBeLessThan(8500);
  });
});

describe("ritmo entre preenchimentos", () => {
  const manyFields = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ ref: `e${i}`, role: "textbox", name: `c${i}` }));
  const setup = (n: number, pacing?: Record<string, number>) => {
    const sleeps: number[] = [];
    const browser = fakeBrowser({
      snapshot: async (tabId) => ({
        tabId,
        url: "https://a.com/f",
        title: "f",
        text: "",
        elements: manyFields(n),
        truncated: false,
      }),
    });
    const reg = buildRegistry({
      ...makeDeps([]).deps,
      browser,
      sleep: async (ms) => void sleeps.push(ms),
      random: () => 0.5,
      ...(pacing ? { pacing } : {}),
    });
    return { reg, sleeps };
  };
  const fill = async (reg: ReturnType<typeof buildRegistry>) => {
    await reg.find((x) => x.name === "snapshot")?.handler({ tabId: 1 });
    await reg.find((x) => x.name === "fill")?.handler({ tabId: 1, ref: "e0", value: "x" });
  };

  it("form pequeno: nenhuma pausa", async () => {
    const s = setup(15, { maxMs: 700 });
    await fill(s.reg);
    expect(s.sleeps).toEqual([]);
  });

  it("form grande: pausa de 300 a 700 ms; configurável e desligável", async () => {
    const a = setup(16, { maxMs: 700, minMs: 300 });
    await fill(a.reg);
    expect(a.sleeps).toEqual([500]);
    const b = setup(16, { maxMs: 0 });
    await fill(b.reg);
    expect(b.sleeps).toEqual([]);
    const c = setup(6, { largeFormFields: 5, minMs: 100, maxMs: 100 });
    await fill(c.reg);
    expect(c.sleeps).toEqual([100]);
  });
});

describe("lookup_answer com empresa da vaga", () => {
  it("casa 'trabalha na empresa X' com a pergunta memorizada, usando a empresa da tarefa", async () => {
    const { MemoryAnswers } = await import("../src/memory.js");
    const answers = new MemoryAnswers();
    await answers.set("Você trabalha atualmente nesta empresa?", "Não");
    const reg = buildRegistry({ ...makeDeps([]).deps, answers, company: "Acme Brasil" });
    const t = reg.find((x) => x.name === "lookup_answer");
    expect(await t?.handler({ question: "Você trabalha na empresa Acme Brasil?" })).toBe("Não");
    expect(await t?.handler({ question: "Você trabalha na empresa EMPRESA CONFIDENCIAL?" })).toBe(
      "Não",
    );
  });
});
