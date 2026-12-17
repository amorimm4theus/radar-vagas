import { BlockedError } from "@radar/core";
import { describe, expect, it } from "vitest";
import { HttpClient, HttpError, USER_AGENT } from "../src/http.js";
import { FakeClock, fakeFetch } from "./helpers.js";

const opts = { source: "teste" };

function client(
  responses: Parameters<typeof fakeFetch>[0],
  extra: Partial<ConstructorParameters<typeof HttpClient>[0]> = {},
) {
  const clock = new FakeClock();
  const f = fakeFetch(responses);
  const http = new HttpClient({ fetch: f.fetch, clock, random: () => 0.5, ...extra });
  return { http, clock, calls: f.calls };
}

describe("HttpClient", () => {
  it("envia User-Agent descritivo", async () => {
    const { http, calls } = client([{ body: "{}" }]);
    await http.getJson("https://a.test/x", opts);
    expect(calls[0]?.headers["user-agent"]).toBe(USER_AGENT);
    expect(USER_AGENT).toContain("RadarDeVagas/0.1");
  });

  it.each([429, 403, 999])("HTTP %i vira BlockedError sem nova tentativa", async (status) => {
    const { http, calls, clock } = client([{ status, body: "no" }]);
    await expect(http.getText("https://a.test/x", opts)).rejects.toBeInstanceOf(BlockedError);
    expect(calls).toHaveLength(1);
    expect(clock.sleeps).toEqual([]);
  });

  it("página de CAPTCHA com status 200 vira BlockedError", async () => {
    const { http, calls } = client([
      { body: "<html><head><title>Just a moment...</title></head></html>" },
    ]);
    await expect(http.getText("https://a.test/x", opts)).rejects.toBeInstanceOf(BlockedError);
    expect(calls).toHaveLength(1);
  });

  it("faz backoff exponencial em 5xx e para após 2 tentativas extras", async () => {
    const { http, calls, clock } = client([{ status: 503, body: "" }], {
      backoffBaseMs: 1000,
      defaultPacing: { minIntervalMs: 0, jitterMs: 0 },
    });
    await expect(http.getText("https://a.test/x", opts)).rejects.toBeInstanceOf(HttpError);
    expect(calls).toHaveLength(3);
    expect(clock.sleeps).toEqual([1000, 2000]);
  });

  it("recupera após erro de rede", async () => {
    let n = 0;
    const clock = new FakeClock();
    const http = new HttpClient({
      clock,
      defaultPacing: { minIntervalMs: 0, jitterMs: 0 },
      fetch: (async () => {
        if (n++ === 0) throw new TypeError("fetch failed");
        return new Response("ok");
      }) as typeof fetch,
    });
    await expect(http.getText("https://a.test/x", opts)).resolves.toBe("ok");
    expect(n).toBe(2);
  });

  it("não repete 404", async () => {
    const { http, calls } = client([{ status: 404, body: "" }]);
    await expect(http.getText("https://a.test/x", opts)).rejects.toMatchObject({ status: 404 });
    expect(calls).toHaveLength(1);
  });

  it("respeita intervalo mínimo com jitter por host", async () => {
    const { http, clock } = client([{ body: "{}" }], {
      defaultPacing: { minIntervalMs: 4000, jitterMs: 1000 },
    });
    await http.getText("https://a.test/1", opts);
    await http.getText("https://a.test/2", opts);
    await http.getText("https://b.test/1", opts); // outro host, sem espera
    expect(clock.sleeps).toEqual([4500]);
  });

  it("usa pacing específico do host", async () => {
    const { http, clock } = client([{ body: "{}" }], {
      hostPacing: { "slow.test": { minIntervalMs: 10_000, jitterMs: 0 } },
    });
    await http.getText("https://slow.test/1", opts);
    await http.getText("https://slow.test/2", opts);
    expect(clock.sleeps).toEqual([10_000]);
  });

  it("página de verificação em resposta 5xx vira BlockedError sem retry", async () => {
    const { http, calls } = client([
      {
        status: 503,
        body: "<html><head><title>Attention Required! | Cloudflare</title></head></html>",
      },
    ]);
    await expect(http.getText("https://a.test/x", opts)).rejects.toBeInstanceOf(BlockedError);
    expect(calls).toHaveLength(1);
  });

  it("chamadas concorrentes ao mesmo host reservam janelas distintas", async () => {
    const { http, clock } = client([{ body: "{}" }], {
      defaultPacing: { minIntervalMs: 4000, jitterMs: 0 },
    });
    await Promise.all([1, 2, 3].map((n) => http.getText(`https://a.test/${n}`, opts)));
    // o relógio falso avança a cada sleep; o total tem de ser 2 janelas completas
    expect(clock.sleeps.reduce((a, b) => a + b, 0)).toBe(8000);
  });
});
