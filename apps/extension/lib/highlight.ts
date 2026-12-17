import { shareChip } from "./cursor";
import { chipText, FONT, getOverlay, type OverlayState, pruneOverlay, TEAL } from "./overlay";

export { chipText };

export const HIGHLIGHT_MS = 1500;
export const BADGE_MS = 3000;

const reducedMotion = (doc: Document) =>
  doc.defaultView?.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;

function showBadge(doc: Document, st: OverlayState, reduced: boolean) {
  if (!st.badge?.isConnected) {
    const badge = doc.createElement("div");
    badge.style.cssText = `position:fixed;top:12px;right:12px;padding:6px 10px;background:#121722;color:#f7f8f5;border:1px solid #2a3242;border-radius:6px;font:12px/1 ${FONT};box-shadow:0 4px 16px rgba(0,0,0,.35);pointer-events:none;`;
    const dot = doc.createElement("span");
    dot.textContent = "●";
    dot.style.cssText = `color:${TEAL};margin-right:6px;`;
    if (!reduced && typeof dot.animate === "function") {
      dot.animate([{ opacity: 1 }, { opacity: 0.3 }, { opacity: 1 }], {
        duration: 1400,
        iterations: Number.POSITIVE_INFINITY,
      });
    }
    badge.append(dot, doc.createTextNode("Radar agindo"));
    st.shadow.appendChild(badge);
    st.badge = badge;
  }
  clearTimeout(st.badgeTimer);
  st.badgeTimer = setTimeout(() => {
    st.badge?.remove();
    st.badge = null;
    pruneOverlay(doc);
  }, BADGE_MS);
}

/** Contorno teal + rótulo mono acima do elemento. Não altera o elemento da página. */
export function showHighlight(doc: Document, el: Element, label: string): void {
  const reduced = reducedMotion(doc);
  const st = getOverlay(doc);
  st.box?.remove();

  const win = doc.defaultView;
  const r = el.getBoundingClientRect();
  const top = r.top + (win?.scrollY ?? 0);
  const left = r.left + (win?.scrollX ?? 0);

  const box = doc.createElement("div");
  box.style.cssText = `position:absolute;top:${top - 2}px;left:${left - 2}px;width:${r.width + 4}px;height:${r.height + 4}px;box-sizing:border-box;outline:2px solid ${TEAL};border-radius:4px;box-shadow:0 0 12px 2px rgba(0,201,174,.45);pointer-events:none;${reduced ? "" : "transition:opacity 180ms cubic-bezier(0.16,1,0.3,1);"}`;

  const chip = doc.createElement("div");
  const shared = shareChip(doc, label);
  chip.textContent = chipText(label);
  const above = top > 28;
  chip.style.cssText = `position:absolute;left:0;${above ? "bottom:100%;margin-bottom:6px" : "top:100%;margin-top:6px"};white-space:nowrap;max-width:420px;overflow:hidden;text-overflow:ellipsis;padding:4px 8px;background:#121722;color:#00c9ae;border:1px solid ${TEAL};border-radius:6px;font:12px/1.2 ${FONT};`;
  if (!shared) box.appendChild(chip);
  st.shadow.appendChild(box);
  st.box = box;

  clearTimeout(st.boxTimer);
  st.boxTimer = setTimeout(() => {
    box.remove();
    if (st.box === box) st.box = null;
  }, HIGHLIGHT_MS);
  showBadge(doc, st, reduced);
}
