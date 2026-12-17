import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/render";
import { QuestionCard } from "./QuestionCard";
import { TaskForm } from "./TaskForm";

describe("QuestionCard", () => {
  it("envia a resposta com id e remember", async () => {
    const onAnswer = vi.fn();
    renderWithProviders(
      <QuestionCard question={{ id: 7, text: "Qual seu CPF?" }} onAnswer={onAnswer} />,
    );
    expect(screen.getByText("O agente precisa de você")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Sua resposta"), "123");
    await userEvent.click(screen.getByLabelText("Lembrar esta resposta"));
    await userEvent.click(screen.getByRole("button", { name: "Responder" }));
    expect(onAnswer).toHaveBeenCalledWith({ id: 7, answer: "123", remember: true });
  });

  it("envia com Enter", async () => {
    const onAnswer = vi.fn();
    renderWithProviders(<QuestionCard question={{ id: 1, text: "?" }} onAnswer={onAnswer} />);
    await userEvent.type(screen.getByLabelText("Sua resposta"), "sim{Enter}");
    expect(onAnswer).toHaveBeenCalledWith({ id: 1, answer: "sim", remember: false });
  });
});

describe("TaskForm", () => {
  it("desabilita Iniciar quando a IA não está configurada", async () => {
    renderWithProviders(<TaskForm configured={false} onStart={() => {}} />);
    await userEvent.type(screen.getByRole("textbox"), "fazer algo");
    expect(screen.getByRole("button", { name: /Iniciar agente/ })).toBeDisabled();
  });

  it("habilita ao escolher um exemplo e inicia", async () => {
    const onStart = vi.fn();
    renderWithProviders(<TaskForm configured onStart={onStart} />);
    const btn = screen.getByRole("button", { name: /Iniciar agente/ });
    expect(btn).toBeDisabled();
    await userEvent.click(screen.getByText(/Liste minhas vagas/));
    expect(btn).toBeEnabled();
    await userEvent.click(btn);
    expect(onStart).toHaveBeenCalledWith(expect.stringContaining("nota acima de 70"));
  });
});
