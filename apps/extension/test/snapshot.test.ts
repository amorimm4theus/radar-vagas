import { beforeEach, describe, expect, it } from "vitest";
import { removeOverlay } from "../lib/overlay";
import { showHumanReview } from "../lib/review";
import { buildSnapshot, nameOf, roleOf } from "../lib/snapshot";

function page(html: string) {
  document.documentElement.removeAttribute("data-radar-epoch");
  document.title = "Vaga";
  document.body.innerHTML = html;
}
const snap = (maxChars?: number) => {
  const r = buildSnapshot(document, { maxChars });
  if ("blocked" in r) throw new Error(`bloqueado: ${r.blocked}`);
  return r.snapshot;
};

describe("buildSnapshot", () => {
  beforeEach(() => page(""));

  it("lista só elementos interativos visíveis, com refs sequenciais", () => {
    page(`
      <main><h1>Dev PHP</h1><p>Vaga remota</p>
      <a href="/x">Ver mais</a>
      <a>sem href</a>
      <button style="display:none">Oculto</button>
      <div hidden><input id="h" /></div>
      <input type="hidden" name="csrf" value="t" />
      <button disabled>Desabilitado</button>
      <div role="button">Botão ARIA</div>
      <span>texto solto</span></main>`);
    const s = snap();
    // Campos travados aparecem (com disabled) para o agente saber que já estão preenchidos.
    expect(s.elements.map((e) => [e.role, e.name, Boolean(e.disabled)])).toEqual([
      ["link", "Ver mais", false],
      ["button", "Desabilitado", true],
      ["button", "Botão ARIA", false],
    ]);
    expect(document.querySelector('[data-radar-ref="s1e1"]')?.textContent).toBe("Ver mais");
    expect(s.title).toBe("Vaga");
  });

  it("nomeia por aria-label, label[for], label envolvente e placeholder", () => {
    page(`
      <label for="n">Nome completo</label><input id="n" required />
      <input aria-label="E-mail" type="email" value="a@b.c" />
      <label>Telefone <input type="tel" /></label>
      <input placeholder="Cidade" />
      <input type="submit" value="Enviar" />`);
    const els = snap().elements;
    expect(els.map((e) => e.name)).toEqual([
      "Nome completo",
      "E-mail",
      "Telefone",
      "Cidade",
      "Enviar",
    ]);
    expect(els[0]?.required).toBe(true);
    expect(els[1]?.value).toBe("a@b.c");
    expect(els[4]?.role).toBe("button");
  });

  it("limita nomes a 80 caracteres", () => {
    page(`<button>${"x".repeat(200)}</button>`);
    expect(snap().elements[0]?.name).toHaveLength(80);
  });

  it("lista opções e valor do select, e estado de checkbox", () => {
    page(`
      <label for="s">Nível</label>
      <select id="s"><option value="jr">Júnior</option><option value="sr" selected>Sênior</option></select>
      <input type="checkbox" aria-label="Aceito" checked />`);
    const [sel, chk] = snap().elements;
    expect(sel).toMatchObject({ role: "combobox", options: ["Júnior", "Sênior"], value: "Sênior" });
    expect(chk).toMatchObject({ role: "checkbox", value: "checked" });
  });

  it("não vaza senha e mantém input file mesmo escondido", () => {
    page(`<input type="password" aria-label="Senha" value="abc" />
      <input type="file" aria-label="Currículo" style="display:none" />`);
    const [pw, file] = snap().elements;
    expect(pw).not.toHaveProperty("value");
    expect(file).toMatchObject({ role: "file", name: "Currículo" });
  });

  it("trunca o texto e ignora script/style", () => {
    page(`<main><script>var a=1</script><style>p{}</style><p>${"palavra ".repeat(100)}</p></main>`);
    const s = snap(50);
    expect(s.text).toHaveLength(50);
    expect(s.truncated).toBe(true);
    expect(s.text).not.toContain("var a");
    expect(snap().truncated).toBe(false);
  });

  it("refaz as refs a cada snapshot", () => {
    page(`<button id="a">A</button><button id="b">B</button>`);
    snap();
    document.getElementById("a")?.remove();
    snap();
    expect(document.getElementById("b")?.getAttribute("data-radar-ref")).toBe("s2e1");
    expect(document.querySelector('[data-radar-ref="s1e2"]')).toBeNull();
  });

  it("devolve blocked quando há CAPTCHA", () => {
    page(`<iframe src="https://www.google.com/recaptcha/api2/anchor"></iframe><button>Ok</button>`);
    const r = buildSnapshot(document);
    expect(r).toHaveProperty("blocked");
  });
});

describe("dados sensíveis e texto", () => {
  it("não expõe valor de campos sensíveis nem revela se estão preenchidos", () => {
    page(`
      <input type="text" autocomplete="cc-number" aria-label="Cartão" value="4111" />
      <input autocomplete="one-time-code" aria-label="Código" value="123456" />
      <input name="cpf" aria-label="Doc" value="123.456.789-00" />
      <input id="user_token" aria-label="T" value="abc" />
      <input type="password" aria-label="Senha" />
      <input aria-label="Cidade" value="Sorocaba" />`);
    const els = snap().elements;
    for (const e of els.slice(0, 5)) expect(e).not.toHaveProperty("value");
    expect(els[5]?.value).toBe("Sorocaba");
  });

  it("o texto principal não inclui conteúdo de inputs, textarea e select", () => {
    page(
      `<main><p>Oi</p><textarea>segredo na textarea</textarea><select><option>opção x</option></select></main>`,
    );
    expect(snap().text).toBe("Oi");
  });

  it("ignora o toast de revisão real (shadow fechado), não um div com o mesmo id", () => {
    page(`<main><p>Oi</p></main>`);
    showHumanReview(document, "Revise");
    const s = snap();
    expect(s.elements).toEqual([]);
    expect(s.text).toBe("Oi");
    removeOverlay(document);
  });
});

describe("roleOf / nameOf", () => {
  it("usa role explícito antes do implícito", () => {
    page(`<a href="#" role="button">x</a>`);
    expect(roleOf(document.querySelector("a") as Element)).toBe("button");
  });
  it("aria-labelledby", () => {
    page(`<span id="l">Cargo desejado</span><input aria-labelledby="l" />`);
    expect(nameOf(document.querySelector("input") as Element)).toBe("Cargo desejado");
  });
});
