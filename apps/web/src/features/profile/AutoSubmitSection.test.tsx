import type { AutoSubmit } from "@radar/contracts";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/render";
import { AutoSubmitSection } from "./AutoSubmitSection";

vi.mock("../../hooks/useProfile", () => ({
  useAutoSubmit: () => ({
    isError: false,
    data: {
      mode: "por-site",
      minScore: 60,
      dailyLimit: 10,
      usedToday: 1,
      requireReviewedCount: 3,
      domains: [
        { domain: "gupy.io", enabled: false, reviewed: 3, canEnable: true },
        { domain: "lever.co", enabled: false, reviewed: 1, canEnable: false },
      ],
    },
  }),
}));

const value: AutoSubmit = {
  mode: "por-site",
  domains: [],
  dailyLimit: 10,
  minScore: 60,
  requireReviewedCount: 3,
};

describe("AutoSubmitSection", () => {
  it("avisa do risco e mostra o progresso por site", () => {
    renderWithProviders(<AutoSubmitSection value={value} onChange={() => {}} />);
    expect(screen.getByText("Envio automático (avançado)")).toBeInTheDocument();
    expect(screen.getByText(/não tem volta/)).toBeInTheDocument();
    expect(screen.getByText("você revisou 3 de 3 candidaturas neste site")).toBeInTheDocument();
    expect(screen.getByText("você revisou 1 de 3 candidaturas neste site")).toBeInTheDocument();
  });

  it("começa desligado e só deixa ligar quem cumpriu o mínimo", async () => {
    const onChange = vi.fn();
    renderWithProviders(<AutoSubmitSection value={value} onChange={onChange} />);
    const gupy = screen.getByRole("switch", { name: /gupy\.io/ });
    const lever = screen.getByRole("switch", { name: /lever\.co/ });
    expect(gupy).not.toBeChecked();
    expect(lever).toBeDisabled();
    await userEvent.click(gupy);
    expect(onChange).toHaveBeenCalledWith({ ...value, domains: ["gupy.io"] });
  });

  it("modo volume mostra a nota mínima e esconde os sites", () => {
    renderWithProviders(
      <AutoSubmitSection
        value={{ ...value, mode: "volume", dailyLimit: 30 }}
        onChange={() => {}}
      />,
    );
    expect(screen.getByText("Nota mínima da vaga: 60")).toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: /gupy\.io/ })).toBeNull();
    expect(screen.getByText(/CAPTCHA ou bloqueio/)).toBeInTheDocument();
  });

  it("trocar o modo avisa o formulário", async () => {
    const onChange = vi.fn();
    renderWithProviders(
      <AutoSubmitSection value={{ ...value, mode: "off" }} onChange={onChange} />,
    );
    await userEvent.click(screen.getByText("Volume"));
    expect(onChange).toHaveBeenCalledWith({ ...value, mode: "volume" });
  });
});
