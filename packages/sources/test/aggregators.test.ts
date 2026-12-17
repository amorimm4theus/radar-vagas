import { SearchQuery } from "@radar/contracts";
import { BlockedError } from "@radar/core";
import { describe, expect, it } from "vitest";
import { HimalayasSource } from "../src/himalayas.js";
import { HttpClient } from "../src/http.js";
import { MemoryState, REMOTIVE_MIN_INTERVAL_MS, RemotiveSource } from "../src/remotive.js";
import { FakeClock, fakeFetch, fixture } from "./helpers.js";

const q = (...keywords: string[]) => SearchQuery.parse({ keywords });
const EMPTY = '{"jobs":[]}';

function setup(responder: Parameters<typeof fakeFetch>[0]) {
  const clock = new FakeClock();
  const f = fakeFetch(responder);
  const http = new HttpClient({ fetch: f.fetch, clock, random: () => 0 });
  return { http, clock, calls: f.calls };
}

describe("Himalayas", () => {
  it("mapeia campos, mantém URL de candidatura e atribui", async () => {
    const { http, clock, calls } = setup((_u, n) => ({
      body: n === 0 ? fixture("himalayas.json") : EMPTY,
    }));
    const jobs = await new HimalayasSource(http, () => clock.now()).search(q("php"));
    expect(calls[0]?.url).toBe("https://himalayas.app/jobs/api/search?q=php&page=1");
    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({
      source: "himalayas",
      mode: "remoto",
      notes: "via Himalayas",
      company: "lemon.io",
    });
    expect(jobs[0]?.url).toContain("himalayas.app/companies/lemon-io/jobs/");
    expect(jobs[0]?.id).toBe(`himalayas:${jobs[0]?.sourceId}`);
    expect(jobs[0]?.description).not.toMatch(/<p>/);
  });

  it("429 vira BlockedError", async () => {
    const { http, clock, calls } = setup([{ status: 429, body: "" }]);
    await expect(
      new HimalayasSource(http, () => clock.now()).search(q("php")),
    ).rejects.toBeInstanceOf(BlockedError);
    expect(calls).toHaveLength(1);
  });
});

describe("Remotive", () => {
  it("mapeia campos e atribui", async () => {
    const { http, clock, calls } = setup([{ body: fixture("remotive.json") }]);
    const jobs = await new RemotiveSource(http, clock).search(q("php"));
    expect(calls[0]?.url).toBe("https://remotive.com/api/remote-jobs?search=php");
    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({
      id: "remotive:1680495",
      company: "Coalition Technologies",
      notes: "via Remotive",
      mode: "remoto",
      contract: "full_time",
    });
    expect(jobs[0]?.url).toBe(
      "https://remotive.com/remote-jobs/marketing/remote-office-assistant-1680495",
    );
    expect(jobs[0]?.salary?.text).toBe("$35,3k- $52k");
  });

  it("exige 6h entre chamadas usando o relógio injetado", async () => {
    const { http, clock, calls } = setup([{ body: fixture("remotive.json") }]);
    const source = new RemotiveSource(http, clock);
    expect(await source.search(q("php"))).toHaveLength(2);
    clock.advance(REMOTIVE_MIN_INTERVAL_MS - 1000);
    expect(await source.search(q("php"))).toEqual([]);
    expect(calls).toHaveLength(1);
    clock.advance(1000);
    expect(await source.search(q("php"))).toHaveLength(2);
    expect(calls).toHaveLength(2);
  });

  it("janela de 6h persiste entre instâncias via estado injetado", async () => {
    const { http, clock, calls } = setup([{ body: fixture("remotive.json") }]);
    const state = new MemoryState();
    expect(await new RemotiveSource(http, clock, undefined, state).search(q("php"))).toHaveLength(
      2,
    );
    const second = new RemotiveSource(http, clock, undefined, state);
    expect(await second.search(q("php"))).toEqual([]);
    expect(calls).toHaveLength(1);
  });
});
