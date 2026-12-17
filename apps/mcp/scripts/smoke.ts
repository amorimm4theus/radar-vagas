import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

// Lê o comando do .mcp.json da raiz do worktree, trocando o --dir pelo próprio checkout.
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const cfg = (await import("node:fs")).readFileSync(resolve(root, ".mcp.json"), "utf8");
const spec = JSON.parse(cfg).mcpServers["radar-vagas"] as { command: string; args: string[] };
const args = spec.args;

const client = new Client({ name: "smoke", version: "0" });
await client.connect(
  new StdioClientTransport({ command: spec.command, args, cwd: root, stderr: "inherit" }),
);

const show = (title: string, r: unknown, max = 600) => {
  const x = r as { isError?: boolean; content: { text: string }[] };
  const t = x.content.map((c) => c.text).join("\n");
  console.log(
    `\n## ${title}${x.isError ? " [isError]" : ""}\n${t.length > max ? `${t.slice(0, max)}…` : t}`,
  );
};

const { tools } = await client.listTools();
console.log(`${tools.length} ferramentas: ${tools.map((t) => t.name).join(", ")}`);
console.log(`prompts: ${(await client.listPrompts()).prompts.map((p) => p.name).join(", ")}`);

show("radar_status", await client.callTool({ name: "radar_status", arguments: {} }));
const list = await client.callTool({
  name: "buscar_vagas",
  arguments: { sort: "score", limit: 5 },
});
show("buscar_vagas", list);
const first = (list as { content: { text: string }[] }).content[0]?.text
  .split("\n")[2]
  ?.split(" | ")[0];
if (first)
  show("ver_vaga", await client.callTool({ name: "ver_vaga", arguments: { id: first } }), 500);
show("ver_logs", await client.callTool({ name: "ver_logs", arguments: { limit: 5 } }));
show("ver_perfil", await client.callTool({ name: "ver_perfil", arguments: {} }));
show("relatorio_html", await client.callTool({ name: "relatorio_html", arguments: {} }));
show("navegador_list_tabs", await client.callTool({ name: "navegador_list_tabs", arguments: {} }));
await client.close();
