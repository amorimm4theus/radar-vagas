import { Notifications } from "@mantine/notifications";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AgentRun } from "../../api/types";
import { useStartAgentRun } from "../../hooks/useAgent";
import { renderWithProviders } from "../../test/render";
import { TaskCard } from "./TaskCard";

const run = (over: Partial<AgentRun>): AgentRun => ({
  id: "r1",
  task: "Tarefa X",
  status: "awaiting_answer",
  startedAt: "2026-01-01T00:00:00Z",
  finishedAt: null,
  steps: 2,
  usage: { promptTokens: 1000, completionTokens: 234, calls: 2 },
  question: { id: 9, text: "Qual CPF?", askedAt: "2026-01-01T00:00:00Z" },
  summary: "",
  tabs: [],
  ...over,
});

afterEach(() => vi.restoreAllMocks());

describe("TaskCard", () => {
  it("envia a resposta para a tarefa correta", async () => {
    const onAnswer = vi.fn();
    renderWithProviders(<TaskCard run={run({ id: "zz" })} onAnswer={onAnswer} onStop={() => {}} />);
    expect(screen.getByText("Aguardando resposta")).toBeInTheDocument();
    expect(screen.getByText(/2 passos · 1\.234 tokens/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Sua resposta"), "123{Enter}");
    expect(onAnswer).toHaveBeenCalledWith("zz", { id: 9, answer: "123", remember: false });
  });

  it("Parar chama onStop com o id; tarefa finalizada não tem Parar", async () => {
    const onStop = vi.fn();
    const { unmount } = renderWithProviders(
      <TaskCard
        run={run({ id: "a", question: null, status: "running" })}
        onAnswer={() => {}}
        onStop={onStop}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: /Parar/ }));
    expect(onStop).toHaveBeenCalledWith("a");
    unmount();
    renderWithProviders(
      <TaskCard
        run={run({ question: null, status: "finished" })}
        onAnswer={() => {}}
        onStop={() => {}}
      />,
    );
    expect(screen.queryByRole("button", { name: /Parar/ })).toBeNull();
  });
});

function Starter() {
  const m = useStartAgentRun();
  return (
    <>
      <Notifications />
      <button type="button" onClick={() => m.mutate("x")}>
        go
      </button>
    </>
  );
}

describe("429 ao iniciar", () => {
  it("mostra aviso amigável", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: "limite" }), { status: 429 }),
    );
    renderWithProviders(<Starter />);
    await userEvent.click(screen.getByRole("button", { name: "go" }));
    await waitFor(() => expect(screen.getByText("Já há 3 tarefas rodando")).toBeInTheDocument());
  });
});
