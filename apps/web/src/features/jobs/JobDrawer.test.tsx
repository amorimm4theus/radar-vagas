import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { sampleJobs } from "../../mocks/data";
import { renderWithProviders } from "../../test/render";
import { JobDrawer } from "./JobDrawer";

describe("JobDrawer", () => {
  it("mostra 'Por que essa nota' com marcadores por tipo", async () => {
    const job = sampleJobs[0];
    if (!job) throw new Error("sem dados");
    renderWithProviders(<JobDrawer job={job} onClose={() => {}} />);
    expect(await screen.findByText("Por que essa nota")).toBeInTheDocument();
    expect(screen.getByText("+20 modo remoto aceito")).toBeInTheDocument();
    expect(screen.getByText("−60% evita: Java").closest("li")).toHaveAttribute(
      "data-kind",
      "minus",
    );
    expect(screen.getByText("info: exige mudança (você aceita)").closest("li")).toHaveAttribute(
      "data-kind",
      "info",
    );
  });

  it("explica quando a vaga não tem motivos", async () => {
    const job = { ...(sampleJobs[0] as (typeof sampleJobs)[number]), scoreReasons: [] };
    renderWithProviders(<JobDrawer job={job} onClose={() => {}} />);
    expect(await screen.findByText(/Sem detalhes para esta vaga/)).toBeInTheDocument();
  });
});
