import { randomUUID, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, Server } from "node:http";
import type { Duplex } from "node:stream";
import { BlockedError, type BrowserDriver, type PageSnapshot } from "@radar/core";
import { type RawData, WebSocket, WebSocketServer } from "ws";

export const EXTENSION_WS_PATH = "/ws/extension";

export interface BridgeOptions {
  /** Token de pareamento (gerado na primeira execução e guardado pelo chamador). */
  token: string;
  /** Timeout por chamada, em ms. Padrão 30 s. */
  timeoutMs?: number;
  /** Tempo máximo para o `hello` chegar, em ms. Padrão 5 s. */
  helloTimeoutMs?: number;
  /** Quando definida, o Origin precisa ser chrome-extension://<um desses ids>. */
  allowedExtensionIds?: string[];
}

interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timer: NodeJS.Timeout;
  method: string;
  ws: WebSocket;
}

export class BridgeError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "BridgeError";
  }
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) {
    // Compara mesmo assim para não vazar o tamanho por tempo.
    timingSafeEqual(ba, ba);
    return false;
  }
  return timingSafeEqual(ba, bb);
}

/** Hub WebSocket: a extensão se conecta aqui e o hub vira o `BrowserDriver`. */
export class BrowserBridge implements BrowserDriver {
  private readonly wss = new WebSocketServer({ noServer: true, maxPayload: 2 * 1024 * 1024 });
  private readonly timeoutMs: number;
  private readonly helloTimeoutMs: number;
  private socket: WebSocket | null = null;
  private pending = new Map<string, Pending>();
  private standalone: Server | null = null;

  constructor(private readonly opts: BridgeOptions) {
    if (!opts.token) throw new Error("token de pareamento obrigatório");
    this.timeoutMs = opts.timeoutMs ?? 30_000;
    this.helloTimeoutMs = opts.helloTimeoutMs ?? 5_000;
  }

