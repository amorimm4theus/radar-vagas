import { describe, expect, it, vi } from "vitest";
import { createDispatcher } from "../lib/dispatcher";
import { RpcError } from "../lib/protocol";

describe("createDispatcher", () => {
  const listTabs = vi.fn(async () => [{ tabId: 1 }]);
  const dispatch = createDispatcher({
    listTabs,
    echo: (p) => p,
    blocked: () => {
      throw new RpcError("BLOCKED", "captcha");
    },
    boom: () => {
      throw new Error("falhou");
    },
    nada: () => undefined,
  });
  const send = (o: unknown) => dispatch(JSON.stringify(o));

  it("chama o handler e devolve result", async () => {
    expect(await send({ id: "1", method: "listTabs" })).toEqual({
      id: "1",
      result: [{ tabId: 1 }],
    });
    expect(await send({ id: "2", method: "echo", params: { a: 1 } })).toEqual({
      id: "2",
      result: { a: 1 },
    });
    expect(await send({ id: "3", method: "nada" })).toEqual({ id: "3", result: null });
  });

  it("preserva o código de RpcError", async () => {
    expect(await send({ id: "4", method: "blocked" })).toEqual({
      id: "4",
      error: { code: "BLOCKED", message: "captcha" },
    });
  });

  it("erros genéricos viram ERROR e método desconhecido UNKNOWN_METHOD", async () => {
    expect(await send({ id: "5", method: "boom" })).toEqual({
      id: "5",
      error: { code: "ERROR", message: "falhou" },
    });
    expect(await send({ id: "6", method: "toString" })).toMatchObject({
      error: { code: "UNKNOWN_METHOD" },
    });
  });

  it("ignora mensagens inválidas", async () => {
    expect(await dispatch("não é json")).toBeNull();
    expect(await send({ type: "ready" })).toBeNull();
  });
});
