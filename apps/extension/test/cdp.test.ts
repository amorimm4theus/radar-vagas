import { describe, expect, it, vi } from "vitest";
import {
  cdpClick,
  cdpFill,
  DebuggerUnavailableError,
  detachLeftovers,
  withDebugger,
} from "../lib/cdp";
import { assertHttpUrl } from "../lib/url";

const fakeDbg = (attach = vi.fn(async () => undefined)) => ({
  attach,
  detach: vi.fn(async () => undefined),
  sendCommand: vi.fn(async () => ({})),
});

describe("withDebugger", () => {
  it("anexa, roda e desanexa", async () => {
    const d = fakeDbg();
    expect(await withDebugger(d as never, 1, async () => 7)).toBe(7);
    expect(d.detach).toHaveBeenCalledTimes(1);
  });

  it("serializa ações da mesma aba", async () => {
    const d = fakeDbg();
    const log: string[] = [];
    const slow = withDebugger(d as never, 1, async () => {
      log.push("a1");
      await new Promise((r) => setTimeout(r, 30));
      log.push("a2");
    });
    const fast = withDebugger(d as never, 1, async () => {
      log.push("b");
    });
    await Promise.all([slow, fast]);
    expect(log).toEqual(["a1", "a2", "b"]);
  });

  it("estoura o timeout e desanexa", async () => {
    const d = fakeDbg();
    await expect(
      withDebugger(d as never, 2, () => new Promise(() => undefined), 20),
    ).rejects.toMatchObject({ code: "TIMEOUT" });
    expect(d.detach).toHaveBeenCalled();
  });

  it("falha no attach vira DebuggerUnavailableError", async () => {
    const d = fakeDbg(vi.fn(async () => Promise.reject(new Error("Another debugger is attached"))));
    await expect(withDebugger(d as never, 3, async () => 1)).rejects.toBeInstanceOf(
      DebuggerUnavailableError,
    );
  });

  it("erros da ação NÃO viram indisponibilidade", async () => {
    const d = fakeDbg();
    await expect(
      withDebugger(d as never, 4, async () => {
        throw new Error("outro");
      }),
    ).rejects.not.toBeInstanceOf(DebuggerUnavailableError);
  });
});

describe("detachLeftovers", () => {
  it("desanexa só alvos anexados com tabId", async () => {
    const detach = vi.fn(async () => undefined);
    const getTargets = vi.fn(async () => [
      { attached: true, tabId: 5 },
      { attached: false, tabId: 6 },
      { attached: true },
    ]);
    expect(await detachLeftovers({ getTargets, detach } as never)).toBe(1);
    expect(detach).toHaveBeenCalledWith({ tabId: 5 });
  });
});

describe("assertHttpUrl", () => {
  it("aceita http(s) e recusa o resto", () => {
    expect(assertHttpUrl("https://a.com/x")).toBe("https://a.com/x");
    for (const u of [
      "file:///etc/passwd",
      "javascript:alert(1)",
      "chrome://settings",
      "data:text/html,x",
      "nada",
    ]) {
      expect(() => assertHttpUrl(u)).toThrow();
    }
  });
});

describe("cdpClick", () => {
  const fakeSend = (hidden: boolean) => {
    const calls: string[] = [];
    const send = vi.fn(async (method: string, params?: Record<string, unknown>) => {
      calls.push(method);
      if (method === "DOM.getDocument") return { root: { nodeId: 1 } };
      if (method === "DOM.querySelector") return { nodeId: 2 };
      if (method === "DOM.resolveNode") return { object: { objectId: "o" } };
      if (method === "Runtime.callFunctionOn") {
        const fn = String(params?.functionDeclaration);
        return { result: { value: fn.includes("visibilityState") ? hidden : undefined } };
      }
      if (method === "DOM.getBoxModel") return { model: { content: [0, 0, 10, 0, 10, 10, 0, 10] } };
      return {};
    });
    return { send, calls };
  };

  it("aba visível: clica com o mouse do CDP", async () => {
    const { send, calls } = fakeSend(false);
    await cdpClick(send as never, "s1e3");
    expect(calls.filter((m) => m === "Input.dispatchMouseEvent")).toHaveLength(3);
  });

  it("aba em segundo plano: pede o fallback do content script (o Chrome descartaria o mouse)", async () => {
    const { send, calls } = fakeSend(true);
    await expect(cdpClick(send as never, "s1e3")).rejects.toBeInstanceOf(DebuggerUnavailableError);
    await expect(cdpFill(send as never, "s1e4", "x")).rejects.toBeInstanceOf(
      DebuggerUnavailableError,
    );
    expect(calls).not.toContain("Input.dispatchMouseEvent");
  });
});