  /** Anexa ao servidor http existente via `upgrade` em /ws/extension. */
  attach(server: Server): () => void {
    const onUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      const path = new URL(req.url ?? "/", "http://localhost").pathname;
      if (path !== EXTENSION_WS_PATH) return;
      this.handleUpgrade(req, socket, head);
    };
    server.on("upgrade", onUpgrade);
    return () => server.off("upgrade", onUpgrade);
  }

  /** Sobe um servidor próprio em 127.0.0.1. Retorna a porta efetiva. */
  async listen(port = 4319, host = "127.0.0.1"): Promise<number> {
    const { createServer } = await import("node:http");
    const server = createServer((_req, res) => {
      res.statusCode = 404;
      res.end();
    });
    this.attach(server);
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, host, resolve);
    });
    this.standalone = server;
    const addr = server.address();
    return typeof addr === "object" && addr ? addr.port : port;
  }

  async close(): Promise<void> {
    this.socket?.close();
    this.failAll(new BridgeError("CLOSED", "bridge encerrada"));
    for (const c of this.wss.clients) c.terminate();
    this.wss.close();
    const s = this.standalone;
    this.standalone = null;
    if (s) await new Promise<void>((r) => s.close(() => r()));
  }

  private handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
    const origin = req.headers.origin;
    const ids = this.opts.allowedExtensionIds;
    const okOrigin =
      typeof origin === "string" &&
      origin.startsWith("chrome-extension://") &&
      (!ids?.length || ids.includes(origin.slice("chrome-extension://".length).replace(/\/$/, "")));
    if (!okOrigin) {
      socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }
    this.wss.handleUpgrade(req, socket, head, (ws) => this.onConnection(ws));
  }

  private onConnection(ws: WebSocket): void {
    let authed = false;
    const helloTimer = setTimeout(() => {
      // 4408 (não 4401): atraso não é token errado; a extensão deve tentar de novo.
      if (!authed) ws.close(4408, "hello timeout");
    }, this.helloTimeoutMs);

    ws.on("message", (raw: RawData) => {
      let msg: Record<string, unknown>;
      try {
        const parsed: unknown = JSON.parse(raw.toString());
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return;
        msg = parsed as Record<string, unknown>;
      } catch {
        return;
      }
      if (!authed) {
        const token = typeof msg.token === "string" ? msg.token : "";
        if (msg.type !== "hello" || !safeEqual(token, this.opts.token)) {
          ws.close(4401, "token inválido");
          return;
        }
        authed = true;
        clearTimeout(helloTimer);
        // Uma extensão por vez: a conexão nova substitui a antiga.
        const old = this.socket;
        this.socket = ws;
        if (old && old !== ws) {
          this.failFor(old, new BridgeError("REPLACED", "conexão substituída por outra extensão"));
          old.close(4000, "substituída");
        }
        ws.send(JSON.stringify({ type: "ready" }));
        return;
      }
      if (msg.type === "ping") {
        ws.send(JSON.stringify({ type: "pong" }));
        return;
      }
      this.onResponse(msg);
    });

    ws.on("close", () => {
      clearTimeout(helloTimer);
      if (this.socket === ws) {
        this.socket = null;
      }
      this.failFor(ws, new BridgeError("DISCONNECTED", "extensão desconectada"));
    });
    ws.on("error", () => ws.terminate());
  }

  private onResponse(msg: Record<string, unknown>): void {
    const id = typeof msg.id === "string" ? msg.id : "";
    const p = this.pending.get(id);
    if (!p) return;
    this.pending.delete(id);
    clearTimeout(p.timer);
    const error = msg.error as { code?: string; message?: string } | undefined;
    if (error) {
      const message = error.message ?? "erro desconhecido";
      p.reject(
        error.code === "BLOCKED"
          ? new BlockedError("browser", message)
          : new BridgeError(error.code ?? "ERROR", message),
      );
    } else p.resolve(msg.result);
  }

  private failAll(err: Error): void {
    for (const ws of new Set([...this.pending.values()].map((p) => p.ws))) this.failFor(ws, err);
  }

  private failFor(ws: WebSocket, err: Error): void {
    for (const [id, p] of this.pending) {
      if (p.ws !== ws) continue;
      clearTimeout(p.timer);
      p.reject(err);
      this.pending.delete(id);
    }
  }

  private call<T>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    const ws = this.socket;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new BridgeError("NOT_CONNECTED", "extensão não conectada"));
    }
    const id = randomUUID();
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new BridgeError("TIMEOUT", `${method} excedeu ${this.timeoutMs} ms`));
      }, this.timeoutMs);
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer, method, ws });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }

  isConnected(): boolean {
    return this.socket?.readyState === WebSocket.OPEN;
  }

  listTabs() {
    return this.call<Array<{ tabId: number; url: string; title: string }>>("listTabs");
  }
  openTab(url: string, opts?: { group?: string }) {
    return this.call<number>("openTab", { url, group: opts?.group });
  }
  async navigate(tabId: number, url: string) {
    await this.call("navigate", { tabId, url });
  }
  snapshot(tabId: number, opts?: { maxChars?: number }) {
    return this.call<PageSnapshot>("snapshot", { tabId, maxChars: opts?.maxChars });
  }
  async click(tabId: number, ref: string) {
    await this.call("click", { tabId, ref });
  }
  async fill(tabId: number, ref: string, value: string) {
    await this.call("fill", { tabId, ref, value });
  }
  async select(tabId: number, ref: string, option: string) {
    await this.call("select", { tabId, ref, option });
  }
  async upload(tabId: number, ref: string, filePath: string) {
    await this.call("upload", { tabId, ref, filePath });
  }
  async highlight(tabId: number, ref: string, label: string) {
    await this.call("highlight", { tabId, ref, label });
  }
  async requestHumanReview(tabId: number, message: string) {
    await this.call("requestHumanReview", { tabId, message });
  }
  async submitFinal(tabId: number, ref: string, domain: string, jobId?: string) {
    await this.call("submitFinal", { tabId, ref, domain, ...(jobId ? { jobId } : {}) });
  }
  async setCursor(opts: { animate: boolean }) {
    await this.call("setCursor", opts);
  }
}
