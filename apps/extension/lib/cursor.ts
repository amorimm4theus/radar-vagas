/**
 * Cursor artificial do agente: desliza até o elemento antes de cada ação.
 * Vive no mesmo shadow root FECHADO do destaque (ver overlay.ts): fora dos snapshots por identidade
 * do host, com pointer-events:none, então nunca intercepta cliques reais.
 */
import { chipText, FONT, getOverlay, type OverlayState, pruneOverlay, TEAL } from "./overlay";

export type CursorKind = "click" | "fill" | "select" | "upload";
export interface Point {
  x: number;
  y: number;
}

export const GLIDE_MIN_MS = 350;
export const GLIDE_MAX_MS = 600;
/** Teto de espera pela animação antes do evento real; mantém as ações rápidas. */
export const GLIDE_CAP_MS = 700;
export const CURSOR_IDLE_MS = 2000;
export const REDUCED_HOLD_MS = 300;
export const EASING = "cubic-bezier(0.16,1,0.3,1)";
const EDGE = 24;

export const distance = (a: Point, b: Point): number => Math.hypot(b.x - a.x, b.y - a.y);

/** 350 ms para saltos curtos, até 600 ms para os longos (~1000 px ou mais). */
export function glideDuration(dist: number): number {
  const ms = GLIDE_MIN_MS + Math.max(0, dist) * 0.25;
  return Math.round(Math.min(GLIDE_MAX_MS, Math.max(GLIDE_MIN_MS, ms)));
}

/** Última posição conhecida; numa página nova, o canto inferior direito. */
export function startPoint(last: Point | undefined, vw: number, vh: number): Point {
  return last ?? { x: Math.max(0, vw - EDGE), y: Math.max(0, vh - EDGE) };
}

export interface Plan {
  from: Point;
  to: Point;
  /** 0 quando não há deslize (movimento reduzido). */
  duration: number;
  /** Quanto tempo o cursor estático fica no alvo (só no movimento reduzido). */
  hold: number;
}

export function planMove(o: {
  last?: Point;
  target: Point;
  viewport: { w: number; h: number };
  reduced: boolean;
}): Plan {
  const from = startPoint(o.last, o.viewport.w, o.viewport.h);
  if (o.reduced) return { from: o.target, to: o.target, duration: 0, hold: REDUCED_HOLD_MS };
  return { from, to: o.target, duration: glideDuration(distance(from, o.target)), hold: 0 };
}

export const cursorLabel = (kind: CursorKind, name: string): string => {
  const verb = {
    click: "Clicando em",
    fill: "Preenchendo",
    select: "Selecionando",
    upload: "Anexando em",
  }[kind];
  return `${verb} '${name || "campo"}'`;
};

const lastPos = new WeakMap<Document, Point>();
const SVG_NS = "http://www.w3.org/2000/svg";

function buildPointer(doc: Document): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", "22");
  svg.setAttribute("height", "26");
  svg.setAttribute("viewBox", "0 0 22 26");
  svg.style.cssText =
    "display:block;filter:drop-shadow(0 0 6px rgba(0,201,174,.75));pointer-events:none;";
  const path = doc.createElementNS(SVG_NS, "path");
  path.setAttribute("d", "M2 1.5 L2 19.5 L7 15 L10.5 23 L14 21.5 L10.6 13.8 L17.5 13.8 Z");
  path.setAttribute("fill", TEAL);
  path.setAttribute("stroke", "#121722");
  path.setAttribute("stroke-width", "1.4");
  path.setAttribute("stroke-linejoin", "round");
  svg.appendChild(path);
  return svg;
}

function ensureCursor(doc: Document, st: OverlayState, at: Point): HTMLElement {
  if (st.cursor?.isConnected) return st.cursor;
  const root = doc.createElement("div");
  root.style.cssText = `position:fixed;left:0;top:0;pointer-events:none;will-change:transform;transform:translate(${at.x}px,${at.y}px);transition:opacity 300ms ease;`;
  const chip = doc.createElement("div");
  chip.dataset.part = "chip";
  chip.style.cssText = `position:absolute;left:20px;top:22px;white-space:nowrap;max-width:420px;overflow:hidden;text-overflow:ellipsis;padding:4px 8px;background:#121722;color:${TEAL};border:1px solid ${TEAL};border-radius:6px;font:12px/1.2 ${FONT};pointer-events:none;`;
  root.append(buildPointer(doc), chip);
  st.shadow.appendChild(root);
  st.cursor = root;
  return root;
}

