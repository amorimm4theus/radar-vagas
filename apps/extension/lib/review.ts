import { isFinalSubmit as isFinalSubmitRule } from "@radar/contracts";
import { getOverlay } from "./overlay";
import { RpcError } from "./protocol";

const SUBMIT_TEXT =
  /\b(enviar|candidatar|candidatura|submit|apply|send|finalizar|concluir|inscrever|continuar|next)\b/i;
const OUTLINE = "3px solid #f59e0b";

export function findSubmitCandidates(doc: Document): HTMLElement[] {
  const all = Array.from(
    doc.querySelectorAll<HTMLElement>('button, input[type="submit"], [role="button"], a[href]'),
  );
  return all.filter((el) => {
    if (el.matches('[type="submit"]')) return true;
    const label =
      (el as HTMLInputElement).value || el.getAttribute("aria-label") || el.textContent || "";
    return el.tagName !== "A" && SUBMIT_TEXT.test(label.slice(0, 80));
  });
}

/** Só destaca e avisa. Nunca clica: o envio é do humano. */
export function showHumanReview(doc: Document, message: string): number {
  const candidates = findSubmitCandidates(doc);
  for (const el of candidates) {
    el.style.outline = OUTLINE;
    el.style.outlineOffset = "2px";
  }
  candidates[0]?.scrollIntoView?.({ block: "center" });

  const st = getOverlay(doc);
  st.toast?.remove();
  const toast = doc.createElement("div");
  st.toast = toast;
  toast.setAttribute("role", "status");
  toast.style.cssText =
    "pointer-events:auto;position:fixed;right:16px;bottom:16px;z-index:2147483647;max-width:360px;padding:12px 14px;background:#111827;color:#fff;border-radius:8px;font:14px/1.4 system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.35)";
  const title = doc.createElement("strong");
  title.textContent = "Radar de Vagas: revise e envie você";
  const body = doc.createElement("div");
  body.textContent = message;
  const close = doc.createElement("button");
  close.type = "button";
  close.textContent = "Fechar";
  close.style.cssText = "margin-top:8px;cursor:pointer";
  close.addEventListener("click", () => toast.remove());
  toast.append(title, body, close);
  st.shadow.appendChild(toast);
  return candidates.length;
}

const labelOf = (el: Element) =>
  ((el as HTMLInputElement).value || el.getAttribute("aria-label") || el.textContent || "").slice(
    0,
    80,
  );

/**
 * Defesa em profundidade: o driver nunca clica em envio final. Etapas intermediárias
 * ("Continuar", "Próximo", "Avançar", "Next") são liberadas, mesmo sendo type=submit.
 */
export function isFinalSubmit(el: Element): boolean {
  const control = el.closest('button, input, a, [role="button"]') ?? el;
  const isSubmitType =
    (control as HTMLButtonElement).type === "submit" && control.matches("button, input");
  return isFinalSubmitRule(labelOf(control), el.ownerDocument?.location?.hostname, isSubmitType);
}

/** Resultado do `isSubmit` no content script: ausente = agente não respondeu, então não clica. */
export function assertClickAllowed(isSubmit: unknown): void {
  if (isSubmit === null || isSubmit === undefined) {
    throw new RpcError(
      "NO_AGENT",
      "não foi possível verificar o botão na página; clique cancelado",
    );
  }
  if (isSubmit) {
    throw new RpcError(
      "REVIEW_REQUIRED",
      "envio final é ação humana: use requestHumanReview e deixe o usuário clicar",
    );
  }
}
