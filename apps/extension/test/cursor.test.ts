import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createAgentApi } from "../lib/agent-api";
import {
  CURSOR_IDLE_MS,
  cursorLabel,
  forgetCursor,
  GLIDE_MAX_MS,
  GLIDE_MIN_MS,
  glideDuration,
  moveCursor,
  planMove,
  REDUCED_HOLD_MS,
  startPoint,
} from "../lib/cursor";
import { showHighlight } from "../lib/highlight";
import { overlayText, peekOverlay, removeOverlay } from "../lib/overlay";
import { buildSnapshot } from "../lib/snapshot";

describe("matemática do cursor", () => {
  it("duração cresce com a distância dentro de 350–600 ms", () => {
    expect(glideDuration(0)).toBe(GLIDE_MIN_MS);
    expect(glideDuration(100)).toBeGreaterThan(GLIDE_MIN_MS);
    expect(glideDuration(400)).toBeGreaterThan(glideDuration(100));
    expect(glideDuration(5000)).toBe(GLIDE_MAX_MS);
    expect(glideDuration(-10)).toBe(GLIDE_MIN_MS);
  });

  it("página nova começa no canto inferior direito; depois, na última posição", () => {
    expect(startPoint(undefined, 1000, 700)).toEqual({ x: 976, y: 676 });
    expect(startPoint({ x: 10, y: 20 }, 1000, 700)).toEqual({ x: 10, y: 20 });
  });

  it("planeja o deslize a partir do canto", () => {
    const p = planMove({
      target: { x: 200, y: 300 },
      viewport: { w: 1000, h: 700 },
      reduced: false,
    });
    expect(p.from).toEqual({ x: 976, y: 676 });
    expect(p.duration).toBeGreaterThanOrEqual(GLIDE_MIN_MS);
    expect(p.duration).toBeLessThanOrEqual(GLIDE_MAX_MS);
    expect(p.hold).toBe(0);
  });

  it("movimento reduzido: sem deslize, cursor estático 300 ms no alvo", () => {
    const p = planMove({
      last: { x: 5, y: 5 },
      target: { x: 200, y: 300 },
      viewport: { w: 1000, h: 700 },
      reduced: true,
    });
    expect(p).toEqual({
      from: { x: 200, y: 300 },
      to: { x: 200, y: 300 },
      duration: 0,
      hold: REDUCED_HOLD_MS,
    });
  });

  it("rótulo por tipo de ação", () => {
    expect(cursorLabel("fill", "Pretensão")).toBe("Preenchendo 'Pretensão'");
    expect(cursorLabel("click", "")).toBe("Clicando em 'campo'");
  });
});

describe("cursor no overlay", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = `<main><label for="n">Nome</label><input id="n" /><button id="go">Ir</button></main>`;
  });
  afterEach(() => {
    vi.runAllTimers();
    vi.useRealTimers();
    removeOverlay(document);
    forgetCursor(document);
  });

  const input = () => document.getElementById("n") as HTMLElement;

  it("vive no shadow fechado, fora do DOM e dos snapshots", async () => {
    const api = createAgentApi(document);
    const snapOf = () => {
      const r = buildSnapshot(document);
      if ("blocked" in r) throw new Error("bloqueado");
      return r.snapshot;
    };
    const before = snapOf();
    await moveCursor(document, input(), "fill", "Nome");
    const st = peekOverlay(document);
    expect(st?.cursor?.isConnected).toBe(true);
    expect(st?.host.shadowRoot).toBeNull();
    expect(st?.cursor?.style.pointerEvents).toBe("none");
    expect(st?.host.style.pointerEvents).toBe("none");
    expect(overlayText(document)).toContain("> Preenchendo 'Nome'");
    // nada achável pelos seletores da página
    expect(document.querySelector("svg")).toBeNull();
    expect(document.querySelectorAll("[data-part]").length).toBe(0);
    expect(document.body.children.length).toBe(2);
    const after = snapOf();
    expect(after.text).not.toContain("Preenchendo");
    expect(after.elements.map((e) => e.name)).toEqual(before.elements.map((e) => e.name));
    expect(api.overlayText()).toContain("Preenchendo");
  });

  it("some depois de ~2 s sem ações e lembra a posição", async () => {
    await moveCursor(document, input(), "click", "Nome");
    vi.advanceTimersByTime(CURSOR_IDLE_MS + 400);
    expect(peekOverlay(document)).toBeUndefined();
    expect(document.body.children.length).toBe(1);
  });

  it("cada ação reinicia o prazo", async () => {
    await moveCursor(document, input(), "click", "Nome");
    vi.advanceTimersByTime(CURSOR_IDLE_MS - 200);
    await moveCursor(document, document.getElementById("go") as HTMLElement, "click", "Ir");
    vi.advanceTimersByTime(CURSOR_IDLE_MS - 200);
    expect(peekOverlay(document)?.cursor).not.toBeNull();
  });

  it("moveCursor da API exige ref válido", async () => {
    const api = createAgentApi(document);
    await expect(api.moveCursor("e99", "click")).rejects.toThrow(/obsoleto/);
  });

  it("highlight reaproveita o chip do cursor", async () => {
    await moveCursor(document, input(), "fill", "Nome");
    showHighlight(document, input(), "Preenchendo 'Nome completo'");
    const st = peekOverlay(document);
    expect(st?.box?.textContent).toBe("");
    expect(overlayText(document)).toContain("> Preenchendo 'Nome completo'");
    expect(overlayText(document)).not.toContain("> Preenchendo 'Nome'");
  });

  it("highlight sem cursor mantém o próprio chip", () => {
    showHighlight(document, input(), "Clicando em 'Ir'");
    expect(peekOverlay(document)?.box?.textContent).toContain("> Clicando em 'Ir'");
  });
});

describe("cursor desligado pela fila", () => {
  it("a fila só desliga; nunca liga o que o usuário desligou", async () => {
    const { cursorActive } = await import("../lib/settings");
    expect(cursorActive(undefined, null)).toBe(true);
    expect(cursorActive(true, false)).toBe(false);
    expect(cursorActive(false, null)).toBe(false);
    expect(cursorActive(false, false)).toBe(false);
  });
});
