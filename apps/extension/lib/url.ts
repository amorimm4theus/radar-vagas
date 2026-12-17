import { RpcError } from "./protocol";

/** Só http(s): nada de file:, chrome:, javascript:, data: etc. */
export function assertHttpUrl(raw: string): string {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new RpcError("BAD_URL", `URL inválida: ${raw.slice(0, 80)}`);
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    throw new RpcError("BAD_URL", `só http(s) é permitido (recebido ${u.protocol})`);
  }
  return u.href;
}
