// Rótulos e cores dos estados e eventos do agente.
import type { LogEvent } from "@radar/contracts";
import type { AgentRunStatus } from "../../api/types";

export const AGENT_STATUS_LABEL: Record<AgentRunStatus, string> = {
  running: "Rodando",
  awaiting_answer: "Aguardando resposta",
  loop: "Em loop",
  finished: "Concluído",
  awaiting_human: "Aguardando você",
  blocked: "Bloqueado",
  max_steps: "Limite de passos",
  no_tool_calls: "Sem ação",
  cancelled: "Cancelado",
  error: "Erro",
};

export const AGENT_STATUS_COLOR: Record<AgentRunStatus, string> = {
  running: "accent",
  awaiting_answer: "yellow",
  loop: "orange",
  finished: "green",
  awaiting_human: "yellow",
  blocked: "orange",
  max_steps: "orange",
  no_tool_calls: "gray",
  cancelled: "gray",
  error: "red",
};

export const agentStatusLabel = (s: string): string => AGENT_STATUS_LABEL[s as AgentRunStatus] ?? s;

const nf = new Intl.NumberFormat("pt-BR");
export const formatTokens = (n: number) => nf.format(n);

/** Texto amigável para um evento do escopo "agent". */
export function describeAgentEvent(e: LogEvent): string {
  const d = e.data ?? {};
  if (e.message === "passo") {
    const step = Number(d.step ?? 0);
    const prompt = Number(d.prompt ?? 0);
    const completion = Number(d.completion ?? 0);
    return `Passo ${step} · ${formatTokens(prompt)} tokens de entrada, ${formatTokens(completion)} de saída`;
  }
  if (e.message === "ferramenta") return `Usando a ferramenta ${String(d.name ?? "?")}`;
  if (e.message === "bloqueado")
    return `Bloqueado em ${String(d.source ?? "?")}: ${String(d.reason ?? "")}`;
  if (e.message === "fim") {
    return `Fim (${agentStatusLabel(String(d.status ?? ""))}) em ${Number(d.steps ?? 0)} passos`;
  }
  return e.message;
}
