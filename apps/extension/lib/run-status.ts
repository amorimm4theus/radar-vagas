export type Tone = "teal" | "peach" | "muted" | "danger";

export interface StatusInfo {
  label: string;
  tone: Tone;
  /** Ainda consome o limite de tarefas paralelas. */
  active: boolean;
}

const MAP: Record<string, StatusInfo> = {
  queued: { label: "Na fila", tone: "muted", active: true },
  running: { label: "Rodando", tone: "teal", active: true },
  waiting: { label: "Aguardando você", tone: "peach", active: true },
  waiting_user: { label: "Aguardando você", tone: "peach", active: true },
  done: { label: "Concluída", tone: "teal", active: false },
  completed: { label: "Concluída", tone: "teal", active: false },
  stopped: { label: "Parada", tone: "muted", active: false },
  cancelled: { label: "Parada", tone: "muted", active: false },
  error: { label: "Erro", tone: "danger", active: false },
  failed: { label: "Erro", tone: "danger", active: false },
};

export const TONE_COLOR: Record<Tone, string> = {
  teal: "#00c9ae",
  peach: "#f0c9a0",
  muted: "#a9b1be",
  danger: "#f08a8a",
};

/** Status do servidor -> rótulo em pt-BR e cor. Desconhecido vira o texto cru, neutro. */
export function statusInfo(status: string): StatusInfo {
  return MAP[status] ?? { label: status || "Desconhecido", tone: "muted", active: false };
}
