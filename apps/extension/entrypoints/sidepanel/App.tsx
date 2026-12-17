// Painel lateral: estado da conexão, tarefa em andamento e atalhos.
import { useEffect, useState } from "react";
import { buildOnboarding } from "../../lib/onboarding";
import { statusInfo } from "../../lib/run-status";
import { queueLine } from "../../lib/tasks-api";
import { Composer } from "./Composer";
import { ConnectionSection, PAIR_LABEL } from "./ConnectionSection";
import { useApiBase, usePairing, useRuns, useSetup } from "./hooks";
import { Onboarding } from "./Onboarding";
import { RunCard } from "./RunCard";
import { Settings } from "./Settings";

export function App() {
  const [base, saveBase] = useApiBase();
  const pairing = usePairing();
  const { api, runs, online, queue, timeline, refresh } = useRuns(base);

  const { agent, profile } = useSetup(base, online);
  const steps = buildOnboarding({
    online,
    paired: pairing.status === "connected",
    agent,
    profile,
    base,
  });
  const shortcut = useShortcut();

  const paired = pairing.status === "connected";
  const dot = online && paired ? "ok" : online || paired ? "warn" : "";
  const connTitle = `Servidor ${online ? "acessível" : "fora do ar"} · extensão ${PAIR_LABEL[pairing.status]}`;
  const ordered = [...runs].sort(
    (a, b) => Number(statusInfo(b.status).active) - Number(statusInfo(a.status).active),
  );

  return (
    <div className="app">
      <header className="header">
        <img src="/brand/logo.svg" alt="" />
        <div className="brand">
          <span className="wordmark">RADAR</span>
          <span className="kicker">por Matheus Amorim</span>
        </div>
        <span className="conn" title={connTitle} data-testid="conn">
          <span className={`dot ${dot}`} />
          {paired && online ? "online" : online ? "sem pareamento" : "offline"}
        </span>
        <a className="kicker" href={base} target="_blank" rel="noreferrer">
          portal ↗
        </a>
        <span className="scan" />
      </header>

      <main>
        <Onboarding steps={steps} />

        <Composer base={base} api={api} online={online} agent={agent} onStarted={refresh} />

        <section aria-label="Tarefas">
          <h2>Tarefas</h2>
          {queueLine(queue) && (
            <p className="queue" data-testid="queue-line">
              {queueLine(queue)}
            </p>
          )}
          {online === null ? (
            <div className="cards" aria-busy="true" data-testid="loading">
              <div className="card skeleton" />
            </div>
          ) : online === false ? (
            <div className="empty" data-testid="offline">
              <div className="prompt">&gt; _</div>
              Não encontrei o servidor do Radar em <strong>{base}</strong>.<br />
              Inicie o Radar de Vagas e esta lista volta sozinha.
            </div>
          ) : ordered.length === 0 ? (
            <div className="empty">
              <div className="prompt">&gt; _</div>
              Nenhuma tarefa ainda. Descreva o que o agente deve fazer acima ou toque em um exemplo.
            </div>
          ) : (
            <div className="cards">
              {ordered.map((r) => (
                <RunCard
                  key={r.id}
                  run={r}
                  events={timeline[r.id] ?? []}
                  api={api}
                  base={base}
                  onChange={refresh}
                />
              ))}
            </div>
          )}
        </section>

        <ConnectionSection base={base} saveBase={saveBase} state={pairing} />

        <Settings />
      </main>

      <footer className="footer">
        <div>Por padrão, o Radar nunca envia, salva ou publica por você.</div>
        <div data-testid="footer-meta">
          v{chrome.runtime.getManifest().version} · atalho <kbd>{shortcut}</kbd>
        </div>
      </footer>
    </div>
  );
}

function useShortcut() {
  const [key, setKey] = useState("Alt+Shift+R");
  useEffect(() => {
    chrome.commands
      ?.getAll()
      .then((all) => {
        const k = all.find((c) => c.name === "_execute_action")?.shortcut;
        setKey(k || "sem atalho");
      })
      .catch(() => undefined);
  }, []);
  return key;
}
