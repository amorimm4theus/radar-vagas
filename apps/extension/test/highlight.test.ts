import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAgentApi } from "../lib/agent-api";
import { BADGE_MS, chipText, HIGHLIGHT_MS, showHighlight } from "../lib/highlight";
import { overlayText, peekOverlay, removeOverlay } from "../lib/overlay";
import { buildSnapshot } from "../lib/snapshot";
import { addToGroup, type GroupApi } from "../lib/tab-groups";

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = `<main><button id="go">Continuar</button><p>Texto da vaga</p></main>`;
});
afterEach(() => {
  vi.runAllTimers();
  vi.useRealTimers();
  removeOverlay(document);
});

describe("highlight", () => {
  it("monta contorno com rótulo, remove em 1,5 s e o selo em 3 s", () => {
    showHighlight(
      document,
      document.getElementById("go") as HTMLElement,
      "Clicando em 'Continuar'",
    );
    expect(overlayText(document)).toContain("> Clicando em 'Continuar'");
    expect(overlayText(document)).toContain("Radar agindo");
    expect(peekOverlay(document)?.box?.style.outline).toContain("2px solid");
    // o shadow é fechado: a página não alcança os nós
    expect(peekOverlay(document)?.host.shadowRoot).toBeNull();
    vi.advanceTimersByTime(HIGHLIGHT_MS + 1);
    expect(peekOverlay(document)?.box).toBeNull();
    expect(overlayText(document)).toContain("Radar agindo");
    vi.advanceTimersByTime(BADGE_MS);
    expect(peekOverlay(document)).toBeUndefined();
    expect(document.body.children.length).toBe(1);
  });

  it("cada ação reinicia o prazo do selo", () => {
    const el = document.getElementById("go") as HTMLElement;
    showHighlight(document, el, "a");
    vi.advanceTimersByTime(2500);
    showHighlight(document, el, "b");
    vi.advanceTimersByTime(2500);
    expect(peekOverlay(document)).toBeDefined();
    vi.advanceTimersByTime(600);
    expect(peekOverlay(document)).toBeUndefined();
  });

  it("o overlay não entra no snapshot (texto nem elementos)", () => {
    showHighlight(document, document.getElementById("go") as HTMLElement, "Clicando em X");
    const snap = buildSnapshot(document);
    if ("blocked" in snap) throw new Error("bloqueado");
    expect(snap.snapshot.text).not.toContain("Radar agindo");
    expect(snap.snapshot.text).not.toContain("Clicando");
    expect(snap.snapshot.elements.map((e) => e.name)).toEqual(["Continuar"]);
  });

  it("página com o id/classe antigos continua visível no snapshot; o overlay real não", () => {
    document.body.innerHTML = `<main><div id="radar-overlay-root" class="radar-overlay"><div id="radar-review-toast"><button>Enviar dados</button><input aria-label="CPF"></div></div></main>`;
    showHighlight(document, document.querySelector("button") as HTMLElement, "Clicando");
    const snap = buildSnapshot(document);
    if ("blocked" in snap) throw new Error("bloqueado");
    expect(snap.snapshot.elements.map((e) => e.name).sort()).toEqual(["CPF", "Enviar dados"]);
    expect(document.getElementById("radar-overlay-root")).not.toBeNull();
    expect(peekOverlay(document)?.host.id).toBe("");
  });

  it("api.highlight localiza o ref e não mexe no estilo do elemento", () => {
    const api = createAgentApi(document);
    const snap = buildSnapshot(document);
    if ("blocked" in snap) throw new Error("bloqueado");
    const ref = snap.snapshot.elements[0]?.ref as string;
    expect(api.highlight(ref, "ok")).toBe(true);
    expect(document.getElementById("go")?.getAttribute("style")).toBeNull();
    expect(() => api.highlight("nope", "x")).toThrow(/obsoleto/);
  });

  it("chipText limita e normaliza", () => {
    expect(chipText("  a \n b ")).toBe("> a b");
    expect(chipText("x".repeat(200)).length).toBe(82);
  });
});

describe("addToGroup", () => {
  const fake = (existing: number[]) => {
    const calls: unknown[][] = [];
    const api: GroupApi = {
      query: async () => existing.map((id) => ({ id })),
      group: async (o) => {
        calls.push(["group", o]);
        return o.groupId ?? 77;
      },
      update: async (id, p) => {
        calls.push(["update", id, p]);
      },
    };
    return { api, calls };
  };
  it("cria grupo ciano com o título quando não existe", async () => {
    const { api, calls } = fake([]);
    expect(await addToGroup(api, 5, 1, "Radar #1")).toBe(77);
    expect(calls).toEqual([
      ["group", { tabIds: [5], createProperties: { windowId: 1 } }],
      ["update", 77, { title: "Radar #1", color: "cyan" }],
    ]);
  });
  it("reutiliza o grupo existente", async () => {
    const { api, calls } = fake([42]);
    expect(await addToGroup(api, 6, 1, "Radar #1")).toBe(42);
    expect(calls).toEqual([["group", { tabIds: [6], groupId: 42 }]]);
  });
});
