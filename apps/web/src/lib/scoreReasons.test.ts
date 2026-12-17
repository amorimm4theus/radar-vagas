import { describe, expect, it } from "vitest";
import { topReasons } from "./scoreReasons";

describe("topReasons", () => {
  it("ordena por impacto absoluto e limita", () => {
    const r = [
      { label: "a", points: 5, kind: "plus" as const },
      { label: "b", points: -20, kind: "minus" as const },
      { label: "c", points: 30, kind: "plus" as const },
      { label: "d", points: 0, kind: "info" as const },
    ];
    expect(topReasons(r, 3).map((x) => x.label)).toEqual(["c", "b", "a"]);
  });
});
