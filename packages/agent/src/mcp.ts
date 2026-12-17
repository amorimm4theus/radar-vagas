import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { BlockedError } from "@radar/core";
import { buildRegistry } from "./registry.js";
import type { ToolDeps } from "./types.js";

/** Expõe o mesmo registry como servidor MCP via stdio. */
export async function serveMcp(deps: ToolDeps): Promise<void> {
  const server = new McpServer({ name: "radar-vagas", version: "0.1.0" });
  for (const t of buildRegistry(deps)) {
    server.registerTool(
      t.name,
      { description: t.description, inputSchema: t.schema },
      async (args: Record<string, unknown>) => {
        try {
          return { content: [{ type: "text" as const, text: await t.handler(args) }] };
        } catch (e) {
          return {
            isError: true,
            content: [
              {
                type: "text" as const,
                text:
                  e instanceof BlockedError
                    ? `BLOQUEADO: ação humana necessária — ${e.message}`
                    : String(e),
              },
            ],
          };
        }
      },
    );
  }
  await server.connect(new StdioServerTransport());
}
