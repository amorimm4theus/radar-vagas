import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "../../test/render";
import { TokenBox } from "./TokenBox";

describe("TokenBox", () => {
  it("mostra o token mascarado por padrão e revela ao clicar", async () => {
    renderWithProviders(<TokenBox token="segredo-abc-123" />);
    expect(screen.queryByText("segredo-abc-123")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Copiar token/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Mostrar token" }));
    expect(screen.getByText("segredo-abc-123")).toBeInTheDocument();
  });
});
