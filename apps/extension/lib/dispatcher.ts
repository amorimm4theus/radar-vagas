import { RpcError, type RpcRequest, type RpcResponse } from "./protocol";

export type Handler = (params: Record<string, unknown>) => Promise<unknown> | unknown;
export type Handlers = Record<string, Handler>;

/** Recebe o texto de uma mensagem do bridge e devolve a resposta a enviar (ou null a ignorar). */
export function createDispatcher(handlers: Handlers) {
  return async function dispatch(raw: string): Promise<RpcResponse | null> {
    let msg: Partial<RpcRequest>;
    try {
      msg = JSON.parse(raw);
    } catch {
      return null;
    }
    if (!msg || typeof msg.id !== "string" || typeof msg.method !== "string") return null;
    const handler = Object.hasOwn(handlers, msg.method) ? handlers[msg.method] : undefined;
    if (!handler) {
      return { id: msg.id, error: { code: "UNKNOWN_METHOD", message: `método ${msg.method}` } };
    }
    try {
      const result = await handler(msg.params ?? {});
      return { id: msg.id, result: result ?? null };
    } catch (err) {
      if (err instanceof RpcError) {
        return { id: msg.id, error: { code: err.code, message: err.message } };
      }
      const message = err instanceof Error ? err.message : String(err);
      return { id: msg.id, error: { code: "ERROR", message } };
    }
  };
}
