import { DebuggerUnavailableError } from "./cdp";
import { RpcError } from "./protocol";

export interface ActOptions {
  /** Digitação/clique reais via `debugger` (anexado só durante a ação). */
  viaCdp: () => Promise<void>;
  /** Content script: usado só quando o attach falha (outro debugger, páginas chrome://...). */
  fallback: () => Promise<unknown>;
}

/** Entrada real por padrão; se o Chrome recusar o attach, registra e cai no content script. */
export async function actWithFallback(o: ActOptions): Promise<void> {
  try {
    await o.viaCdp();
    return;
  } catch (err) {
    if (!(err instanceof DebuggerUnavailableError)) throw err;
    console.warn(`[radar] ${err.message}; usando fallback do content script`);
  }
  if (!(await o.fallback())) {
    throw new RpcError("ACTION_FAILED", "não foi possível executar a ação nesta página");
  }
}

/** Upload só existe via debugger: se o attach falhar, o erro diz o que fazer. */
export async function uploadWithDebugger(run: () => Promise<void>): Promise<void> {
  try {
    await run();
  } catch (err) {
    if (err instanceof DebuggerUnavailableError) {
      console.warn(`[radar] ${err.message}`);
      throw new RpcError(
        "UPLOAD_UNAVAILABLE",
        "não foi possível anexar o arquivo: o Chrome recusou o debugger (feche o DevTools ou outra ferramenta de depuração nesta aba)",
      );
    }
    throw err;
  }
}
