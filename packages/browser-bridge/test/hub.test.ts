import { BlockedError } from "@radar/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { BrowserBridge } from "../src/index.js";

const TOKEN = "segredo-123";
const ORIGIN = "chrome-extension://abcdefghijklmnop";
let bridge: BrowserBridge;
let port: number;
const clients: WebSocket[] = [];

async function start(timeoutMs = 1000) {
  bridge = new BrowserBridge({ token: TOKEN, timeoutMs, helloTimeoutMs: 300 });
  port = await bridge.listen(0);
}

function connect(origin: string | null = ORIGIN) {
  const url = `ws://127.0.0.1:${port}/ws/extension`;
  const ws = origin === null ? new WebSocket(url) : new WebSocket(url, { origin });
  clients.push(ws);
  return ws;
}

const once = <T = unknown>(ws: WebSocket, ev: string) =>
  new Promise<T>((resolve) => ws.once(ev as "open", (...a: unknown[]) => resolve(a as T)));

async function pair() {
  const ws = connect();
  await once(ws, "open");
  ws.send(JSON.stringify({ type: "hello", token: TOKEN }));
  await once(ws, "message");
  return ws;
}

beforeEach(() => start());
afterEach(async () => {
  for (const c of clients.splice(0)) c.terminate();
  await bridge.close();
});

describe("BrowserBridge", () => {
  it("rejeita origem que não é de extensão", async () => {
    const ws = connect("https://evil.example");
    const [err] = await once<[Error]>(ws, "error");
    expect(err.message).toMatch(/403/);
    expect(bridge.isConnected()).toBe(false);
  });

  it("rejeita conexão sem Origin", async () => {
    const ws = connect(null);
    const [err] = await once<[Error]>(ws, "error");
    expect(err.message).toMatch(/403/);
  });

  it("fecha com token errado", async () => {
    const ws = connect();
    await once(ws, "open");
    ws.send(JSON.stringify({ type: "hello", token: "errado" }));
    const [code] = await once<[number]>(ws, "close");
    expect(code).toBe(4401);
    expect(bridge.isConnected()).toBe(false);
  });

  it("fecha se o hello não chega a tempo, com código que permite reconectar", async () => {
    const ws = connect();
    const [code] = await once<[number]>(ws, "close");
    expect(code).toBe(4408);
  });

  it("responde chamadas (call/response)", async () => {
    const ws = await pair();
    expect(bridge.isConnected()).toBe(true);
    ws.on("message", (raw) => {
      const { id, method, params } = JSON.parse(raw.toString());
      if (method === "listTabs") {
        ws.send(JSON.stringify({ id, result: [{ tabId: 1, url: "https://a", title: "A" }] }));
      } else if (method === "snapshot") {
        ws.send(JSON.stringify({ id, error: { code: "BLOCKED", message: "captcha" } }));
      } else ws.send(JSON.stringify({ id, result: params }));
    });
    expect(await bridge.listTabs()).toEqual([{ tabId: 1, url: "https://a", title: "A" }]);
    await expect(bridge.fill(1, "e1", "x")).resolves.toBeUndefined();
    await expect(bridge.snapshot(1)).rejects.toBeInstanceOf(BlockedError);
  });

  it("repassa group em openTab e o highlight", async () => {
    const ws = await pair();
    const seen: Array<{ method: string; params: unknown }> = [];
    ws.on("message", (raw) => {
      const { id, method, params } = JSON.parse(raw.toString());
      seen.push({ method, params });
      ws.send(JSON.stringify({ id, result: method === "openTab" ? 9 : null }));
    });
    expect(await bridge.openTab("https://a", { group: "Radar #1" })).toBe(9);
    await bridge.highlight(9, "s1e2", "Clicando em 'Continuar'");
    expect(seen[0]).toEqual({ method: "openTab", params: { url: "https://a", group: "Radar #1" } });
    expect(seen[1]).toEqual({
      method: "highlight",
      params: { tabId: 9, ref: "s1e2", label: "Clicando em 'Continuar'" },
    });
  });

  it("ignora frames JSON que não são objetos sem derrubar o servidor", async () => {
    const early = connect();
    await once(early, "open");
    for (const f of ["null", "[]", "42"]) early.send(f);
    const ws = await pair();
    for (const f of ["null", "[]", "42", '"x"']) ws.send(f);
    ws.on("message", (raw) => {
      const { id } = JSON.parse(raw.toString());
      ws.send(JSON.stringify({ id, result: [] }));
    });
    expect(await bridge.listTabs()).toEqual([]);
  });

  it("rejeita pendentes de um socket substituído na hora", async () => {
    const a = await pair();
    const p = bridge.listTabs();
    const closed = once<[number]>(a, "close");
    const rejected = expect(p).rejects.toMatchObject({ code: "REPLACED" });
    await pair();
    await rejected;
    const [code] = await closed;
    expect(code).toBe(4000);
    expect(bridge.isConnected()).toBe(true);
  });

  it("com allowedExtensionIds exige o id no Origin", async () => {
    await bridge.close();
    bridge = new BrowserBridge({ token: TOKEN, allowedExtensionIds: ["abc"] });
    port = await bridge.listen(0);
    const bad = connect("chrome-extension://xyz");
    const [err] = await once<[Error]>(bad, "error");
    expect(err.message).toMatch(/403/);
    const ok = connect("chrome-extension://abc");
    await once(ok, "open");
  });

  it("dá timeout quando a extensão não responde", async () => {
    await bridge.close();
    await start(100);
    await pair();
    await expect(bridge.listTabs()).rejects.toMatchObject({ code: "TIMEOUT" });
  });

  it("falha sem extensão conectada", async () => {
    await expect(bridge.listTabs()).rejects.toMatchObject({ code: "NOT_CONNECTED" });
  });

  it("rejeita pendentes e atualiza isConnected ao desconectar", async () => {
    const ws = await pair();
    const p = bridge.listTabs();
    const closed = once(ws, "close");
    ws.close();
    await expect(p).rejects.toMatchObject({ code: "DISCONNECTED" });
    await closed;
    await new Promise((r) => setTimeout(r, 20));
    expect(bridge.isConnected()).toBe(false);
  });
});
