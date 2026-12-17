import { describe, expect, it, vi } from "vitest";
import { createAgentApi } from "../lib/agent-api";
import { DebuggerUnavailableError } from "../lib/cdp";
import { uploadWithDebugger } from "../lib/input";
import { assertClickAllowed } from "../lib/review";

describe("assertClickAllowed", () => {
  it("recusa sem resposta do agente", () => {
    expect(() => assertClickAllowed(undefined)).toThrow(/clique cancelado/);
    expect(() => assertClickAllowed(null)).toThrowError(
      expect.objectContaining({ code: "NO_AGENT" }),
    );
  });
  it("recusa envio final", () => {
    expect(() => assertClickAllowed(true)).toThrowError(
      expect.objectContaining({ code: "REVIEW_REQUIRED" }),
    );
  });
  it("libera quando false", () => {
    expect(() => assertClickAllowed(false)).not.toThrow();
  });
});

describe("clickFallback", () => {
  const setup = (html: string) => {
    document.body.innerHTML = html;
    return createAgentApi(document);
  };
  it("clica em botão comum", () => {
    const api = setup('<button data-radar-ref="e1">Abrir menu</button>');
    const spy = vi.fn();
    document.querySelector("button")?.addEventListener("click", spy);
    expect(api.clickFallback("e1")).toBe(true);
    expect(spy).toHaveBeenCalled();
  });
  it("recusa envio final", () => {
    const api = setup(
      '<form><button data-radar-ref="e1" type="submit">Enviar candidatura</button></form>',
    );
    const spy = vi.fn();
    document.querySelector("button")?.addEventListener("click", spy);
    expect(() => api.clickFallback("e1")).toThrow(/envio final/);
    expect(spy).not.toHaveBeenCalled();
  });
  it("ref obsoleto dá erro claro", () => {
    const api = setup("<p>nada</p>");
    expect(() => api.clickFallback("e9")).toThrow(/obsoleto/);
  });
});

describe("uploadWithDebugger com debugger indisponível", () => {
  it("vira UPLOAD_UNAVAILABLE amigável", async () => {
    await expect(
      uploadWithDebugger(async () => {
        throw new DebuggerUnavailableError("DevTools aberto");
      }),
    ).rejects.toMatchObject({
      code: "UPLOAD_UNAVAILABLE",
      message: expect.stringContaining("debugger"),
    });
  });
});
