import { SearchQuery } from "@radar/contracts";
import { describe, expect, it } from "vitest";
import { GithubListsSource, parseIssueTitle } from "../src/github-lists.js";
import { HttpClient } from "../src/http.js";
import { FakeClock, fakeFetch, fixture } from "./helpers.js";

describe("parseIssueTitle", () => {
  it("lê tag de modo, empresa após 'na'", () => {
    expect(parseIssueTitle("[Remoto] Estágio em Engenharia de IA · Python na hsnlabs")).toEqual({
      title: "Estágio em Engenharia de IA · Python",
      company: "hsnlabs",
      city: null,
      uf: null,
      mode: "remoto",
    });
  });
  it("lê cidade + modo na mesma tag e deduz UF", () => {
    expect(
      parseIssueTitle("[São Paulo - Híbrido] Forward Deployed Engineer na hsnlabs"),
    ).toMatchObject({
      city: "São Paulo",
      uf: "SP",
      mode: "hibrido",
    });
  });
  it("lê empresa após traço e cidade/UF", () => {
    expect(
      parseIssueTitle("[Remote] Senior Backend Engineer (Kotlin): Real-Time Data - Scanz"),
    ).toMatchObject({
      company: "Scanz",
      mode: "remoto",
    });
    expect(parseIssueTitle("[Campinas/SP] Dev PHP na Acme")).toMatchObject({
      city: "Campinas",
      uf: "SP",
    });
  });
  it("sem tags nem empresa mantém o título", () => {
    expect(parseIssueTitle("Desenvolvedor Laravel")).toEqual({
      title: "Desenvolvedor Laravel",
      company: null,
      city: null,
      uf: null,
      mode: "desconhecido",
    });
  });
});

describe("GithubListsSource", () => {
  function setup(token?: string) {
    const clock = new FakeClock();
    const f = fakeFetch([{ body: fixture("github-issues.json") }]);
    const http = new HttpClient({ fetch: f.fetch, clock, random: () => 0 });
    const source = new GithubListsSource(http, () => clock.now(), {
      repos: ["backend-br/vagas"],
      ...(token ? { token } : {}),
    });
    return { source, calls: f.calls };
  }

  it("filtra por palavra-chave e mapeia issues", async () => {
    const { source, calls } = setup();
    const jobs = await source.search(SearchQuery.parse({ keywords: ["estágio"] }));
    expect(calls[0]?.url).toBe(
      "https://api.github.com/repos/backend-br/vagas/issues?state=open&per_page=50",
    );
    expect(calls[0]?.headers.authorization).toBeUndefined();
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      id: "github:backend-br/vagas#12508",
      company: "hsnlabs",
      mode: "remoto",
      url: "https://github.com/backend-br/vagas/issues/12508",
    });
  });

  it("envia token quando informado", async () => {
    const { source, calls } = setup("tok");
    await source.search(SearchQuery.parse({ keywords: ["python"] }));
    expect(calls[0]?.headers.authorization).toBe("Bearer tok");
  });

  it("remoteOnly descarta híbrido/presencial", async () => {
    const { source } = setup();
    const jobs = await source.search(SearchQuery.parse({ keywords: ["python"], remoteOnly: true }));
    expect(jobs.every((j) => j.mode === "remoto")).toBe(true);
    expect(jobs.length).toBeGreaterThan(0);
  });

  const issue = (over: Record<string, unknown>) => ({
    number: 1,
    title: "[Remoto] Dev PHP na Acme",
    html_url: "https://github.com/backend-br/vagas/issues/1",
    created_at: "2026-12-10T10:00:00Z",
    body: "Vaga PHP",
    labels: [],
    ...over,
  });
  async function collect(issues: unknown[]) {
    const clock = new FakeClock();
    const f = fakeFetch([{ body: JSON.stringify(issues) }]);
    const http = new HttpClient({ fetch: f.fetch, clock, random: () => 0 });
    const source = new GithubListsSource(http, () => clock.now(), { repos: ["backend-br/vagas"] });
    return source.search(SearchQuery.parse({ keywords: ["php"] }));
  }

  it("guarda a data de criação da issue como publishedAt", async () => {
    const [job] = await collect([issue({})]);
    expect(job?.publishedAt).toBe("2026-12-10T10:00:00.000Z");
  });

  it.each([
    ["issue fechada", { state: "closed" }],
    ["Recebimento Encerrado no corpo", { body: "PHP\n\n**Recebimento Encerrado**" }],
    ["vaga encerrada no corpo", { body: "PHP. Vaga encerrada." }],
    ["vaga preenchida no corpo", { body: "PHP - vaga preenchida, obrigado" }],
    ["inscrições encerradas no corpo", { body: "PHP, inscrições encerradas" }],
    ["label encerrada", { labels: [{ name: "Encerrada" }] }],
    ["label closed", { labels: ["closed"] }],
  ])("ignora %s", async (_nome, over) => {
    expect(
      await collect([issue(over), issue({ number: 2, html_url: "https://x/2" })]),
    ).toHaveLength(1);
  });
});
