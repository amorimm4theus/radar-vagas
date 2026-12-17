// Registry único de ferramentas do agente, montado a partir dos grupos em tools/.
import { z } from "zod";
import { answersTools } from "./tools/answers.js";
import { makeContext, type RegistryDeps } from "./tools/context.js";
import { formTools } from "./tools/form.js";
import { jobsTools } from "./tools/jobs.js";
import { pageTools } from "./tools/page.js";
import { submitTool } from "./tools/submit.js";
import type { Tool } from "./types.js";

export type { RegistryDeps } from "./tools/context.js";
export {
  DIFF_HEADER,
  emptyRequired,
  isSafeUrl,
  SNAPSHOT_HEADER,
  untrusted,
} from "./tools/helpers.js";
export { SNAPSHOT_MAX_AGE_MS } from "./tools/submit.js";

/**
 * Enviar candidatura é ação humana (`request_human_review`), salvo a exceção opt-in
 * `submit_application`, só registrada com `deps.autoSubmit`.
 */
export function buildRegistry(deps: RegistryDeps): Tool[] {
  const c = makeContext(deps);
  const page = pageTools(c);
  const form = formTools(c);
  const tools: Tool[] = [
    ...page,
    ...form,
    ...(deps.autoSubmit ? [submitTool(c, deps.autoSubmit)] : []),
    ...jobsTools(c),
    ...answersTools(c),
  ];
  // contador de chamadas: o envio automático exige um snapshot recente (até 2 chamadas atrás)
  return tools.map((t) => ({
    ...t,
    handler: (a: Record<string, unknown>) => {
      c.state.callNo++;
      return t.handler(a);
    },
  }));
}

export function toOpenAITools(tools: Tool[]) {
  return tools.map((t) => {
    const { $schema: _s, ...parameters } = z.toJSONSchema(t.schema) as Record<string, unknown>;
    return {
      type: "function" as const,
      function: { name: t.name, description: t.description, parameters },
    };
  });
}
