import { describe, expect, it } from "vitest";
import { backoffMs, closeDisposition } from "../lib/connection";

describe("conexão", () => {
  it("não reconecta sozinho em 4401 (token) nem 4000 (substituída)", () => {
    expect(closeDisposition(4401)).toBe("halt-token");
    expect(closeDisposition(4408)).toBe("retry"); // hello atrasado (servidor ocupado ao subir)
    expect(closeDisposition(4000)).toBe("halt-replaced");
    expect(closeDisposition(1006)).toBe("retry");
  });
  it("backoff exponencial limitado a 30 s", () => {
    expect([0, 1, 2, 10].map(backoffMs)).toEqual([1000, 2000, 4000, 30_000]);
  });
});
