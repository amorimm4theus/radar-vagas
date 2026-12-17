// Formulário "Nova tarefa" do painel lateral: texto livre, exemplos e uso da aba atual.
import { useState } from "react";
import { type ActiveTab, composeTask } from "../../lib/settings";
import { type TasksApi, TasksApiError } from "../../lib/tasks-api";

const CHIPS = [
  "Ler a vaga aberta e salvar como interesse",
  "Preencher o formulário aberto e parar antes de enviar",
  "Comparar as abas abertas",
];

async function activeTab(): Promise<ActiveTab | null> {
  const [t] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return t?.url ? { url: t.url, title: t.title ?? "" } : null;
}

export function Composer({
  base,
  api,
  online,
  agent,
  onStarted,
}: {
  base: string;
  api: TasksApi;
  online: boolean | null;
  agent: { configured: boolean } | null;
  onStarted: () => Promise<void>;
}) {
  const [task, setTask] = useState("");
  const [useTab, setUseTab] = useState(false);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  const start = async () => {
    setError("");
    setSending(true);
    try {
      await api.startRun(composeTask(task, useTab ? await activeTab() : null));
      setTask("");
      await onStarted();
    } catch (e) {
      setError(e instanceof TasksApiError ? e.message : "Não foi possível iniciar a tarefa");
    } finally {
      setSending(false);
    }
  };

  return (
    <section aria-label="Nova tarefa">
      <h2>Nova tarefa</h2>
      <div className="composer">
        <textarea
          aria-label="O que o agente deve fazer?"
          value={task}
          onChange={(e) => setTask(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && task.trim()) void start();
          }}
        />
        {!task && (
          <span className="ph">
            {"> o que o agente deve fazer? "}
            <span className="caret">_</span>
          </span>
        )}
      </div>
      <div className="chips">
        {CHIPS.map((c) => (
          <button key={c} type="button" className="chip" onClick={() => setTask(c)}>
            {c}
          </button>
        ))}
      </div>
      <div className="row">
        <label className="toggle">
          <input type="checkbox" checked={useTab} onChange={(e) => setUseTab(e.target.checked)} />
          Usar aba atual
        </label>
        <button
          type="button"
          className="btn primary"
          disabled={!task.trim() || sending || online === false}
          onClick={() => void start()}
        >
          Iniciar
        </button>
      </div>
      {agent && !agent.configured && online && (
        <p className="note" data-testid="ai-missing">
          A IA ainda não está configurada, então o agente não consegue começar.{" "}
          <a href={`${base}/agente`} target="_blank" rel="noreferrer">
            Configurar ↗
          </a>
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
