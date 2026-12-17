import { SearchQuery } from "@radar/contracts";
import { BlockedError } from "@radar/core";
import { describe, expect, it } from "vitest";
import { createAshbySource } from "../src/ashby.js";
import { Diagnostics } from "../src/diagnostics.js";
import { createGreenhouseSource } from "../src/greenhouse.js";
import { HttpClient } from "../src/http.js";
import { createLeverSource } from "../src/lever.js";
import { FakeClock, fakeFetch, fixture } from "./helpers.js";

function setup(responder: Parameters<typeof fakeFetch>[0]) {
  const clock = new FakeClock();
  const f = fakeFetch(responder);
  const http = new HttpClient({ fetch: f.fetch, clock, random: () => 0 });
  return { http, now: () => clock.now(), calls: f.calls };
}
const q = (...keywords: string[]) => SearchQuery.parse({ keywords });

describe("Greenhouse", () => {
  it("filtra por palavra-chave, converte HTML escapado e mapeia campos", async () => {
    const { http, now, calls } = setup([{ body: fixture("greenhouse.json") }]);
    const jobs = await createGreenhouseSource(http, now, ["gitlab"]).search(q("associate"));
    expect(calls[0]?.url).toBe(
      "https://boards-api.greenhouse.io/v1/boards/gitlab/jobs?content=true",
    );
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      id: "greenhouse:8955474002",
      company: "GitLab",
      mode: "remoto",
      url: "https://job-boards.greenhouse.io/gitlab/jobs/8955474002",
      collectedAt: "2026-12-15T12:00:00.000Z",
    });
    expect(jobs[0]?.description).not.toMatch(/&lt;|<div/);
  });

  it("ignora board inexistente (404) e continua", async () => {
    const { http, now } = setup((url) =>
      url.includes("naoexiste") ? { status: 404, body: "" } : { body: fixture("greenhouse.json") },
    );
    const source = createGreenhouseSource(http, now, ["naoexiste", "gitlab"]);
    const jobs = await source.search(q("backend"));
    expect(jobs).toHaveLength(2);
    expect(source.warnings.join()).toContain("naoexiste");
  });

  it("429 vira BlockedError", async () => {
    const { http, now, calls } = setup([{ status: 429, body: "" }]);
    await expect(
      createGreenhouseSource(http, now, ["a", "b"]).search(q("x")),
    ).rejects.toBeInstanceOf(BlockedError);
    expect(calls).toHaveLength(1);
  });
});

describe("Lever", () => {
  it("filtra e mapeia", async () => {
    const { http, now, calls } = setup([{ body: fixture("lever.json") }]);
    const jobs = await createLeverSource(http, now, ["palantir"]).search(q("administrative"));
    expect(calls[0]?.url).toBe("https://api.lever.co/v0/postings/palantir?mode=json");
    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({
      source: "lever",
      company: "Palantir",
      mode: "hibrido",
      contract: "Full-time",
      city: "Singapore",
      country: "SG",
    });
    expect(jobs[0]?.id).toBe(`lever:${jobs[0]?.sourceId}`);
  });
  it("sem palavra-chave correspondente devolve vazio", async () => {
    const { http, now } = setup([{ body: fixture("lever.json") }]);
    expect(await createLeverSource(http, now, ["palantir"]).search(q("php"))).toEqual([]);
  });
});

describe("Ashby", () => {
  it("filtra, mapeia modo e remuneração", async () => {
    const { http, now, calls } = setup([{ body: fixture("ashby.json") }]);
    const jobs = await createAshbySource(http, now, ["Ashby"]).search(q("engineering manager"));
    expect(calls[0]?.url).toBe(
      "https://api.ashbyhq.com/posting-api/job-board/Ashby?includeCompensation=true",
    );
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ mode: "remoto", contract: "FullTime", city: null });
    expect(jobs[0]?.salary?.text).toContain("€150K");
  });
});

describe("tolerância por item", () => {
  it("ignora item inválido, conta e avisa", async () => {
    const board = JSON.parse(fixture("greenhouse.json")) as { jobs: unknown[] };
    board.jobs.push({ id: "quebrado" });
    const { http, now } = setup([{ body: JSON.stringify(board) }]);
    const source = createGreenhouseSource(http, now, ["gitlab"]);
    expect(await source.search(q("backend"))).toHaveLength(2);
    expect(source.warnings).toEqual(["1 item(ns) inválido(s) ignorado(s) em Greenhouse/gitlab"]);
  });

  it("repassa o aviso ao logger injetado", async () => {
    const warned: string[] = [];
    const logger = {
      debug() {},
      info() {},
      error() {},
      warn: (_s: string, m: string) => void warned.push(m),
    };
    const { http, now } = setup([{ status: 404, body: "" }]);
    await createLeverSource(http, now, ["x"], new Diagnostics("lever", logger)).search(q("a"));
    expect(warned[0]).toContain('board "x"');
  });
});
