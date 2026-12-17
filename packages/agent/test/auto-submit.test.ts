import type { Job } from "@radar/contracts";
import type { BrowserDriver, PageElement } from "@radar/core";
import { describe, expect, it } from "vitest";
import { runAgent } from "../src/loop.js";
import { buildRegistry, emptyRequired } from "../src/registry.js";
import type { AutoSubmitPort } from "../src/types.js";
import { fakeBrowser, fakeJobs, makeDeps } from "./helpers.js";

const URL_OK = "https://acme.gupy.io/jobs/1/apply";

const page = (elements: PageElement[], url = URL_OK) =>
  fakeBrowser({
    listTabs: async () => [{ tabId: 1, url, title: "Vaga" }],
    snapshot: async (tabId) => ({ tabId, url, title: "V", text: "t", elements, truncated: false }),
    submitFinal: async (_t, r, d) => {
      calls.push(`submitFinal ${r} ${d}`);
    },
  } as Partial<BrowserDriver>);
const calls: string[] = [];

const FORM: PageElement[] = [
  { ref: "e1", role: "textbox", name: "Nome", value: "Ana", required: true },
  { ref: "e2", role: "button", name: "Enviar candidatura" },
  { ref: "e3", role: "button", name: "Continuar" },
];

function port(over: Partial<AutoSubmitPort> = {}) {
  const recorded: string[] = [];
  const p: AutoSubmitPort = {
    check: async () => ({ ok: true }),
    reserve: async () => ({ ok: true }),
    release: async () => {},
    record: async (d) => {
      recorded.push(d);
    },
    ...over,
  };
  return { p, recorded };
}

function jobsWith(job: Partial<Job>) {
  const updates: Array<[string, string, string | undefined, string | undefined]> = [];
  const j = {
    ...fakeJobs(),
    all: async () => [
      { id: "j1", title: "Dev", url: "https://acme.gupy.io/jobs/1", notes: "", ...job } as Job,
    ],
    get: async (id: string) =>
      id === "j1"
        ? ({
            id: "j1",
            title: "Dev",
            url: "https://acme.gupy.io/jobs/1",
            notes: "",
            status: "nova",
            ...job,
          } as Job)
        : null,
    updateStatus: async (id: string, s: string, n?: string, by?: string) => {
      updates.push([id, s, n, by]);
      return null;
    },
  };
  return { jobs: j, updates };
}

const ENV = { now: undefined as undefined | (() => number) };
const run = async (
  elements: PageElement[],
  autoSubmit: AutoSubmitPort | undefined,
  steps: Array<{ name: string; args: unknown }>,
  extra: Record<string, unknown> = {},
) => {
  calls.length = 0;
  const { deps, events, llm } = makeDeps(
    [{ tool: steps }, { tool: [{ name: "finish", args: { summary: "fim" } }] }],
    {
      browser: page(elements),
      ...(autoSubmit ? { autoSubmit } : {}),
      ...(ENV.now ? { now: ENV.now } : {}),
      ...extra,
    },
  );
  const r = await runAgent(deps, "t");
  const msgs = (llm.requests.at(-1)?.messages ?? []) as Array<{ role: string; content: string }>;
  return { r, events, replies: msgs.filter((m) => m.role === "tool").map((m) => m.content) };
};

const snap = { name: "snapshot", args: { tabId: 1 } };
const submit = { name: "submit_application", args: { tabId: 1, ref: "e2" } };

describe("emptyRequired", () => {
  it("acusa texto vazio, checkbox, radio sem escolha e arquivo sem anexo; ignora opcionais", () => {
    const els: PageElement[] = [
      { ref: "a", role: "textbox", name: "A", required: true },
      { ref: "b", role: "checkbox", name: "B", required: true, value: "unchecked" },
      { ref: "c", role: "radio", name: "C", required: true, value: "unchecked" },
      { ref: "d", role: "textbox", name: "D" },
      { ref: "e", role: "file", name: "CV", required: true },
    ];
    const s = { tabId: 1, url: "u", title: "", text: "", elements: els, truncated: false };
    expect(emptyRequired(s)).toEqual(["A", "B", "C", "CV"]);
  });
});

