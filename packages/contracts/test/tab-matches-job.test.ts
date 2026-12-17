import { describe, expect, it } from "vitest";
import { tabMatchesJob } from "../src/auto-submit.js";

describe("tabMatchesJob", () => {
  const cases: Array<[string, string, string, boolean]> = [
    [
      "mesma empresa gupy",
      "https://onfly.gupy.io/jobs/1",
      "https://onfly.gupy.io/candidates/applications/9",
      true,
    ],
    ["outra empresa gupy", "https://onfly.gupy.io/jobs/1", "https://outra.gupy.io/jobs/1", false],
    [
      "greenhouse mesmo slug",
      "https://boards.greenhouse.io/acme/jobs/1",
      "https://boards.greenhouse.io/Acme/jobs/2",
      true,
    ],
    [
      "greenhouse outro slug",
      "https://boards.greenhouse.io/acme/jobs/1",
      "https://boards.greenhouse.io/rival/jobs/1",
      false,
    ],
    [
      "lever outro slug",
      "https://jobs.lever.co/acme/1",
      "https://jobs.lever.co/rival/1/apply",
      false,
    ],
    ["www e ponto final", "https://www.onfly.gupy.io/jobs/1", "https://onfly.gupy.io./x", true],
    [
      "host diferente",
      "https://boards.greenhouse.io/acme/1",
      "https://job-boards.greenhouse.io/acme/1",
      false,
    ],
    ["vaga sem slug", "https://boards.greenhouse.io/", "https://boards.greenhouse.io/acme", false],
    ["URL inválida", "https://onfly.gupy.io/jobs/1", "não é url", false],
  ];
  it.each(cases)("%s", (_n, job, tab, want) => {
    expect(tabMatchesJob(job, tab)).toBe(want);
  });
});
