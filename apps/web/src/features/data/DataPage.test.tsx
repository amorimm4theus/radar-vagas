import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../test/render";
import { DataPage } from "./DataPage";

afterEach(() => vi.unstubAllGlobals());

const counts = {
  dryRun: true,
  jobs: { added: 3, updated: 2, unchanged: 1 },
  siteNotes: { added: 4, skipped: 0 },
  agentRuns: { added: 5, skipped: 0 },
  profile: { replaced: false },
};

describe("DataPage", () => {
  it("mostra o aviso de privacidade e o botão de backup", () => {
    renderWithProviders(<DataPage />);
    expect(
      screen.getByText("Tudo fica no seu computador. Nada é enviado para servidores do Radar."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Baixar backup/ })).toHaveAttribute(
      "href",
      "/api/backup",
    );
  });

  it("faz dry-run, confirma com as contagens e só então aplica", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(
        async (url: string) =>
          new Response(
            JSON.stringify(url.includes("dryRun=1") ? counts : { ...counts, dryRun: false }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
      );
    vi.stubGlobal("fetch", fetchMock);
    renderWithProviders(<DataPage />);
    const file = new File(
      [JSON.stringify({ format: "radar-backup", version: 1 })],
      "radar-backup.json",
      { type: "application/json" },
    );
    await userEvent.upload(screen.getByLabelText("Restaurar"), file);
    await screen.findByText(/3 vagas novas/);
    expect(fetchMock.mock.calls[0]?.[0]).toContain("dryRun=1");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole("button", { name: "Aplicar restauração" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(String(fetchMock.mock.calls[1]?.[0])).not.toContain("dryRun");
  });

  it("avisa quando o arquivo não é JSON", async () => {
    vi.stubGlobal("fetch", vi.fn());
    renderWithProviders(<DataPage />);
    await userEvent.upload(
      screen.getByLabelText("Restaurar"),
      new File(["não é json"], "x.json", { type: "application/json" }),
    );
    expect(await screen.findByText(/não é um JSON válido/)).toBeInTheDocument();
  });
});