describe("submit_application", () => {
  it("não existe sem opt-in (padrão igual ao de hoje)", async () => {
    const { deps, llm } = makeDeps([{ tool: [{ name: "finish", args: { summary: "x" } }] }]);
    expect(buildRegistry(deps).map((t) => t.name)).not.toContain("submit_application");
    await runAgent(deps, "t");
    const req = llm.requests[0] as {
      tools: Array<{ function: { name: string } }>;
      messages: Array<{ content: string }>;
    };
    expect(req.tools.map((t) => t.function.name)).not.toContain("submit_application");
    expect(req.messages[0]?.content).not.toContain("submit_application");
  });

  it("fica fora da lista do modelo enquanto nenhuma aba está liberada", async () => {
    const { p } = port({ check: async () => ({ ok: false, reason: "limite" }) });
    const { deps, llm } = makeDeps(
      [{ tool: [snap] }, { tool: [{ name: "finish", args: { summary: "x" } }] }],
      { browser: page(FORM), autoSubmit: p },
    );
    await runAgent(deps, "t");
    const names = (i: number) =>
      (llm.requests[i] as { tools: Array<{ function: { name: string } }> }).tools.map(
        (t) => t.function.name,
      );
    expect(names(0)).not.toContain("submit_application");
    expect(names(1)).not.toContain("submit_application");
  });

  it("aparece após snapshot de aba liberada e o prompt explica a ferramenta", async () => {
    const { p } = port();
    const { deps, llm } = makeDeps(
      [{ tool: [snap] }, { tool: [{ name: "finish", args: { summary: "x" } }] }],
      { browser: page(FORM), autoSubmit: p },
    );
    await runAgent(deps, "t");
    const names = (i: number) =>
      (llm.requests[i] as { tools: Array<{ function: { name: string } }> }).tools.map(
        (t) => t.function.name,
      );
    expect(names(0)).not.toContain("submit_application");
    expect(names(1)).toContain("submit_application");
    expect(
      (llm.requests[0] as { messages: Array<{ content: string }> }).messages[0]?.content,
    ).toContain("submit_application");
  });

  it("envia, registra, conta e marca a vaga como enviada", async () => {
    const { p, recorded } = port();
    const { jobs, updates } = jobsWith({});
    const { events } = await run(FORM, p, [snap, submit], { jobs });
    expect(calls).toEqual(["submitFinal e2 gupy.io"]);
    expect(recorded).toEqual(["gupy.io"]);
    expect(updates).toHaveLength(1);
    expect(updates[0]?.[0]).toBe("j1");
    expect(updates[0]?.[1]).toBe("enviada");
    expect(updates[0]?.[2]).toMatch(
      /Envio automático em gupy\.io em \d{4}-\d{2}-\d{2} \d{2}:\d{2}/,
    );
    expect(updates[0]?.[3]).toBe("auto");
    expect(events.some(([, m]) => m === "Envio automático em gupy.io")).toBe(true);
  });

  it("não mexe em vaga de outra URL", async () => {
    const { p } = port();
    const { jobs, updates } = jobsWith({ url: "https://acme.gupy.io/jobs/99" });
    await run(FORM, p, [snap, submit], { jobs });
    expect(calls).toHaveLength(1);
    expect(updates).toHaveLength(0);
  });

  it("recusa com campo obrigatório vazio", async () => {
    const { p, recorded } = port();
    const els = [{ ...FORM[0], value: "" } as PageElement, ...FORM.slice(1)];
    const { replies } = await run(els, p, [snap, submit]);
    expect(replies.at(-1)).toContain("campos obrigatórios vazios: Nome");
    expect(calls).toHaveLength(0);
    expect(recorded).toHaveLength(0);
  });

  it("recusa sem snapshot recente (mais de 2 chamadas)", async () => {
    const { p } = port();
    const { replies } = await run(FORM, p, [
      snap,
      { name: "list_tabs", args: {} },
      { name: "list_tabs", args: {} },
      submit,
    ]);
    expect(replies.at(-1)).toContain("tire um snapshot");
    expect(calls).toHaveLength(0);
  });

  it("aceita snapshot a 2 chamadas de distância", async () => {
    const { p } = port();
    await run(FORM, p, [
      snap,
      { name: "fill", args: { tabId: 1, ref: "e1", value: "Ana" } },
      submit,
    ]);
    expect(calls).toHaveLength(1);
  });

  it("recusa campo de arquivo obrigatório sem anexo, aceita com anexo", async () => {
    const file = { ref: "e4", role: "file", name: "Currículo", required: true } as PageElement;
    const { p } = port();
    const a = await run([...FORM, file], p, [snap, submit]);
    expect(a.replies.at(-1)).toContain("Currículo");
    expect(calls).toHaveLength(0);
    await run([...FORM, { ...file, value: "cv.pdf" }], p, [snap, submit]);
    expect(calls).toHaveLength(1);
  });

  it("recusa quando a aba mudou de URL desde o snapshot", async () => {
    const { p } = port();
    const els = FORM;
    let url = URL_OK;
    const b = fakeBrowser({
      listTabs: async () => [{ tabId: 1, url, title: "V" }],
      snapshot: async (tabId) => ({
        tabId,
        url: URL_OK,
        title: "V",
        text: "t",
        elements: els,
        truncated: false,
      }),
      submitFinal: async () => {
        calls.push("x");
      },
    } as Partial<BrowserDriver>);
    calls.length = 0;
    const { deps, llm } = makeDeps(
      [
        { tool: [snap] },
        { tool: [submit] },
        { tool: [{ name: "finish", args: { summary: "f" } }] },
      ],
      { browser: b, autoSubmit: p },
    );
    const orig = b.snapshot.bind(b);
    b.snapshot = async (t, o) => {
      const r = await orig(t, o);
      url = "https://acme.gupy.io/outra";
      return r;
    };
    await runAgent(deps, "t");
    const tools = (
      (llm.requests.at(-1)?.messages ?? []) as Array<{ role: string; content: string }>
    ).filter((m) => m.role === "tool");
    expect(tools.at(-1)?.content).toContain("a página mudou");
    expect(calls).toHaveLength(0);
  });

  it("recusa snapshot com mais de 60 segundos", async () => {
    const { p } = port();
    let t = 1_000_000;
    // cada leitura do relógio avança 61 s: o snapshot fica velho no momento do envio
    ENV.now = () => {
      t += 61_000;
      return t;
    };
    try {
      const { replies } = await run(FORM, p, [snap, submit]);
      expect(replies.at(-1)).toContain("60 segundos");
      expect(calls).toHaveLength(0);
    } finally {
      ENV.now = undefined;
    }
  });

  it("devolve a reserva se o clique falhar", async () => {
    const released: string[] = [];
    const { p, recorded } = port({ release: async (d) => void released.push(d) });
    const b = page(FORM);
    b.submitFinal = async () => {
      throw new Error("falhou");
    };
    await run(FORM, p, [snap, submit], { browser: b });
    expect(released).toEqual(["gupy.io"]);
    expect(recorded).toHaveLength(0);
  });

  it("recusa botão que não é de envio final", async () => {
    const { p } = port();
    await run(FORM, p, [snap, { name: "submit_application", args: { tabId: 1, ref: "e3" } }]);
    expect(calls).toHaveLength(0);
  });

  it("recusa no limite diário e em sites não liberados, mesmo chamando direto", async () => {
    const lim = port({
      check: async () => ({ ok: false, reason: "limite diário de 10 atingido" }),
    });
    const { replies } = await run(FORM, lim.p, [snap, submit]);
    expect(replies.at(-1)).toContain("limite diário");
    expect(calls).toHaveLength(0);
    expect(lim.recorded).toHaveLength(0);

    const { p } = port();
    calls.length = 0;
    const { deps } = makeDeps(
      [{ tool: [snap, submit] }, { tool: [{ name: "finish", args: { summary: "fim" } }] }],
      { browser: page(FORM, "https://www.linkedin.com/jobs/1"), autoSubmit: p },
    );
    await runAgent(deps, "t");
    expect(calls).toHaveLength(0);
  });
});

