import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { type ApiOptions, createApi } from "./api.js";
import { PROMPTS } from "./prompts.js";
import { loadRemoteTools } from "./remote.js";
import { buildLocalTools, type Tool } from "./tools.js";

export interface RadarServerOptions extends ApiOptions {
  sleep?: (ms: number) => Promise<void>;
  pollMs?: number;
}

export function createRadarServer(opts: RadarServerOptions = {}): Server {
  const api = createApi(opts);
  const local = buildLocalTools({
    api,
    sleep: opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))),
    ...(opts.pollMs !== undefined ? { pollMs: opts.pollMs } : {}),
  });
  let remote: Tool[] | null = null;

  /** Carrega /api/tools uma vez; se o portal estava offline, tenta de novo na próxima chamada. */
  async function remoteTools(): Promise<Tool[]> {
    if (remote) return remote;
    try {
      remote = await loadRemoteTools(api);
    } catch {
      return [];
    }
    return remote;
  }

  const server = new Server(
    { name: "radar-vagas", version: "0.1.0" },
    { capabilities: { tools: {}, prompts: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [...local, ...(await remoteTools())].map(({ name, description, inputSchema }) => ({
      name,
      description,
      inputSchema: { type: "object" as const, ...inputSchema },
    })),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (req, extra) => {
    const { name, arguments: args } = req.params;
    const progressToken = req.params._meta?.progressToken;
    const tool = [...local, ...(await remoteTools())].find((t) => t.name === name);
    const text = (t: string, isError = false) => ({
      content: [{ type: "text" as const, text: t }],
      ...(isError ? { isError: true } : {}),
    });
    if (!tool) return text(`Ferramenta "${name}" não existe.`, true);
    try {
      return text(
        await tool.run(args, {
          signal: extra.signal,
          ...(progressToken !== undefined
            ? {
                progress: (progress, message) =>
                  extra.sendNotification({
                    method: "notifications/progress",
                    params: { progressToken, progress, message },
                  }),
              }
            : {}),
        }),
      );
    } catch (e) {
      return text(e instanceof Error ? e.message : String(e), true);
    }
  });

  server.setRequestHandler(ListPromptsRequestSchema, async () => ({
    prompts: PROMPTS.map(({ name, description, arguments: a }) => ({
      name,
      description,
      ...(a ? { arguments: a } : {}),
    })),
  }));

  server.setRequestHandler(GetPromptRequestSchema, async (req) => {
    const p = PROMPTS.find((x) => x.name === req.params.name);
    if (!p) throw new Error(`Prompt "${req.params.name}" não existe.`);
    const args = req.params.arguments ?? {};
    for (const a of p.arguments ?? [])
      if (a.required && !args[a.name]) throw new Error(`Argumento "${a.name}" é obrigatório.`);
    return {
      description: p.description,
      messages: [
        { role: "user" as const, content: { type: "text" as const, text: p.build(args) } },
      ],
    };
  });

  return server;
}
