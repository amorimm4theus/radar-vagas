import { type Api, EXTENSION_HINT, PortalError } from "./api.js";
import { UNTRUSTED_NOTE, untrusted } from "./format.js";
import type { Tool } from "./tools.js";

interface RemoteTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

const JOB_TOOLS = new Set(["search_saved_jobs", "get_job", "set_job_status"]);

export const exposedName = (remote: string) =>
  JOB_TOOLS.has(remote) ? remote : `navegador_${remote}`;

const UNTRUSTED_TOOLS = new Set(["snapshot", "get_job"]);

const NEEDS_EXTENSION = /extens|não conectada|NOT_CONNECTED/i;

/** Ferramentas do navegador e de vagas salvas, expostas pelo portal em /api/tools. */
export async function loadRemoteTools(api: Api): Promise<Tool[]> {
  const list = await api.request<RemoteTool[]>("GET", "/api/tools");
  return list.map((t) => {
    const browser = !JOB_TOOLS.has(t.name);
    return {
      name: exposedName(t.name),
      description: UNTRUSTED_TOOLS.has(t.name)
        ? `${t.description}${UNTRUSTED_NOTE}`
        : t.description,
      inputSchema: t.inputSchema,
      async run(args: unknown) {
        try {
          const r = await api.request<{ result: unknown }>(
            "POST",
            `/api/tools/${t.name}`,
            args ?? {},
          );
          const out = typeof r.result === "string" ? r.result : JSON.stringify(r.result);
          return UNTRUSTED_TOOLS.has(t.name) ? untrusted(out) : out;
        } catch (e) {
          if (
            e instanceof PortalError &&
            browser &&
            NEEDS_EXTENSION.test(e.message) &&
            !e.message.includes(EXTENSION_HINT)
          )
            throw new PortalError(`${e.message} — ${EXTENSION_HINT}`, e.status);
          throw e;
        }
      },
    };
  });
}
