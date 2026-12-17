import { describe, expect, it, vi } from "vitest";
import { overlayText } from "../lib/overlay";
import { showHumanReview } from "../lib/review";

describe("showHumanReview", () => {
  it("destaca o botão de envio, mostra toast e NÃO clica", () => {
    document.body.innerHTML = `<button id="cancel">Cancelar</button><button id="go">Enviar candidatura</button>`;
    const click = vi.fn();
    document.getElementById("go")?.addEventListener("click", click);
    const n = showHumanReview(document, "Revise os dados");
    expect(n).toBe(1);
    expect(document.getElementById("go")?.style.outline).toContain("3px");
    expect(document.getElementById("cancel")?.style.outline).toBe("");
    expect(overlayText(document)).toContain("Revise os dados");
    expect(click).not.toHaveBeenCalled();
  });
});

describe("isFinalSubmit", () => {
  it("bloqueia envio final e libera etapas intermediárias", async () => {
    const { isFinalSubmit } = await import("../lib/review");
    document.body.innerHTML = `<form>
      <button id="a" type="submit">Enviar candidatura</button>
      <button id="b" type="submit">Continuar</button>
      <button id="c">Próximo</button>
      <input id="d" type="submit" value="Avançar" />
      <input id="e" type="submit" value="Candidatar-se" />
      <button id="f"><span id="f2">Finalizar</span></button>
      <button id="g" type="button">Next</button>
      <button id="h" type="button">Apply now</button>
      <button id="i">Salvar</button>
      <button id="j" type="submit"></button>
      <button id="k">Candidatura simplificada</button></form>`;
    const g = (id: string) => document.getElementById(id) as Element;
    for (const id of ["a", "e", "f2", "h", "i", "j", "k"])
      expect(isFinalSubmit(g(id)), id).toBe(true);
    for (const id of ["b", "c", "d", "g"]) expect(isFinalSubmit(g(id)), id).toBe(false);
  });
});
