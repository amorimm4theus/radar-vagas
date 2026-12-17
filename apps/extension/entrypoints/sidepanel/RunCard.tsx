import { useState } from "react";
import { statusInfo } from "../../lib/run-status";
import type { Run, StepEvent, TasksApi } from "../../lib/tasks-api";
import { useAutoSubmitDomains } from "./hooks";

const fmtTokens = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

async function focusTabs(tabs: number[]) {
  const id = tabs[0];
  if (id === undefined) return;
  try {
    const tab = await chrome.tabs.get(id);
    await chrome.tabs.update(id, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
    if (tab.groupId !== undefined && tab.groupId >= 0) {
      await chrome.tabGroups.update(tab.groupId, { collapsed: false });
    }
  } catch {
    // aba fechada: nada a focar
  }
}

export function RunCard({
  run,
  events,
  api,
  base,
  onChange,
}: {
  base: string;
  run: Run;
  events: StepEvent[];
  api: TasksApi;
  onChange: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [answer, setAnswer] = useState("");
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const info = statusInfo(run.status);
  const autoDomains = useAutoSubmitDomains(base, run.tabs, info.active);
  const last = events.at(-1);
  const stepText = last?.text || run.summary || (info.active ? "Preparando…" : "—");

  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
      onChange();
    }
  };
  const send = () =>
    act(async () => {
      if (!run.question || !answer.trim()) return;
      await api.answer(run.id, {
        questionId: run.question.id,
        answer: answer.trim(),
        remember: remember || undefined,
      });
      setAnswer("");
      setRemember(false);
    });

  return (
    <article
      className={`card${run.question ? " ask" : ""}`}
      data-testid="run-card"
      aria-label={`Tarefa: ${run.task}`}
      aria-description={open ? "passos abertos; Esc recolhe" : "Enter mostra os passos"}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: card navegável por teclado (Enter expande, Esc recolhe)
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) {
          if (e.key === "Escape") setOpen(false);
          return;
        }
        if (e.key === "Enter") setOpen(true);
        if (e.key === "Escape") setOpen(false);
      }}
    >
      <div className="card-top">
        <span className={`pill ${info.tone}`}>{info.label}</span>
        <span className="meta">
          {run.steps} {run.steps === 1 ? "passo" : "passos"} · {fmtTokens(run.usage.totalTokens)}{" "}
          tokens
        </span>
      </div>
      <p className="task" title={run.task}>
        {run.task}
      </p>
      <p className="step">{stepText}</p>
      {autoDomains.length > 0 && (
        <p className="meta" data-testid="auto-submit-badge">
          <span className="pill peach">envio automático: {autoDomains.join(", ")}</span>
        </p>
      )}

      {run.question && info.active && (
        <div className="question">
          <p>{run.question.text}</p>
          <input
            type="text"
            value={answer}
            placeholder="sua resposta"
            onChange={(e) => setAnswer(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && void send()}
          />
          <div className="row">
            <label className="toggle">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
              />
              lembrar
            </label>
            <button
              type="button"
              className="btn primary sm"
              disabled={busy || !answer.trim()}
              onClick={() => void send()}
            >
              Responder
            </button>
          </div>
        </div>
      )}

      {open && (
        <ol className="timeline">
          {events.length === 0 && <li>O agente ainda não registrou passos.</li>}
          {events.map((e) => (
            <li key={`${e.step}-${e.kind}`}>
              <span className="n">{e.step}</span>
              <span>
                {e.kind}: {e.text}
              </span>
            </li>
          ))}
        </ol>
      )}

      <div className="actions">
        <button
          type="button"
          className="btn sm"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? "Ocultar passos" : "Passos"}
        </button>
        <button
          type="button"
          className="btn sm"
          disabled={run.tabs.length === 0}
          onClick={() => void focusTabs(run.tabs)}
        >
          Ver abas
        </button>
        {info.active && (
          <button
            type="button"
            className="btn sm danger"
            disabled={busy}
            onClick={() => void act(() => api.stop(run.id))}
          >
            Parar
          </button>
        )}
      </div>
    </article>
  );
}
