import { describe, expect, it } from "vitest";
import { AGENT_STATUS_COLOR, agentStatusLabel, describeAgentEvent } from "./labels";

describe("labels do agente", () => {
  it("traduz status para pt-BR", () => {
    expect(agentStatusLabel("finished")).toBe("Concluído");
    expect(agentStatusLabel("awaiting_human")).toBe("Aguardando você");
    expect(agentStatusLabel("max_steps")).toBe("Limite de passos");
    expect(agentStatusLabel("running")).toBe("Rodando");
    expect(agentStatusLabel("awaiting_answer")).toBe("Aguardando resposta");
    expect(agentStatusLabel("loop")).toBe("Em loop");
    expect(agentStatusLabel("cancelled")).toBe("Cancelado");
    expect(AGENT_STATUS_COLOR.error).toBe("red");
    expect(agentStatusLabel("xyz")).toBe("xyz");
  });

  it("descreve o evento de passo", () => {
    const text = describeAgentEvent({
      at: "2026-01-01T00:00:00Z",
      level: "info",
      scope: "agent",
      message: "passo",
      data: { step: 3, prompt: 1240, completion: 50 },
    });
    expect(text).toMatch(/^Passo 3 · 1\.240 tokens de entrada/);
  });
});
