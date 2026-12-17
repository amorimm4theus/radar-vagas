// Seção "Conexão" do painel lateral: URL do servidor e token de pareamento.
import { useEffect, useState } from "react";
import { KEYS } from "../../lib/connection";
import { DEFAULT_API_BASE, wsUrlFor } from "../../lib/settings";
import type { usePairing } from "./hooks";

export const PAIR_LABEL = {
  connected: "pareada",
  connecting: "conectando…",
  disconnected: "não pareada",
  "invalid-token": "token recusado",
} as const;

export function ConnectionSection({
  base,
  saveBase,
  state,
}: {
  base: string;
  saveBase: (v: string) => Promise<string>;
  state: ReturnType<typeof usePairing>;
}) {
  const [token, setToken] = useState("");
  const [url, setUrl] = useState(base);
  const [showToken, setShowToken] = useState(false);
  useEffect(() => setUrl(base), [base]);
  useEffect(() => {
    chrome.storage.local.get(KEYS.token).then((r) => setToken((r[KEYS.token] as string) ?? ""));
  }, []);

  const connect = async () => {
    const next = await saveBase(url);
    await chrome.storage.local.set({
      [KEYS.token]: token.trim(),
      [KEYS.serverUrl]: wsUrlFor(next),
    });
    await chrome.runtime.sendMessage({ type: "connect" });
  };

  return (
    <details className="conexao" open={state.status !== "connected"}>
      <summary>Conexão</summary>
      <div className="body">
        <span className="kicker" data-testid="status">
          Extensão: {PAIR_LABEL[state.status]}
          {state.detail ? ` (${state.detail})` : ""}
        </span>
        <label>
          URL do servidor
          <input
            type="text"
            value={url}
            placeholder={DEFAULT_API_BASE}
            onChange={(e) => setUrl(e.target.value)}
          />
        </label>
        <label>
          Token de pareamento
          <span className="pw">
            <input
              type={showToken ? "text" : "password"}
              value={token}
              autoComplete="off"
              placeholder="cole o token do portal"
              onChange={(e) => setToken(e.target.value)}
            />
            <button
              type="button"
              className="btn sm"
              aria-pressed={showToken}
              onClick={() => setShowToken((v) => !v)}
            >
              {showToken ? "ocultar" : "mostrar"}
            </button>
          </span>
        </label>
        <button type="button" className="btn primary" disabled={!token.trim()} onClick={connect}>
          Conectar
        </button>
      </div>
    </details>
  );
}
