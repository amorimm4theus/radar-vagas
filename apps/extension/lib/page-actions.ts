/**
 * Funções que rodam DENTRO da página (via content script ou Runtime.callFunctionOn).
 * Precisam ser autocontidas: sem referências a variáveis externas.
 */

/** Fallback de preenchimento sem debugger: setter nativo + eventos input/change. */
export function setNativeValue(this: Element, value: string): boolean {
  const el = this as HTMLInputElement | HTMLTextAreaElement;
  const proto =
    el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (!setter) return false;
  setter.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

/** Escolhe a opção por texto ou value (exato, depois parcial) e dispara input/change. */
export function chooseOption(this: Element, option: string): boolean {
  const sel = this as HTMLSelectElement;
  const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
  const want = norm(option);
  const opts = Array.from(sel.options);
  const hit =
    opts.find((o) => o.value === option || norm(o.text) === want) ??
    opts.find((o) => norm(o.text).includes(want));
  if (!hit) return false;
  sel.value = hit.value;
  sel.dispatchEvent(new Event("input", { bubbles: true }));
  sel.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

/** Foca e seleciona o conteúdo para que o insertText substitua o valor atual. */
export function focusAndSelect(this: Element): boolean {
  const el = this as HTMLInputElement;
  el.focus();
  if (typeof el.select === "function") el.select();
  return true;
}

/** Dispara change (e input) depois do insertText. */
export function fireChange(this: Element): boolean {
  this.dispatchEvent(new Event("input", { bubbles: true }));
  this.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}
