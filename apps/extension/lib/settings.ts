export const DEFAULT_API_BASE = "http://127.0.0.1:4319";
export const API_BASE_KEY = "apiBase";

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** Só loopback: o token de pareamento e as tarefas nunca saem da máquina. */
export const isLoopbackHost = (hostname: string): boolean => LOOPBACK.has(hostname);

/** Normaliza a URL digitada: exige http(s) em loopback, tira barra final e caminho. Inválida volta ao padrão. */
export function normalizeApiBase(input: string | undefined | null): string {
  const raw = (input ?? "").trim();
  if (!raw) return DEFAULT_API_BASE;
  try {
    const u = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : `http://${raw}`);
    if (u.protocol !== "http:" && u.protocol !== "https:") return DEFAULT_API_BASE;
    if (!isLoopbackHost(u.hostname)) return DEFAULT_API_BASE;
    return u.origin;
  } catch {
    return DEFAULT_API_BASE;
  }
}

/** WebSocket da extensão a partir da base HTTP; base fora de loopback vira o padrão. */
export function wsUrlFor(apiBase: string): string {
  return `${normalizeApiBase(apiBase).replace(/^http/, "ws")}/ws/extension`;
}

/** URL de WebSocket guardada: aceita só ws(s) em loopback, senão o padrão. */
export function safeWsUrl(stored: string | undefined | null, fallback: string): string {
  try {
    const u = new URL(stored ?? "");
    if ((u.protocol === "ws:" || u.protocol === "wss:") && isLoopbackHost(u.hostname)) {
      return u.toString();
    }
  } catch {
    // cai no padrão
  }
  return fallback;
}

export interface ActiveTab {
  url: string;
  title: string;
}

/** Prefixa a tarefa com o contexto da aba ativa quando o usuário liga "Usar aba atual". */
export function composeTask(task: string, tab: ActiveTab | null): string {
  const t = task.trim();
  if (!tab?.url) return t;
  return `[Aba atual: ${tab.title || "sem título"} — ${tab.url}]\n${t}`;
}

/** Animação do cursor artificial (ligada por padrão). */
export const CURSOR_KEY = "cursorAnimation";
export const cursorEnabled = (stored: unknown): boolean => stored !== false;
/**
 * Cursor efetivo: a fila de candidaturas pode desligar a animação por cima da preferência do
 * usuário (`override === false`), mas nunca ligá-la se o usuário a desligou.
 */
export const cursorActive = (stored: unknown, override: boolean | null): boolean =>
  cursorEnabled(stored) && override !== false;
