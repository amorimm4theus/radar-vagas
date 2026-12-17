import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { sampleJobs } from "../../mocks/data";
import { renderWithProviders } from "../../test/render";
import { JobsTable } from "./JobsTable";

describe("JobsTable", () => {
  it("renderiza título, empresa, modo, salário, techs e status", () => {
    renderWithProviders(<JobsTable jobs={sampleJobs.slice(0, 3)} onSelect={() => {}} />);
    const first = sampleJobs[0];
    if (!first) throw new Error("sem dados");
    const row = screen.getByText(first.title).closest("tr");
    expect(row).not.toBeNull();
    const r = within(row as HTMLElement);
    expect(r.getByText(first.company)).toBeInTheDocument();
    expect(r.getByText(String(first.score))).toBeInTheDocument();
    expect(r.getByText("Remoto")).toBeInTheDocument();
    expect(r.getByText(/R\$/)).toBeInTheDocument();
    expect(r.getByText(first.techs[0] as string)).toBeInTheDocument();
    expect(r.getByText("Nova")).toBeInTheDocument();
    expect(screen.getAllByRole("row")).toHaveLength(4);
  });

  it("chama onSelect ao clicar na linha", async () => {
    const onSelect = vi.fn();
    renderWithProviders(<JobsTable jobs={sampleJobs.slice(0, 2)} onSelect={onSelect} />);
    await userEvent.click(screen.getByText((sampleJobs[1] as { title: string }).title));
    expect(onSelect).toHaveBeenCalledWith(sampleJobs[1]);
  });

  it("tooltip da nota mostra os 3 motivos de maior impacto", async () => {
    const job = sampleJobs[0];
    if (!job) throw new Error("sem dados");
    renderWithProviders(<JobsTable jobs={[job]} onSelect={() => {}} />);
    await userEvent.hover(screen.getByLabelText(`Pontuação ${Math.round(job.score)}`));
    expect(
      await screen.findByText("+30 tecnologias: Node.js, React (2 de 3 do seu perfil)"),
    ).toBeInTheDocument();
    expect(screen.getByText("+20 modo remoto aceito")).toBeInTheDocument();
    expect(screen.getByText("−60% evita: Java")).toBeInTheDocument();
    expect(screen.queryByText("info: exige mudança (você aceita)")).not.toBeInTheDocument();
  });
});
