import { describe, expect, it } from "vitest";
import { formatSalary, scoreColor } from "./labels";

describe("labels", () => {
  it("scoreColor por faixa", () => {
    expect(scoreColor(90)).toBe("green");
    expect(scoreColor(60)).toBe("yellow");
    expect(scoreColor(30)).toBe("orange");
    expect(scoreColor(5)).toBe("gray");
  });
  it("formatSalary", () => {
    expect(formatSalary(null)).toBeNull();
    expect(formatSalary({ text: "a combinar", min: null, max: null })).toBe("a combinar");
    expect(formatSalary({ text: "", min: 5000, max: 8000 })).toMatch(/5\.000.*8\.000/);
  });
});
