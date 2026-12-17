import { SearchQuery } from "@radar/contracts";
import { BlockedError } from "@radar/core";
import { describe, expect, it } from "vitest";
import { GupySource } from "../src/gupy.js";
import { HttpClient } from "../src/http.js";
import { FakeClock, fakeFetch, fixture } from "./helpers.js";

const EMPTY =
  '<script id="__NEXT_DATA__" type="application/json">{"props":{"pageProps":{"initialJobList":{"data":[],"pagination":{"total":0}}}}}</script>';

function setup(responder: Parameters<typeof fakeFetch>[0]) {
  const clock = new FakeClock();
  const f = fakeFetch(responder);
  const http = new HttpClient({
    fetch: f.fetch,
    clock,
    random: () => 0,
    hostPacing: { "portal.gupy.io": { minIntervalMs: 4000, jitterMs: 1000 } },
  });
  return { source: new GupySource(http, () => clock.now()), clock, calls: f.calls };
}

describe("GupySource", () => {
  it("mapeia os campos reais da Gupy", async () => {
    const { source, calls } = setup((_u, n) => ({
      body: n === 0 ? fixture("gupy-page.html") : EMPTY,
    }));
    const jobs = await source.search(SearchQuery.parse({ keywords: ["desenvolvedor php"] }));
    expect(calls[0]?.url).toBe("https://portal.gupy.io/job-search/term=desenvolvedor%20php?page=1");
    expect(jobs).toHaveLength(3);
    const remote = jobs.find((j) => j.sourceId === "12984820");
    expect(remote).toMatchObject({
      id: "gupy:12984820",
      source: "gupy",
      sourceId: "12984820",
      title: "Desenvolvedor Fullstack SR (PHP e React)",
      company: "Join | Creative Tech",
      mode: "remoto",
      contract: "CLT",
      city: null,
      uf: null,
      collectedAt: "2026-12-15T12:00:00.000Z",
      publishedAt: "2026-12-03T22:40:01.428Z",
    });
    expect(remote?.description).not.toContain("&nbsp;");
    const hybrid = jobs.find((j) => j.mode === "hibrido");
    expect(hybrid).toMatchObject({ city: "São Paulo", uf: "SP", contract: "PJ" });
  });

  it("espera 4s entre páginas e para na página vazia", async () => {
    const { source, clock, calls } = setup((_u, n) => ({
      body: n === 0 ? fixture("gupy-page.html") : EMPTY,
    }));
    await source.search(SearchQuery.parse({ keywords: ["php"] }));
    expect(calls.map((c) => c.url.slice(-6))).toEqual(["page=1", "page=2"]);
    expect(clock.sleeps).toEqual([4000]);
  });

  it("respeita limit", async () => {
    const { source, calls } = setup([{ body: fixture("gupy-page.html") }]);
    const jobs = await source.search(SearchQuery.parse({ keywords: ["php", "laravel"], limit: 2 }));
    expect(jobs).toHaveLength(2);
    // cota por palavra-chave: no máximo uma página por palavra neste caso
    expect(calls.length).toBeLessThanOrEqual(2);
  });

  it("deduplica entre palavras-chave e aplica ritmo", async () => {
    const { source, clock } = setup((_u, n) => ({
      body: n % 2 === 0 ? fixture("gupy-page.html") : EMPTY,
    }));
    const jobs = await source.search(SearchQuery.parse({ keywords: ["php", "laravel"] }));
    expect(new Set(jobs.map((j) => j.id)).size).toBe(jobs.length);
    expect(jobs).toHaveLength(3);
    expect(clock.sleeps.length).toBeGreaterThan(0);
    expect(clock.sleeps.every((ms) => ms === 4000)).toBe(true);
  });

  it("429 vira BlockedError sem repetir", async () => {
    const { source, calls } = setup([{ status: 429, body: "" }]);
    await expect(source.search(SearchQuery.parse({ keywords: ["php"] }))).rejects.toBeInstanceOf(
      BlockedError,
    );
    expect(calls).toHaveLength(1);
  });

  it("página sem __NEXT_DATA__ é tratada como bloqueio", async () => {
    const { source } = setup([{ body: "<html><body>ok</body></html>" }]);
    await expect(source.search(SearchQuery.parse({ keywords: ["php"] }))).rejects.toBeInstanceOf(
      BlockedError,
    );
  });

  it("para quando a página não traz ids novos (paginação travada)", async () => {
    const { source, calls } = setup([{ body: fixture("gupy-page.html") }]);
    const jobs = await source.search(SearchQuery.parse({ keywords: ["php"] }));
    expect(calls).toHaveLength(2);
    expect(jobs).toHaveLength(3);
  });

  it("remoteOnly filtra antes de contar para o limit", async () => {
    const { source } = setup([{ body: fixture("gupy-page.html") }]);
    const jobs = await source.search(
      SearchQuery.parse({ keywords: ["php"], remoteOnly: true, limit: 3 }),
    );
    expect(jobs.length).toBeGreaterThan(0);
    expect(jobs.every((j) => j.mode !== "hibrido" && j.mode !== "presencial")).toBe(true);
  });

  it("ignora item inválido e expõe aviso", async () => {
    const html = fixture("gupy-page.html").replace('"data": [', '"data": [{"id":"ruim"},');
    const { source } = setup((_u, n) => ({ body: n === 0 ? html : EMPTY }));
    const jobs = await source.search(SearchQuery.parse({ keywords: ["php"] }));
    expect(jobs).toHaveLength(3);
    expect(source.warnings).toHaveLength(1);
  });

  it("JSON quebrado vira erro claro", async () => {
    const { source } = setup([
      { body: '<script id="__NEXT_DATA__" type="application/json">{oops</script>' },
    ]);
    await expect(source.search(SearchQuery.parse({ keywords: ["php"] }))).rejects.toThrow(
      /JSON inválido/,
    );
  });

  it("usa a cidade para a UF quando o estado vem vazio", async () => {
    const html = fixture("gupy-page.html").replace('"state": "São Paulo"', '"state": ""');
    const { source } = setup((_u, n) => ({ body: n === 0 ? html : EMPTY }));
    const jobs = await source.search(SearchQuery.parse({ keywords: ["php"] }));
    expect(jobs.find((j) => j.city === "São Paulo")?.uf).toBe("SP");
  });
});