const chipOf = (root: HTMLElement) => root.querySelector<HTMLElement>("[data-part=chip]");

/** O destaque reaproveita o chip do cursor quando ele está na tela. */
export function shareChip(doc: Document, label: string): boolean {
  const st = getOverlay(doc);
  const chip = st.cursor?.isConnected ? chipOf(st.cursor) : null;
  if (!chip) return false;
  chip.textContent = chipText(label);
  scheduleFade(doc, st, CURSOR_IDLE_MS);
  return true;
}

function scheduleFade(doc: Document, st: OverlayState, after: number) {
  clearTimeout(st.cursorTimer);
  st.cursorTimer = setTimeout(() => {
    const root = st.cursor;
    if (!root) return;
    root.style.opacity = "0";
    st.cursorTimer = setTimeout(() => {
      root.remove();
      if (st.cursor === root) st.cursor = null;
      pruneOverlay(doc);
    }, 320);
  }, after);
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const canAnimate = (el: Element) => typeof (el as HTMLElement).animate === "function";

function ripple(doc: Document, st: OverlayState, at: Point) {
  if (!st.cursor) return;
  const dot = doc.createElement("div");
  dot.style.cssText = `position:fixed;left:${at.x - 14}px;top:${at.y - 14}px;width:28px;height:28px;box-sizing:border-box;border:2px solid ${TEAL};border-radius:50%;pointer-events:none;`;
  st.shadow.insertBefore(dot, st.cursor);
  if (canAnimate(dot)) {
    const a = dot.animate(
      [
        { transform: "scale(.3)", opacity: 0.9 },
        { transform: "scale(1.6)", opacity: 0 },
      ],
      { duration: 500, easing: EASING },
    );
    a.onfinish = () => dot.remove();
  }
  setTimeout(() => dot.remove(), 600);
}

function caret(doc: Document, st: OverlayState, rect: DOMRect) {
  const h = Math.max(10, Math.min(18, rect.height - 8));
  const el = doc.createElement("div");
  el.style.cssText = `position:fixed;left:${rect.left + 9}px;top:${rect.top + (rect.height - h) / 2}px;width:2px;height:${h}px;background:${TEAL};pointer-events:none;`;
  if (st.cursor) st.shadow.insertBefore(el, st.cursor);
  else st.shadow.appendChild(el);
  if (canAnimate(el)) {
    el.animate([{ opacity: 1 }, { opacity: 0 }, { opacity: 1 }], {
      duration: 700,
      iterations: Number.POSITIVE_INFINITY,
      easing: "steps(1)",
    });
  }
  setTimeout(() => el.remove(), 1000);
}

const reducedMotion = (doc: Document) =>
  doc.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;

/**
 * Desliza o cursor até o centro do elemento e espera (no máximo GLIDE_CAP_MS) antes de o evento
 * real ser disparado. Já deve estar rolado para a vista.
 */
export async function moveCursor(
  doc: Document,
  el: Element,
  kind: CursorKind,
  name: string,
): Promise<void> {
  const win = doc.defaultView;
  const rect = el.getBoundingClientRect();
  const target = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  const reduced = reducedMotion(doc);
  const plan = planMove({
    last: lastPos.get(doc),
    target,
    viewport: { w: win?.innerWidth ?? 1024, h: win?.innerHeight ?? 768 },
    reduced,
  });
  const st = getOverlay(doc);
  const root = ensureCursor(doc, st, plan.from);
  const chip = chipOf(root);
  if (chip) chip.textContent = chipText(cursorLabel(kind, name));
  root.style.opacity = "1";
  const place = (p: Point) => `translate(${p.x}px,${p.y}px)`;

  if (plan.duration > 0 && canAnimate(root)) {
    const anim = root.animate([{ transform: place(plan.from) }, { transform: place(plan.to) }], {
      duration: plan.duration,
      easing: EASING,
      fill: "forwards",
    });
    await Promise.race([anim.finished.catch(() => undefined), sleep(GLIDE_CAP_MS)]);
    root.style.transform = place(plan.to);
    anim.cancel();
  } else {
    root.style.transform = place(plan.to);
  }
  lastPos.set(doc, plan.to);

  if (kind === "click") ripple(doc, st, plan.to);
  if (kind === "fill") caret(doc, st, rect);
  scheduleFade(doc, st, reduced ? plan.hold : CURSOR_IDLE_MS);
}

export const forgetCursor = (doc: Document) => lastPos.delete(doc);
