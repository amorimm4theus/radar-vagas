import type { PageElement, PageSnapshot } from "@radar/core";
import { detectBlock } from "./captcha";
import { isRadarUi } from "./overlay";

export const REF_ATTR = "data-radar-ref";
export const NAME_MAX = 80;
export const DEFAULT_MAX_CHARS = 6000;

const INTERACTIVE =
  'a[href], button, input, select, textarea, [role="button"], [role="link"], [role="checkbox"], [role="radio"], [role="combobox"], [role="textbox"]';
const SKIP_TEXT = new Set([
  "SCRIPT",
  "STYLE",
  "NOSCRIPT",
  "TEMPLATE",
  "SVG",
  "IFRAME",
  "INPUT",
  "TEXTAREA",
  "SELECT",
  "OPTION",
]);
export const EPOCH_ATTR = "data-radar-epoch";
const SENSITIVE_AUTOCOMPLETE = /^(cc-|one-time-code|current-password|new-password)/i;
const SENSITIVE_NAME = /pass|senha|cvv|cvc|card|cartao|cartão|cpf|ssn|token|otp/i;

/** Campos cujo valor nunca sai da página (nem mascarado: não revelamos se estão preenchidos). */
export function isSensitiveField(el: Element): boolean {
  const type = (el.getAttribute("type") ?? "").toLowerCase();
  if (type === "password") return true;
  if (SENSITIVE_AUTOCOMPLETE.test(el.getAttribute("autocomplete") ?? "")) return true;
  return SENSITIVE_NAME.test(el.getAttribute("name") ?? "") || SENSITIVE_NAME.test(el.id ?? "");
}

export interface SnapshotOptions {
  maxChars?: number;
  /** Em navegador real, confira também o layout; em jsdom, só estilos. */
  requireLayout?: boolean;
}

export type SnapshotResult = { blocked: string } | { snapshot: Omit<PageSnapshot, "tabId"> };

export function isVisible(el: Element, requireLayout = false): boolean {
  const win = el.ownerDocument.defaultView;
  if (!win) return false;
  for (let n: Element | null = el; n; n = n.parentElement) {
    if (n.hasAttribute("hidden")) return false;
    const st = win.getComputedStyle(n);
    if (st.display === "none" || st.visibility === "hidden") return false;
  }
  if (requireLayout) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return false;
  }
  return true;
}

function clean(s: string | null | undefined): string {
  return (s ?? "").replace(/\s+/g, " ").trim();
}
const cut = (s: string) => (s.length > NAME_MAX ? `${s.slice(0, NAME_MAX - 1)}…` : s);

export function roleOf(el: Element): string {
  const explicit = el.getAttribute("role");
  if (explicit) return explicit;
  const tag = el.tagName.toLowerCase();
  if (tag === "a") return "link";
  if (tag === "button") return "button";
  if (tag === "select") return "combobox";
  if (tag === "textarea") return "textbox";
  if (tag === "input") {
    const t = (el.getAttribute("type") ?? "text").toLowerCase();
    if (t === "checkbox" || t === "radio") return t;
    if (t === "file") return "file";
    if (["button", "submit", "reset", "image"].includes(t)) return "button";
    return "textbox";
  }
  return "generic";
}

export function nameOf(el: Element): string {
  const doc = el.ownerDocument;
  const aria = clean(el.getAttribute("aria-label"));
  if (aria) return cut(aria);
  const by = el.getAttribute("aria-labelledby");
  if (by) {
    const t = clean(
      by
        .split(/\s+/)
        .map((id) => doc.getElementById(id)?.textContent ?? "")
        .join(" "),
    );
    if (t) return cut(t);
  }
  const id = el.getAttribute("id");
  if (id) {
    const label = Array.from(doc.querySelectorAll("label")).find((l) => l.htmlFor === id);
    const t = clean(label?.textContent);
    if (t) return cut(t);
  }
  const wrap = el.closest("label");
  if (wrap && wrap !== el) {
    const t = clean(wrap.textContent);
    if (t) return cut(t);
  }
  const ph = clean(el.getAttribute("placeholder"));
  if (ph) return cut(ph);
  const tag = el.tagName.toLowerCase();
  if (tag === "input") {
    const v = clean((el as HTMLInputElement).value);
    const type = (el.getAttribute("type") ?? "").toLowerCase();
    if (v && ["button", "submit", "reset"].includes(type)) return cut(v);
  }
  const title = clean(el.getAttribute("title") ?? el.getAttribute("alt"));
  const text = clean(el.textContent);
  if (tag !== "input" && tag !== "select" && tag !== "textarea" && text) return cut(text);
  return cut(title || clean(el.getAttribute("name")));
}

