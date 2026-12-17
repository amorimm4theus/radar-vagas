// Seção "Configurações" do painel lateral: animação do cursor e aviso sobre digitação real.
import { useCursorSetting } from "./hooks";

const TYPING_INFO =
  "Digitação real ativa: o Chrome mostra a faixa 'começou a depurar este navegador' durante cada ação.";

export function Settings() {
  const cursor = useCursorSetting();
  return (
    <details className="conexao" data-testid="settings">
      <summary>Configurações</summary>
      <div className="body">
        <div className="setting" data-testid="cursor-setting">
          <div>
            <div className="lbl">Animação do cursor</div>
            <div className="hint">
              Mostra um cursor deslizando até cada campo antes da ação. Desligada, o agente fica
              mais rápido.
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={cursor.on}
            aria-label="Animação do cursor"
            className={`switch${cursor.on ? " on" : ""}`}
            onClick={cursor.toggle}
          >
            <span />
          </button>
        </div>
        <p className="hint" data-testid="typing-info">
          {TYPING_INFO}
        </p>
      </div>
    </details>
  );
}
