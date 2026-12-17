import { describe, expect, it, vi } from "vitest";
import { createAgentApi } from "../lib/agent-api";
import { assertAutoSubmitAllowed, enabledDomains, serverFetchAllowed } from "../lib/auto-submit";

const yes = vi.fn(async () => ({ allowed: true }));

describe("assertAutoSubmitAllowed", () => {
  it("libera quando a aba é do domínio e o servidor confirma", async () => {
    yes.mockClear();
    await expect(
      assertAutoSubmitAllowed("https://acme.gupy.io/jobs/1", "gupy.io", yes),
    ).resolves.toBe("gupy.io");
    expect(yes).toHaveBeenCalledWith("gupy.io", "https://acme.gupy.io/jobs/1");
  });
  it("recusa sem consultar o servidor em sites proibidos, imitações e http", async () => {
    for (const url of [
      "https://www.linkedin.com/jobs/1",
      "https://gupy.io.evil.com/x",
      "http://acme.gupy.io/x",
      "about:blank",
      undefined,
    ]) {
      yes.mockClear();
      await expect(assertAutoSubmitAllowed(url, "gupy.io", yes), String(url)).rejects.toMatchObject(
        {
          code: "AUTO_SUBMIT_DENIED",
        },
      );
      expect(yes).not.toHaveBeenCalled();
    }
  });
  it("recusa se o domínio pedido não é o da aba", async () => {
    await expect(
      assertAutoSubmitAllowed("https://jobs.lever.co/a", "gupy.io", yes),
    ).rejects.toMatchObject({ code: "AUTO_SUBMIT_DENIED" });
  });
  it("recusa quando o servidor nega ou está fora do ar", async () => {
    await expect(
      assertAutoSubmitAllowed("https://a.gupy.io/x", "gupy.io", async () => ({
        allowed: false,
        reason: "limite diário de 10 atingido",
      })),
    ).rejects.toThrow(/limite diário/);
    await expect(
      assertAutoSubmitAllowed("https://a.gupy.io/x", "gupy.io", async () => {
        throw new Error("rede");
      }),
    ).rejects.toThrow(/servidor/);
  });
});

describe("serverFetchAllowed e selo", () => {
  it("manda a URL da aba ao servidor para o portão de nota (modo volume)", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ allowed: true })));
    await serverFetchAllowed("http://127.0.0.1:4319", f as never)(
      "gupy.io",
      "https://a.gupy.io/jobs/1/apply",
    );
    expect(f).toHaveBeenCalledWith(
      "http://127.0.0.1:4319/api/auto-submit/allowed?domain=gupy.io&url=https%3A%2F%2Fa.gupy.io%2Fjobs%2F1%2Fapply",
    );
  });
  it("manda o jobId da tarefa ao servidor", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ allowed: true })));
    await serverFetchAllowed("http://127.0.0.1:4319", f as never)("gupy.io", undefined, "j 1");
    expect(f).toHaveBeenCalledWith(
      "http://127.0.0.1:4319/api/auto-submit/allowed?domain=gupy.io&jobId=j%201",
    );
  });
  it("assertAutoSubmitAllowed repassa o jobId ao servidor", async () => {
    const f = vi.fn(async () => ({ allowed: true }));
    await assertAutoSubmitAllowed("https://acme.gupy.io/candidates/1", "gupy.io", f, "j1");
    expect(f).toHaveBeenCalledWith("gupy.io", "https://acme.gupy.io/candidates/1", "j1");
  });
  it("chama GET /api/auto-submit/allowed e só aceita allowed === true", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ allowed: "true" })));
    const r = await serverFetchAllowed("http://127.0.0.1:4319", f as never)("gupy.io");
    expect(f).toHaveBeenCalledWith("http://127.0.0.1:4319/api/auto-submit/allowed?domain=gupy.io");
    expect(r.allowed).toBe(false);
  });
  it("enabledDomains lista só os ligados, sem repetir", async () => {
    const check = async (d: string) => ({ allowed: d === "gupy.io" });
    expect(
      await enabledDomains(
        [
          "https://a.gupy.io/1",
          "https://b.gupy.io/2",
          "https://jobs.lever.co/x",
          "https://www.linkedin.com/",
        ],
        check,
      ),
    ).toEqual(["gupy.io"]);
  });
});

describe("clickSubmit no content script", () => {
  const setup = (html: string) => {
    document.body.innerHTML = html;
    return createAgentApi(document);
  };
  it("clica no botão final", () => {
    const api = setup('<button data-radar-ref="e1" type="submit">Enviar candidatura</button>');
    const spy = vi.fn();
    document.querySelector("button")?.addEventListener("click", spy);
    expect(api.clickSubmit("e1")).toBe(true);
    expect(spy).toHaveBeenCalled();
  });
  it("recusa botão comum", () => {
    const api = setup('<button data-radar-ref="e1">Abrir menu</button>');
    expect(() => api.clickSubmit("e1")).toThrow(/botão de envio final/);
  });
});
