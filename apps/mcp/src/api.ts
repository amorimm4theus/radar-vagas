export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export const OFFLINE_MESSAGE = "Portal offline: rode `pnpm start` em ~/Projects/radar-vagas";
export const EXTENSION_HINT = "conecte a extensão em http://127.0.0.1:4319/extensao";

export interface ApiOptions {
  baseUrl?: string;
  fetch?: FetchLike;
  timeoutMs?: number;
}

/** Erro já formatado para o cliente MCP. */
export class PortalError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "PortalError";
  }
}

export interface Api {
  readonly baseUrl: string;
  request<T = unknown>(method: string, path: string, body?: unknown): Promise<T>;
  text(path: string): Promise<string>;
}

const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

/** O portal guarda dados pessoais: só aceitamos endereços locais. */
export function assertLoopback(url: string): string {
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    throw new Error(`RADAR_URL inválida: "${url}"`);
  }
  if (!LOOPBACK.has(host))
    throw new Error(
      `RADAR_URL deve apontar para o próprio computador (127.0.0.1, localhost ou ::1), não "${host}".`,
    );
  return url;
}

const REFUSED = /ECONNREFUSED|ECONNRESET/;
const codeOf = (e: unknown): string => {
  const x = e as { code?: string; message?: string; cause?: unknown };
  return `${x?.code ?? ""} ${x?.message ?? ""} ${x?.cause ? codeOf(x.cause) : ""}`;
};

export function createApi(opts: ApiOptions = {}): Api {
  const baseUrl = assertLoopback(opts.baseUrl ?? "http://127.0.0.1:4319").replace(/\/$/, "");
  const doFetch: FetchLike = opts.fetch ?? ((u, i) => fetch(u, i));
  const timeoutMs = opts.timeoutMs ?? 30_000;

  async function raw(method: string, path: string, body?: unknown): Promise<Response> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      return await doFetch(`${baseUrl}${path}`, {
        method,
        signal: ctrl.signal,
        headers: {
          "x-radar-client": "1",
          ...(body !== undefined ? { "content-type": "application/json" } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    } catch (e) {
      if (ctrl.signal.aborted)
        throw new PortalError(`Tempo esgotado (${timeoutMs / 1000}s) em ${path}`, 0);
      if (REFUSED.test(codeOf(e))) throw new PortalError(OFFLINE_MESSAGE, 0);
      throw new PortalError(
        `Falha ao acessar o portal: ${e instanceof Error ? e.message : String(e)}`,
        0,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async function fail(res: Response): Promise<never> {
    const text = await res.text();
    let msg = text;
    try {
      const j = JSON.parse(text) as { error?: unknown; message?: unknown };
      msg = String(j.error ?? j.message ?? text);
    } catch {}
    if (res.status === 423 && !msg.startsWith("BLOQUEADO"))
      msg = `BLOQUEADO: ação humana necessária — ${msg}`;
    throw new PortalError(msg || `HTTP ${res.status}`, res.status);
  }

  return {
    baseUrl,
    async request<T>(method: string, path: string, body?: unknown): Promise<T> {
      const res = await raw(method, path, body);
      if (!res.ok) return fail(res);
      const raw_ = await res.text();
      try {
        return JSON.parse(raw_) as T;
      } catch {
        throw new PortalError(
          `Resposta inválida do portal em ${path} (não é JSON): ${raw_.slice(0, 80)}`,
          res.status,
        );
      }
    },
    async text(path) {
      const res = await raw("GET", path);
      if (!res.ok) return fail(res);
      return res.text();
    },
  };
}
