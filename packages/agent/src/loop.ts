import type { Logger } from "@radar/core";
import { BlockedError } from "@radar/core";
import type OpenAI from "openai";
import { compactSnapshots } from "./compact.js";
import { buildSystemPrompt, jsonModeInstructions } from "./prompt.js";
import { buildRegistry, toOpenAITools } from "./registry.js";
import { parseLooseJson, truncate } from "./text.js";
import type {
  AgentEvent,
  AgentRunOptions,
  LlmConfig,
  RunResult,
  RunStatus,
  Tool,
  ToolDeps,
  Usage,
} from "./types.js";

export interface AgentDeps extends ToolDeps, AgentRunOptions {
  client: OpenAI;
  config: LlmConfig;
  logger: Logger;
  /** Texto do perfil para o prefixo estável do prompt. */
  profile?: string;
  /** Cancela o loop entre passos (botão "Parar"). */
  signal?: AbortSignal;
}

type ChatMsg = OpenAI.Chat.ChatCompletionMessageParam;

const PLANNER_PROMPT =
  "Você planeja tarefas de navegador para o Radar de Vagas. Responda SOMENTE com uma lista numerada de 3 a 7 passos curtos e objetivos, sem ferramentas e sem comentários extras.";
const SKIPPED = "não executado: a página mudou, tire novo snapshot";
const LOOP_WARNING = "Você está repetindo a mesma ação; mude a abordagem ou use ask_user";
const NO_LOOP_CHECK = new Set(["finish", "ask_user", "request_human_review"]);

const hash = (s: string) => {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return `${s.length}:${h}`;
};

const shortText = (s: string, n = 160) => {
  const line = s.split("\n")[0] ?? "";
  return line.length > n ? `${line.slice(0, n)}…` : line;
};

/** Valida os argumentos com zod, devolvendo texto de erro para o modelo se falhar. */
async function runTool(
  tool: Tool | undefined,
  name: string,
  rawArgs: unknown,
): Promise<{ text: string; terminal?: RunStatus }> {
  if (!tool) return { text: `Erro: ferramenta "${name}" não existe.`, terminal: undefined };
  let args: unknown = rawArgs;
  if (typeof rawArgs === "string") {
    try {
      args = parseLooseJson(rawArgs);
    } catch {
      return {
        text: `Erro: argumentos não são JSON válido. Reenvie um objeto JSON para ${name}.`,
        terminal: undefined,
      };
    }
  }
  const parsed = tool.schema.safeParse(args ?? {});
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `${i.path.join(".") || "args"}: ${i.message}`)
      .join("; ");
    return { text: `Erro de validação em ${name}: ${issues}`, terminal: undefined };
  }
  try {
    return {
      text: await tool.handler(parsed.data as Record<string, unknown>),
      terminal: tool.terminal,
    };
  } catch (e) {
    if (e instanceof BlockedError) throw e;
    return { text: `Erro: ${e instanceof Error ? e.message : String(e)}`, terminal: undefined };
  }
}

async function filterAvailable(tools: Tool[]): Promise<Tool[]> {
  const ok = await Promise.all(tools.map(async (t) => (t.available ? t.available() : true)));
  return tools.filter((_, i) => ok[i]);
}

function tryParse(raw: string): unknown {
  try {
    return parseLooseJson(raw);
  } catch {
    return undefined;
  }
}

