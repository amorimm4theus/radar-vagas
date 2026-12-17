import { findJobByUrl } from "@radar/contracts";
import { describe, expect, it } from "vitest";

const j = (id: string, url: string) => ({ id, url });

describe("findJobByUrl", () => {
  it("prefere a URL exata e o maior prefixo", () => {
    const jobs = [j("raiz", "https://acme.gupy.io/jobs"), j("v1", "https://acme.gupy.io/jobs/1")];
    expect(findJobByUrl(jobs, "https://acme.gupy.io/jobs/1")?.id).toBe("v1");
    expect(findJobByUrl(jobs, "https://acme.gupy.io/jobs/1/apply")?.id).toBe("v1");
    expect(findJobByUrl(jobs, "https://acme.gupy.io/jobs/1/apply/step2")?.id).toBe("v1");
    expect(findJobByUrl([...jobs].reverse(), "https://acme.gupy.io/jobs/1/apply")?.id).toBe("v1");
  });
  it("vaga raiz de quadro não casa com outra vaga", () => {
    const jobs = [j("quadro", "https://acme.gupy.io/")];
    expect(findJobByUrl(jobs, "https://acme.gupy.io/jobs/2/apply")).toBeUndefined();
    expect(findJobByUrl(jobs, "https://acme.gupy.io/jobs/2")).toBeUndefined();
    expect(findJobByUrl(jobs, "https://acme.gupy.io")?.id).toBe("quadro");
  });
  it("só aceita prefixo seguido de /apply; query e hash não atrapalham", () => {
    const jobs = [j("v1", "https://acme.gupy.io/jobs/1")];
    expect(findJobByUrl(jobs, "https://acme.gupy.io/jobs/10")).toBeUndefined();
    expect(findJobByUrl(jobs, "https://acme.gupy.io/jobs/1/applyx")).toBeUndefined();
    expect(findJobByUrl(jobs, "https://acme.gupy.io/jobs/1/other")).toBeUndefined();
    expect(findJobByUrl(jobs, "https://acme.gupy.io/jobs/1?utm=a#x")?.id).toBe("v1");
  });
});
