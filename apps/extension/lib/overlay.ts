/**
 * Toda a UI da extensão dentro da página (destaque, selo, toast) vive num shadow root FECHADO
 * anexado a um host criado aqui. A exclusão dos snapshots é só por identidade do nó: uma página
 * hostil não consegue esconder campos copiando um id ou classe.
 */
export interface OverlayState {
  host: HTMLElement;
  shadow: ShadowRoot;
  box: HTMLElement | null;
  badge: HTMLElement | null;
  toast: HTMLElement | null;
  cursor: HTMLElement | null;
  cursorTimer?: ReturnType<typeof setTimeout>;
  boxTimer?: ReturnType<typeof setTimeout>;
  badgeTimer?: ReturnType<typeof setTimeout>;
}

export const TEAL = "#00c9ae";
export const FONT = "ui-monospace,'JetBrains Mono',SFMono-Regular,Menlo,monospace";

export function chipText(label: string): string {
  const t = label.replace(/\s+/g, " ").trim();
  return `> ${t.length > 80 ? `${t.slice(0, 79)}…` : t}`;
}

const hosts = new WeakSet<Element>();
const states = new WeakMap<Document, OverlayState>();

/** Verdadeiro só para o host real criado por este módulo. */
export const isRadarUi = (el: Element): boolean => hosts.has(el);

export function getOverlay(doc: Document): OverlayState {
  const cur = states.get(doc);
  if (cur?.host.isConnected) return cur;
  const host = doc.createElement("div");
  host.style.cssText =
    "position:absolute;top:0;left:0;width:0;height:0;z-index:2147483646;pointer-events:none;";
  const shadow = host.attachShadow({ mode: "closed" });
  (doc.body ?? doc.documentElement).appendChild(host);
  hosts.add(host);
  const state: OverlayState = { host, shadow, box: null, badge: null, toast: null, cursor: null };
  states.set(doc, state);
  return state;
}

export const peekOverlay = (doc: Document): OverlayState | undefined => states.get(doc);

/** Remove o host se não sobrou nada dentro. */
export function pruneOverlay(doc: Document): void {
  const s = states.get(doc);
  if (s && !s.shadow.childElementCount) {
    s.host.remove();
    states.delete(doc);
  }
}

export function removeOverlay(doc: Document): void {
  const s = states.get(doc);
  if (!s) return;
  clearTimeout(s.boxTimer);
  clearTimeout(s.badgeTimer);
  clearTimeout(s.cursorTimer);
  s.host.remove();
  states.delete(doc);
}

/** Texto visível do overlay (diagnóstico e e2e; o shadow é fechado). */
export const overlayText = (doc: Document): string => states.get(doc)?.shadow.textContent ?? "";
