import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, buildQuery, listJobs, startCollect } from "./client";

afterEach(() => vi.unstubAllGlobals());

describe("buildQuery", () => {
  it("retorna string vazia sem parâmetros", () => {
    expect(buildQuery({})).toBe("");
  });
  it("ignora undefined, null e vazios e codifica valores", () => {
    expect(buildQuery({ a: "x y", b: undefined, c: null, d: "", e: 0, f: false })).toBe(
      "?a=x+y&e=0&f=false",
    );
  });
});

describe("listJobs", () => {
  it("chama /api/jobs com a query do filtro e limit", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ items: [], total: 0 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await listJobs({ text: "php", status: ["nova", "enviada"], offset: 25 }, 25);
    const url = String(fetchMock.mock.calls[0]?.[0]);
    expect(url).toContain("/api/jobs?");
    expect(url).toContain("text=php");
    expect(url).toContain("status=nova%2Cenviada");
    expect(url).toContain("limit=25");
    expect(url).toContain("offset=25");
  });
});

describe("erros", () => {
  it("lança ApiError com status (409 na coleta)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: "coleta em andamento" }), {
          status: 409,
          headers: { "content-type": "application/json" },
        }),
      ),
    );
    const err = await startCollect({
      keywords: ["php"],
      cities: [],
      remoteOnly: false,
      limit: 10,
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(409);
    expect((err as ApiError).message).toBe("coleta em andamento");
  });
});
