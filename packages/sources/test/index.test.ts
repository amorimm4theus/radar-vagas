import { describe, expect, it } from "vitest";
import { createSources } from "../src/index.js";
import { FakeClock } from "./helpers.js";

describe("createSources", () => {
  it("monta fontes na ordem de prioridade e só inclui boards configurados", () => {
    const clock = new FakeClock();
    expect(createSources({ clock }).map((s) => s.id)).toEqual([
      "gupy",
      "himalayas",
      "remotive",
      "github",
    ]);
    expect(
      createSources({ clock, boards: { greenhouse: ["a"], lever: ["b"], ashby: ["c"] } }).map(
        (s) => s.id,
      ),
    ).toEqual(["gupy", "greenhouse", "lever", "ashby", "himalayas", "remotive", "github"]);
  });
});
