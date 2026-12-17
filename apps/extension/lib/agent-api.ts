import { isNeverAutoSubmit } from "@radar/contracts";
import { detectBlock } from "./captcha";
import { type CursorKind, moveCursor } from "./cursor";
import { showHighlight } from "./highlight";
import { overlayText } from "./overlay";
import { chooseOption, setNativeValue } from "./page-actions";
import { RpcError } from "./protocol";
import { isFinalSubmit, showHumanReview } from "./review";
import { buildSnapshot, EPOCH_ATTR, nameOf, REF_ATTR, type SnapshotOptions } from "./snapshot";

const find = (doc: Document, ref: string): Element => {
  const el = doc.querySelector(`[${REF_ATTR}="${CSS.escape(ref)}"]`);
  if (!el) {
    const cur = doc.documentElement.getAttribute(EPOCH_ATTR);
    throw new Error(
      `ref ${ref} obsoleto ou inexistente (snapshot atual: s${cur}); faça um novo snapshot`,
    );
  }
  return el;
};

/** API exposta pelo content script (mundo isolado) e chamada via chrome.scripting.executeScript. */
export function createAgentApi(doc: Document) {
  return {
    snapshot: (opts: SnapshotOptions = {}) => buildSnapshot(doc, { ...opts, requireLayout: true }),
    detectBlock: () => detectBlock(doc),
    fillFallback(ref: string, value: string): boolean {
      const el = find(doc, ref);
      (el as HTMLElement).focus();
      return setNativeValue.call(el, value);
    },
    selectFallback(ref: string, option: string): boolean {
      return chooseOption.call(find(doc, ref), option);
    },
    clickFallback(ref: string): boolean {
      const el = find(doc, ref) as HTMLElement | null;
      if (!el) throw new RpcError("STALE_REF", `ref ${ref} obsoleto; faça um novo snapshot`);
      if (isFinalSubmit(el)) {
        throw new RpcError(
          "REVIEW_REQUIRED",
          "envio final é ação humana: use requestHumanReview e deixe o usuário clicar",
        );
      }
      el.scrollIntoView?.({ block: "center", inline: "nearest" });
      el.click();
      return true;
    },
    /** Só o envio automático chama: clica no botão final, nunca em sites da lista proibida. */
    clickSubmit(ref: string): boolean {
      const el = find(doc, ref) as HTMLElement;
      if (isNeverAutoSubmit(doc.location?.hostname ?? "")) {
        throw new RpcError("AUTO_SUBMIT_DENIED", "este site nunca tem envio automático");
      }
      if (!isFinalSubmit(el)) {
        throw new RpcError("AUTO_SUBMIT_DENIED", "o elemento não é um botão de envio final");
      }
      el.scrollIntoView?.({ block: "center", inline: "nearest" });
      el.click();
      return true;
    },
    isSubmit: (ref: string) => isFinalSubmit(find(doc, ref)),
    highlight(ref: string, label: string): boolean {
      const el = find(doc, ref);
      el.scrollIntoView?.({ block: "center", inline: "nearest" });
      showHighlight(doc, el, label);
      return true;
    },
    /** Rola até o elemento e desliza o cursor artificial até ele; resolve ao chegar (teto 700 ms). */
    async moveCursor(ref: string, kind: CursorKind): Promise<boolean> {
      const el = find(doc, ref);
      el.scrollIntoView?.({ block: "center", inline: "nearest", behavior: "instant" });
      await moveCursor(doc, el, kind, nameOf(el));
      return true;
    },
    overlayText: () => overlayText(doc),
    requestReview: (message: string) => showHumanReview(doc, message),
  };
}

export type AgentApi = ReturnType<typeof createAgentApi>;
