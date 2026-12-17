// Funções puras do registry: URL segura, moldura de conteúdo não confiável e formatação.
import type { PageElement, PageSnapshot } from "@radar/core";

const PRIVATE_V4 = /^(10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;

/** Só http(s) público: bloqueia file:, javascript:, data:, chrome:, localhost e IPs privados. */
export function isSafeUrl(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return false;
  const h = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local")) return false;
  if (PRIVATE_V4.test(h)) return false;
  if (h.includes(":")) return !/^(::1?$|fe80|fc|fd|::ffff)/.test(h);
  return true;
}

/** Cabeçalho reconhecido pela compactação do histórico. */
export const SNAPSHOT_HEADER = "[snapshot]";
export const DIFF_HEADER = "[snapshot-diff]";

const OPEN = "<dados_nao_confiaveis>";
const CLOSE = "</dados_nao_confiaveis>";

/** Envolve conteúdo vindo da página; remove marcações falsas para ele não escapar da moldura. */
export function untrusted(text: string): string {
  return `${OPEN}\n${text.replaceAll("<", "‹").replaceAll(">", "›")}\n${CLOSE}`;
}

export const json = (v: unknown) => JSON.stringify(v);

export const elementLine = (e: PageElement) => {
  const extra = [
    e.value ? `="${e.value}"` : "",
    e.options ? ` opts=${e.options.join("|")}` : "",
    e.required ? " *" : "",
    e.disabled ? " [travado]" : "",
  ].join("");
  return `${e.ref} ${e.role} "${e.name}"${extra}`;
};

export const domainOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

export const shortUrl = (url: string) => {
  const d = domainOf(url);
  return d ? `${d}/…` : url.slice(0, 40);
};

export const clip = (s: string, n = 40) => (s.length > n ? `${s.slice(0, n)}…` : s);

/** Campos obrigatórios ainda vazios no snapshot (checkbox desmarcado e arquivo não anexado contam). */
export function emptyRequired(s: PageSnapshot): string[] {
  const req = s.elements.filter((e) => e.required);
  const radios = req.filter((e) => e.role === "radio");
  const radioDone = radios.some((e) => e.value === "checked");
  return req
    .filter((e) => {
      if (e.role === "radio") return !radioDone;
      if (e.role === "checkbox") return e.value !== "checked";
      return !e.value?.trim();
    })
    .map((e) => e.name || e.ref);
}