function describe(el: Element, ref: string): PageElement {
  const out: PageElement = { ref, role: roleOf(el), name: nameOf(el) };
  const tag = el.tagName.toLowerCase();
  if (tag === "select") {
    const sel = el as HTMLSelectElement;
    out.options = Array.from(sel.options).map((o) => clean(o.textContent) || o.value);
    out.value = clean(sel.selectedOptions[0]?.textContent) || sel.value;
  } else if (tag === "input" || tag === "textarea") {
    const input = el as HTMLInputElement;
    const t = (input.type ?? "").toLowerCase();
    if (t === "checkbox" || t === "radio") out.value = input.checked ? "checked" : "unchecked";
    else if (t === "file") {
      // só nomes dos arquivos anexados: o agente precisa saber se um campo obrigatório já foi preenchido
      const names = Array.from(input.files ?? []).map((f) => f.name);
      if (names.length) out.value = names.join(", ");
    } else if (!isSensitiveField(el) && input.value) out.value = input.value;
  }
  if ((el as HTMLInputElement).required || el.getAttribute("aria-required") === "true") {
    out.required = true;
  }
  return out;
}

export function extractText(doc: Document, requireLayout = false): string {
  const root = doc.querySelector("main") ?? doc.body;
  if (!root) return "";
  const parts: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === 3) {
      const t = clean(node.nodeValue);
      if (t) parts.push(t);
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node as Element;
    if (SKIP_TEXT.has(el.tagName.toUpperCase()) || isRadarUi(el)) return;
    if (!isVisible(el, requireLayout)) return;
    for (const child of Array.from(el.childNodes)) walk(child);
  };
  walk(root);
  return parts.join(" ");
}

/** Gera o snapshot enxuto; marca cada elemento com data-radar-ref="eN". */
export function buildSnapshot(doc: Document, opts: SnapshotOptions = {}): SnapshotResult {
  const requireLayout = opts.requireLayout ?? false;
  const maxChars = opts.maxChars ?? DEFAULT_MAX_CHARS;
  const text = extractText(doc, requireLayout);

  const blocked = detectBlock(doc, text);
  if (blocked) return { blocked };

  for (const old of Array.from(doc.querySelectorAll(`[${REF_ATTR}]`))) {
    old.removeAttribute(REF_ATTR);
  }
  const elements: PageElement[] = [];
  const root = doc.documentElement;
  const epoch = Number(root.getAttribute(EPOCH_ATTR) ?? "0") + 1;
  root.setAttribute(EPOCH_ATTR, String(epoch));
  const mk = (i: number) => `s${epoch}e${i}`;
  let n = 0;
  for (const el of Array.from(doc.querySelectorAll(INTERACTIVE))) {
    if (isRadarUi(el)) continue;
    if (el instanceof (doc.defaultView?.HTMLInputElement ?? Object)) {
      const t = (el as HTMLInputElement).type;
      if (t === "hidden") continue;
      // Inputs de arquivo costumam ficar escondidos atrás de um botão; mantemos.
      if (t === "file") {
        n += 1;
        el.setAttribute(REF_ATTR, mk(n));
        elements.push(describe(el, mk(n)));
        continue;
      }
    }
    if (!isVisible(el, requireLayout)) continue;
    n += 1;
    const ref = mk(n);
    el.setAttribute(REF_ATTR, ref);
    const d = describe(el, ref);
    // Campo travado continua visível para o agente (com o valor), marcado como desabilitado.
    elements.push((el as HTMLInputElement).disabled ? { ...d, disabled: true } : d);
  }

  const truncated = text.length > maxChars;
  return {
    snapshot: {
      url: doc.location?.href ?? "",
      title: doc.title,
      text: truncated ? text.slice(0, maxChars) : text,
      elements,
      truncated,
    },
  };
}
