import type { Handlers } from "./dispatcher";
import { createDispatcher } from "./dispatcher";
import {
  type ConnectionState,
  type ConnectionStatus,
  DEFAULT_SERVER_URL,
  PING_INTERVAL_MS,
} from "./protocol";
import { safeWsUrl } from "./settings";

export const KEYS = { token: "token", serverUrl: "serverUrl", state: "connectionState" } as const;

/** Atraso de reconexão: 1 s, 2 s, 4 s ... até 30 s. */
export const backoffMs = (attempt: number) => Math.min(30_000, 1000 * 2 ** attempt);

export type CloseDisposition = "halt-token" | "halt-replaced" | "retry";

/** 4401 = token recusado; 4000 = substituída por outra conexão. Nenhum dos dois deve reconectar sozinho. */
export function closeDisposition(code: number): CloseDisposition {
  if (code === 4401) return "halt-token";
  if (code === 4000) return "halt-replaced";
  return "retry";
}

export function createConnection(handlers: Handlers) {
  const dispatch = createDispatcher(handlers);
  let ws: WebSocket | null = null;
  let pingTimer: ReturnType<typeof setInterval> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let attempt = 0;
  /** Enquanto definido, nem o alarme nem o backoff reconectam; só reconnectNow (ação do usuário ou novo token). */
  let halted: CloseDisposition | "manual" | null = null;
  let inflight: Promise<void> | null = null;

  const setState = async (status: ConnectionStatus, detail?: string) => {
    const state: ConnectionState = { status, detail, updatedAt: Date.now() };
    await chrome.storage.session.set({ [KEYS.state]: state });
  };

  const clearTimers = () => {
    clearInterval(pingTimer);
    clearTimeout(retryTimer);
  };

  function scheduleRetry() {
    clearTimeout(retryTimer);
    if (halted) return;
    retryTimer = setTimeout(() => void connect(), backoffMs(attempt++));
  }

  /** Chamadas concorrentes (alarme, backoff, storage) compartilham a mesma tentativa. */
  function connect(): Promise<void> {
    if (halted) return Promise.resolve();
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      return Promise.resolve();
    }
    inflight ??= doConnect().finally(() => {
      inflight = null;
    });
    return inflight;
  }

  async function doConnect(): Promise<void> {
    const stored = await chrome.storage.local.get([KEYS.token, KEYS.serverUrl]);
    const token = stored[KEYS.token] as string | undefined;
    if (!token) {
      await setState("disconnected", "cole o token no popup");
      return;
    }
    await setState("connecting");
    const socket = new WebSocket(safeWsUrl(stored[KEYS.serverUrl] as string, DEFAULT_SERVER_URL));
    ws = socket;
    socket.onopen = () => socket.send(JSON.stringify({ type: "hello", token }));
    socket.onmessage = async (ev) => {
      const raw = String(ev.data);
      try {
        if (JSON.parse(raw).type === "ready") {
          attempt = 0;
          await setState("connected");
          clearInterval(pingTimer);
          pingTimer = setInterval(() => {
            if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "ping" }));
          }, PING_INTERVAL_MS);
          return;
        }
      } catch {
        return;
      }
      const res = await dispatch(raw);
      if (res && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(res));
    };
    socket.onclose = async (ev) => {
      clearInterval(pingTimer);
      if (ws === socket) ws = null;
      const d = closeDisposition(ev.code);
      if (d === "halt-token") {
        halted = d;
        await setState("invalid-token", "token recusado pelo servidor");
        return;
      }
      if (d === "halt-replaced") {
        halted = d;
        await setState("disconnected", "outra conexão assumiu; clique em Conectar");
        return;
      }
      if (halted) return;
      await setState("disconnected", "reconectando");
      scheduleRetry();
    };
    socket.onerror = () => socket.close();
  }

  function disconnect() {
    halted = "manual";
    clearTimers();
    ws?.close();
    ws = null;
  }

  function reconnectNow() {
    disconnect();
    halted = null;
    attempt = 0;
    return connect();
  }

  return { connect, disconnect, reconnectNow };
}
