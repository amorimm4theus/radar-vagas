// Tela de primeiro uso do painel lateral.
import { useState } from "react";
import { type OnboardingStep, onboardingDone } from "../../lib/onboarding";

const MARK = { ok: "✓", pending: "○", loading: "…" } as const;

export function Onboarding({ steps }: { steps: OnboardingStep[] }) {
  const [open, setOpen] = useState(false);
  const done = onboardingDone(steps);

  if (done && !open) {
    return (
      <div className="ready" data-testid="onboarding-done">
        <span className="dot ok" aria-hidden="true" />
        <span>Tudo pronto</span>
        <button
          type="button"
          className="btn sm"
          aria-expanded={false}
          onClick={() => setOpen(true)}
        >
          Ver checklist
        </button>
      </div>
    );
  }
  const okCount = steps.filter((s) => s.state === "ok").length;
  return (
    <section className="onboarding" aria-label="Primeiros passos" data-testid="onboarding">
      <h2>
        Primeiros passos{" "}
        <span className="kicker" aria-live="polite">
          {okCount}/{steps.length}
        </span>
      </h2>
      <ol className="steps">
        {steps.map((s) => (
          <li key={s.id} className={`step-item ${s.state}`} data-state={s.state}>
            <span className="mark" aria-hidden="true">
              {MARK[s.state]}
            </span>
            <div>
              <div className="lbl">
                {s.label}
                <span className="sr-only">
                  {s.state === "ok"
                    ? " (concluído)"
                    : s.state === "loading"
                      ? " (verificando)"
                      : " (pendente)"}
                </span>
              </div>
              {s.state === "pending" && (
                <div className="hint">
                  {s.hint}{" "}
                  {s.href && (
                    <a href={s.href} target="_blank" rel="noreferrer">
                      abrir ↗
                    </a>
                  )}
                </div>
              )}
            </div>
          </li>
        ))}
      </ol>
      {done && (
        <button type="button" className="btn sm" onClick={() => setOpen(false)}>
          Recolher
        </button>
      )}
    </section>
  );
}