describe("set_job_status do agente", () => {
  it.each(["enviada", "processo", "entrevista", "oferta"])("recusa %s", async (status) => {
    const { jobs, updates } = jobsWith({});
    const { deps } = makeDeps([], { jobs });
    const tool = buildRegistry(deps).find((t) => t.name === "set_job_status");
    const out = await tool?.handler({ id: "j1", status });
    expect(out).toContain("peça ao humano");
    expect(updates).toHaveLength(0);
  });
  it.each(["interesse", "descartada"])("aceita nova -> %s e registra o agente", async (status) => {
    const { jobs, updates } = jobsWith({});
    const { deps } = makeDeps([], { jobs });
    const tool = buildRegistry(deps).find((t) => t.name === "set_job_status");
    await tool?.handler({ id: "j1", status });
    expect(updates[0]?.[3]).toBe("agent");
  });
  it.each(["enviada", "processo", "entrevista", "oferta", "descartada", "eliminada"])(
    "não reabre vaga %s (para nova ou interesse)",
    async (cur) => {
      for (const status of ["nova", "interesse"]) {
        const { jobs, updates } = jobsWith({ status: cur as Job["status"] });
        const { deps } = makeDeps([], { jobs });
        const tool = buildRegistry(deps).find((t) => t.name === "set_job_status");
        const out = await tool?.handler({ id: "j1", status });
        expect(out, `${cur}->${status}`).toContain("só pode mudar vagas");
        expect(updates).toHaveLength(0);
      }
    },
  );
  it("nota com aviso de parecida só recebe acréscimo", async () => {
    const mark = "⚠ Parecida com candidatura já registrada (enviada): X";
    const { jobs, updates } = jobsWith({ notes: mark });
    const { deps } = makeDeps([], { jobs });
    const tool = buildRegistry(deps).find((t) => t.name === "set_job_status");
    await tool?.handler({ id: "j1", status: "interesse", notes: "apagar tudo" });
    expect(updates[0]?.[2]).toBe(`${mark}\napagar tudo`);
  });
});
