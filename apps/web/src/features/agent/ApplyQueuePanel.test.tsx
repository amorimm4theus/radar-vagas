import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { QueueStatus } from "../../api/client";
import { renderWithProviders } from "../../test/render";
import { ApplyQueuePanel, queueSummary } from "./ApplyQueuePanel";

const start = vi.fn();
const stop = vi.fn();
let data: QueueStatus;

vi.mock("../../hooks/useAgent", () => ({
  useApplyQueue: () => ({ data }),
  useStartApplyQueue: () => ({ mutate: start, isPending: false }),
  useStopApplyQueue: () => ({ mutate: stop, isPending: false }),
}));

const base: QueueStatus = {
  state: "idle",
  reason: null,
  startedAt: null,
  minScore: null,
  total: 0,
  done: 0,
  submitted: 0,
  awaitingReview: 0,
  failed: 0,
  items: [],
};

describe("ApplyQueuePanel", () => {
  it("inicia a fila com nota mínima e máximo", async () => {
    data = base;
    renderWithProviders(<ApplyQueuePanel />);
    expect(screen.getByRole("button", { name: "Parar" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Iniciar fila" }));
    expect(start).toHaveBeenCalledWith({ minScore: 60, max: 10 });
  });

  it("mostra o progresso ao vivo e permite parar", async () => {
    data = {
      ...base,
      state: "running",
      total: 3,
      done: 1,
      submitted: 1,
      items: [
        { jobId: "a", title: "Dev PHP", company: "Acme", score: 88, url: "u", state: "submitted" },
        { jobId: "b", title: "Dev TS", company: "Beta", score: 80, url: "u", state: "running" },
        { jobId: "c", title: "Dev JS", company: "Cia", score: 70, url: "u", state: "queued" },
      ],
    };
    renderWithProviders(<ApplyQueuePanel />);
    expect(
      screen.getByText("1 de 3 · 1 enviadas · 0 para revisar · 0 com falha"),
    ).toBeInTheDocument();
    expect(screen.getByText("Dev PHP · Acme · 88")).toBeInTheDocument();
    expect(screen.getByText("enviada")).toBeInTheDocument();
    expect(screen.getByText("aplicando")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Iniciar fila" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Parar" }));
    expect(stop).toHaveBeenCalled();
  });

  it("avisa quando a fila pausa por CAPTCHA", () => {
    data = { ...base, state: "paused", total: 2, reason: "bloqueio em Acme: CAPTCHA" };
    renderWithProviders(<ApplyQueuePanel />);
    expect(screen.getByText("Fila pausada")).toBeInTheDocument();
    expect(screen.getByText("bloqueio em Acme: CAPTCHA")).toBeInTheDocument();
    expect(queueSummary(data)).toContain("0 de 2");
    expect(screen.getByRole("button", { name: "Retomar fila" })).toBeInTheDocument();
  });
});
