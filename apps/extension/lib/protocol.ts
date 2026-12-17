export const DEFAULT_SERVER_URL = "ws://127.0.0.1:4319/ws/extension";
export const PORTAL_URL = "http://127.0.0.1:4319";
export const PING_INTERVAL_MS = 20_000;

export interface RpcRequest {
  id: string;
  method: string;
  params?: Record<string, unknown>;
}

export interface RpcResponse {
  id: string;
  result?: unknown;
  error?: { code: string; message: string };
}

/** Erro com código estável (ex.: BLOCKED) que atravessa o WebSocket. */
export class RpcError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "RpcError";
  }
}

export type ConnectionStatus = "disconnected" | "connecting" | "connected" | "invalid-token";

export interface ConnectionState {
  status: ConnectionStatus;
  detail?: string;
  updatedAt: number;
}