export async function runAgent(deps: AgentDeps, task: string): Promise<RunResult> {
  const { client, config, logger } = deps;
  const maxSteps = config.maxSteps ?? 25;
  const maxChars = config.maxToolChars ?? 6000;
  const mode = config.toolMode ?? "native";
  const tools = buildRegistry(deps);
  const byName = new Map(tools.map((t) => [t.name, t]));
  const usage: Usage = { promptTokens: 0, completionTokens: 0, calls: 0 };
  const cand = typeof deps.candidate === "function" ? await deps.candidate() : deps.candidate;
  const system =
    buildSystemPrompt(deps.profile, cand, { autoSubmit: !!deps.autoSubmit }) +
    (mode === "json" ? jsonModeInstructions(tools) : "");
  const messages: ChatMsg[] = [
    { role: "system", content: system },
    { role: "user", content: task },
  ];
  // ferramentas com disponibilidade dinâmica (submit_application) são reavaliadas a cada passo
  const dynamic = tools.some((t) => t.available);
  const listFor = async () => (dynamic ? toOpenAITools(await filterAvailable(tools)) : staticTools);
  const staticTools = mode === "native" ? toOpenAITools(tools) : undefined;
  let step = 0;
  let stepTokens: AgentEvent["tokens"];
  const emit = (kind: AgentEvent["kind"], text: string) => {
    try {
      deps.onEvent?.({ step, kind, text, ...(stepTokens ? { tokens: stepTokens } : {}) });
    } catch {
      /* ouvinte com defeito não derruba o agente */
    }
  };
  const done = (status: RunResult["status"], summary: string, steps: number): RunResult => {
    logger.info("agent", "fim", { status, steps, ...usage });
    if (status === "finished") emit("done", summary);
    else if (status === "awaiting_human") emit("info", "Aguardando você revisar e enviar");
    else emit(status === "cancelled" ? "info" : "warn", summary || status);
    return { status, summary, steps, usage };
  };
  const count = (res: OpenAI.Chat.ChatCompletion) => {
    usage.calls++;
    usage.promptTokens += res.usage?.prompt_tokens ?? 0;
    usage.completionTokens += res.usage?.completion_tokens ?? 0;
    stepTokens = {
      prompt: res.usage?.prompt_tokens ?? 0,
      completion: res.usage?.completion_tokens ?? 0,
    };
  };

  if (deps.signal?.aborted) return done("cancelled", "cancelado pelo usuário", 0);
  if (config.planner !== false) {
    try {
      const res = (await client.chat.completions.create(
        {
          model: deps.plannerModel ?? config.modelLarge,
          messages: [
            {
              role: "system",
              content: `${PLANNER_PROMPT}\n\nFerramentas disponíveis para o executor:\n${tools
                .map((t) => `- ${t.name}: ${t.description}`)
                .join("\n")}`,
            },
            { role: "user", content: task },
          ],
        },
        deps.signal ? { signal: deps.signal } : undefined,
      )) as OpenAI.Chat.ChatCompletion;
      count(res);
      const plan = res.choices[0]?.message?.content?.trim();
      if (plan) {
        messages.push({ role: "user", content: `[nota do sistema] Plano da tarefa:\n${plan}` });
        emit("plan", plan);
      }
    } catch (err) {
      if (deps.signal?.aborted) return done("cancelled", "cancelado pelo usuário", 0);
      logger.warn("agent", "planejador falhou", {
        error: err instanceof Error ? err.message : String(err),
      });
      emit("warn", "Não consegui montar um plano; seguindo sem ele");
    }
    stepTokens = undefined;
  }

  const repeats = new Map<string, { sig: string; n: number }>();
  let stateDigest = "";
  const urlOf = async (tabId: unknown) => {
    try {
      return (await deps.browser.listTabs()).find((t) => t.tabId === Number(tabId))?.url ?? null;
    } catch {
      return null; // não deu para saber: trata como "não mudou"
    }
  };
  const argsKey = (a: unknown) => (typeof a === "string" ? a : JSON.stringify(a ?? {}));

  while (step < maxSteps) {
    if (deps.signal?.aborted) return done("cancelled", "cancelado pelo usuário", step);
    step++;
    stepTokens = undefined;
    let res: OpenAI.Chat.ChatCompletion;
    try {
      res = (await client.chat.completions.create(
        {
          model: config.modelLarge,
          messages: compactSnapshots(messages as never) as ChatMsg[],
          ...(mode === "native" ? { tools: await listFor() } : {}),
        },
        deps.signal ? { signal: deps.signal } : undefined,
      )) as typeof res;
    } catch (err) {
      if (deps.signal?.aborted) return done("cancelled", "cancelado pelo usuário", step);
      throw err;
    }
    count(res);
    logger.info("agent", "passo", {
      step,
      prompt: res.usage?.prompt_tokens ?? 0,
      completion: res.usage?.completion_tokens ?? 0,
    });
    const msg = res.choices[0]?.message;
    if (!msg) return done("no_tool_calls", "", step);

    // Normaliza para uma lista de chamadas {id,name,args}.
    let calls: Array<{ id: string; name: string; args: unknown }> = [];
    if (mode === "native") {
      messages.push(msg as ChatMsg);
      for (const c of msg.tool_calls ?? []) {
        if (c.type === "function") {
          calls.push({ id: c.id, name: c.function.name, args: c.function.arguments });
        } else {
          messages.push({ role: "tool", tool_call_id: c.id, content: "Erro: tipo não suportado." });
        }
      }
    } else {
      messages.push({ role: "assistant", content: msg.content ?? "" });
      if (msg.content) {
        try {
          const o = parseLooseJson(msg.content) as { tool?: unknown; args?: unknown };
          if (typeof o.tool === "string")
            calls = [{ id: "json", name: o.tool, args: o.args ?? {} }];
        } catch {
          messages.push({
            role: "user",
            content: 'Erro: responda com um bloco ```json {"tool":...,"args":...}```.',
          });
          continue;
        }
      }
    }
    if (calls.length === 0 && (msg.tool_calls?.length ?? 0) > 0) continue;
    // Resposta em texto sem ferramentas = resposta final ao usuário.
    if (calls.length === 0)
      return done(msg.content?.trim() ? "finished" : "no_tool_calls", msg.content ?? "", step);

    let skip = false;
    for (const [idx, call] of calls.entries()) {
      const reply = (text: string) => {
        if (mode === "native")
          messages.push({ role: "tool", tool_call_id: call.id, content: text });
        else messages.push({ role: "user", content: `Resultado de ${call.name}:\n${text}` });
      };
      if (skip) {
        reply(SKIPPED);
        emit("warn", `Pulei ${call.name}: a página mudou`);
        continue;
      }
      logger.debug("agent", "ferramenta", { name: call.name });
      const tool = byName.get(call.name);
      const parsedArgs = typeof call.args === "string" ? tryParse(call.args) : call.args;
      const argObj = (parsedArgs ?? {}) as Record<string, unknown>;
      if (call.name === "ask_user") emit("question", String(argObj.question ?? ""));
      else {
        let label = call.name;
        try {
          label = tool?.describe?.(argObj) ?? call.name;
        } catch {
          /* descrição é só texto de apoio */
        }
        emit("tool", label);
      }
      const watchUrl =
        calls.length > 1 && idx < calls.length - 1 && /^(click|navigate)$/.test(call.name);
      let before: string | null = null;
      let out: { text: string; terminal?: RunStatus };
      try {
        if (watchUrl) before = await urlOf(argObj.tabId);
        out = await runTool(tool, call.name, call.args);
        if (watchUrl && before !== null) {
          const after = await urlOf(argObj.tabId);
          if (after !== null && after !== before) skip = true;
        }
      } catch (e) {
        if (e instanceof BlockedError) {
          logger.warn("agent", "bloqueado", { source: e.source, reason: e.reason });
          return done("blocked", `bloqueado, ação humana necessária: ${e.message}`, step);
        }
        throw e;
      }
      if (/^(snapshot|navigate)$/.test(call.name))
        stateDigest = hash(`${call.name}${argsKey(call.args)}${out.text}`);
      let text = truncate(out.text, maxChars);
      if (!out.terminal && !NO_LOOP_CHECK.has(call.name)) {
        const key = `${call.name}:${argsKey(call.args)}`;
        const sig = `${hash(out.text)}|${stateDigest}`;
        const prev = repeats.get(key);
        const n = prev && prev.sig === sig ? prev.n + 1 : 1;
        repeats.set(key, { sig, n });
        if (n >= 5) {
          reply(text);
          return done("loop", `ação repetida sem efeito: ${call.name}`, step);
        }
        if (n >= 3) {
          text = `${text}\n${LOOP_WARNING}`;
          emit("warn", LOOP_WARNING);
        }
      }
      reply(text);
      if (out.terminal) return done(out.terminal, out.text, step);
      emit(/^Erro/.test(out.text) ? "error" : "result", shortText(out.text));
    }
  }
  return done("max_steps", "limite de passos atingido", step);
}