// Páginas sintéticas: cada vaga vem de um molde real da fixture; `days` = idade em dias (hoje = 2026-12-15).
const template = (() => {
  const m = /<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s.exec(fixture("gupy-page.html"));
  return JSON.parse(m?.[1] ?? "{}").props.pageProps.initialJobList.data[0];
})();
const DAY = 86_400_000;
const NOW = Date.parse("2026-12-15T12:00:00.000Z");
const gupyJob = (id: number, days: number, extra: Record<string, unknown> = {}) => ({
  ...template,
  id,
  name: `Vaga ${id}`,
  jobUrl: `https://x.gupy.io/job/${id}`,
  publishedDate: new Date(NOW - days * DAY).toISOString(),
  ...extra,
});
const page = (jobs: unknown[], total = 1000) =>
  `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
    props: { pageProps: { initialJobList: { data: jobs, pagination: { total } } } },
  })}</script>`;

describe("GupySource: as vagas mais novas de cada palavra vêm primeiro", () => {
  it("com limite curto, pega a mais nova entre todas as palavras (não só da primeira)", async () => {
    const { source } = setup((url) => ({
      body: url.includes("react")
        ? page([gupyJob(900, 0), gupyJob(901, 3)])
        : page([gupyJob(1, 20), gupyJob(2, 21), gupyJob(3, 22)]),
    }));
    const jobs = await source.search(SearchQuery.parse({ keywords: ["node", "react"], limit: 3 }));
    expect(jobs.map((j) => j.sourceId)).toEqual(["900", "901", "1"]);
  });

  it("lê a primeira página de todas as palavras antes de aprofundar qualquer uma", async () => {
    const { source, calls } = setup((url) => ({
      body: page(url.includes("page=1") ? [gupyJob(Math.floor(Math.random() * 1e9), 1)] : []),
    }));
    await source.search(SearchQuery.parse({ keywords: ["a", "b", "c"], limit: 200 }));
    expect(calls.slice(0, 3).every((c) => c.url.endsWith("page=1"))).toBe(true);
  });

  it("não perde o que já coletou quando uma palavra seguinte é bloqueada", async () => {
    const { source } = setup((url) =>
      url.includes("php") ? { status: 429, body: "" } : { body: page([gupyJob(7, 1)], 1) },
    );
    const jobs = await source.search(SearchQuery.parse({ keywords: ["node", "php"] }));
    expect(jobs.map((j) => j.sourceId)).toEqual(["7"]);
    expect(source.warnings.join(" ")).toMatch(/bloque/i);
  });
});

describe("GupySource: vagas velhas ou inativas", () => {
  it("descarta vagas com mais de 30 dias e para de paginar ao chegar nelas", async () => {
    const { source, calls } = setup([
      { body: page([gupyJob(1, 2), gupyJob(2, 120)]) },
      { body: page([gupyJob(3, 150)]) },
    ]);
    const jobs = await source.search(SearchQuery.parse({ keywords: ["php"] }));
    expect(jobs.map((j) => j.sourceId)).toEqual(["1"]);
    expect(calls).toHaveLength(1);
  });

  it.each([
    [
      "jobUrl com &inactive",
      { jobUrl: "https://x.gupy.io/job/5?jobBoardSource=gupy_portal&inactive" },
    ],
    ["careerPageUrl com inactive", { careerPageUrl: "https://x.gupy.io/?inactive=true" }],
    ["isActive falso", { isActive: false }],
    ["status encerrado", { status: "closed" }],
  ])("descarta vaga inativa: %s", async (_nome, extra) => {
    const { source } = setup([{ body: page([gupyJob(5, 1, extra), gupyJob(6, 1)], 2) }]);
    const jobs = await source.search(SearchQuery.parse({ keywords: ["php"] }));
    expect(jobs.map((j) => j.sourceId)).toEqual(["6"]);
  });
});
