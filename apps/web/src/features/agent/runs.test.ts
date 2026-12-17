import { describe, expect, it } from "vitest";
import type { AgentRun, AgentRunDetail } from "../../api/types";
import {
  applyStepToDetail,
  applyStepToList,
  groupByDomain,
  parseStepEvent,
  shouldRefreshRuns,
} from "./runs";

const run = (id: string, over: Partial<AgentRun> = {}): AgentRun => ({
  id,
  task: "t",
  status: "running",
  startedAt: "2026-01-01T00:00:00Z",
  finishedAt: null,
  steps: 1,
  usage: null,
  question: null,
  summary: "",
  tabs: [],
  ...over,
});
const ev = {
  runId: "b",
  step: 4,
  kind: "tool",
  text: "clicou",
  tokens: 100,
  at: "2026-01-01T00:01:00Z",
};

describe("applyStepToList", () => {
  it("atualiza só a tarefa do runId", () => {
    const out = applyStepToList([run("a"), run("b")], ev);
    expect(out?.[0]).toEqual(run("a"));
    expect(out?.[1]).toMatchObject({ steps: 4, lastText: "clicou" });
    expect(out?.[1]?.usage?.completionTokens).toBe(100);
  });
  it("ignora runId desconhecido e cache vazio", () => {
    const list = [run("a")];
    expect(applyStepToList(list, ev)).toBe(list);
    expect(applyStepToList(undefined, ev)).toBeUndefined();
  });
});

describe("applyStepToDetail", () => {
  const d: AgentRunDetail = { ...run("b"), events: [] };
  it("acrescenta e não duplica", () => {
    const once = applyStepToDetail(d, ev);
    expect(once?.events).toHaveLength(1);
    expect(applyStepToDetail(once, ev)?.events).toHaveLength(1);
  });
});

describe("parseStepEvent / groupByDomain", () => {
  it("rejeita lixo", () => {
    expect(parseStepEvent("{")).toBeNull();
    expect(parseStepEvent('{"runId":"a","step":2}')?.runId).toBe("a");
  });
  it("agrupa por domínio", () => {
    const g = groupByDomain([
      { domain: "b.com", id: 1 },
      { domain: "a.com", id: 2 },
      { domain: "b.com", id: 3 },
    ]);
    expect(g.map((x) => [x.domain, x.notes.length])).toEqual([
      ["a.com", 1],
      ["b.com", 2],
    ]);
  });
});

describe("shouldRefreshRuns", () => {
  it("pergunta e fim exigem recarregar a lista", () => {
    expect(shouldRefreshRuns("question")).toBe(true);
    expect(shouldRefreshRuns("done")).toBe(true);
    expect(shouldRefreshRuns("tool")).toBe(false);
  });
});
