import { createAgentApi } from "../lib/agent-api";

/** Injetado sob demanda (chrome.scripting.executeScript), não fica em todas as páginas. */
export default defineUnlistedScript(() => {
  const g = globalThis as unknown as { __radar?: unknown };
  // Reinjeções reaproveitam a API: o cursor lembra a última posição na página.
  g.__radar ??= createAgentApi(document);
});
