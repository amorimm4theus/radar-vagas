import { describe, expect, it, vi } from "vitest";
import { centerOf } from "../lib/cdp";
import { chooseOption, setNativeValue } from "../lib/page-actions";

describe("page-actions", () => {
  it("setNativeValue define o valor e dispara input/change", () => {
    document.body.innerHTML = "<input />";
    const el = document.querySelector("input") as HTMLInputElement;
    const seen: string[] = [];
    el.addEventListener("input", () => seen.push("input"));
    el.addEventListener("change", () => seen.push("change"));
    expect(setNativeValue.call(el, "oi")).toBe(true);
    expect(el.value).toBe("oi");
    expect(seen).toEqual(["input", "change"]);
  });

  it("chooseOption casa por texto ou value", () => {
    document.body.innerHTML = `<select><option value="a">Alpha</option><option value="b">Beta</option></select>`;
    const sel = document.querySelector("select") as HTMLSelectElement;
    const onChange = vi.fn();
    sel.addEventListener("change", onChange);
    expect(chooseOption.call(sel, "beta")).toBe(true);
    expect(sel.value).toBe("b");
    expect(chooseOption.call(sel, "a")).toBe(true);
    expect(sel.value).toBe("a");
    expect(chooseOption.call(sel, "zzz")).toBe(false);
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("centerOf calcula o centro do quad CDP", () => {
    expect(centerOf([10, 20, 30, 20, 30, 40, 10, 40])).toEqual({ x: 20, y: 30 });
  });
});
