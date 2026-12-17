import { chooseOption, fireChange, focusAndSelect } from "./page-actions";
import { RpcError } from "./protocol";
import { REF_ATTR } from "./snapshot";

export type CdpSend = <T = Record<string, unknown>>(
  method: string,
  params?: Record<string, unknown>,
) => Promise<T>;

export class DebuggerUnavailableError extends Error {
  constructor(detail: string) {
    super(`debugger indisponível: ${detail}`);
    this.name = "DebuggerUnavailableError";
  }
}

export const DEBUGGER_TIMEOUT_MS = 15_000;
type Dbg = Pick<typeof chrome.debugger, "attach" | "detach" | "sendCommand">;
const tails = new Map<number, Promise<unknown>>();

/**
 * Anexa o debugger só durante a ação e desanexa logo depois.
 * Ações na mesma aba são serializadas; passou do timeout, desanexa à força.
 */
export function withDebugger<T>(
  dbg: Dbg,
  tabId: number,
  fn: (send: CdpSend) => Promise<T>,
  timeoutMs = DEBUGGER_TIMEOUT_MS,
): Promise<T> {
  const run = async (): Promise<T> => {
    const target = { tabId };
    try {
      await dbg.attach(target, "1.3");
    } catch (err) {
      throw new DebuggerUnavailableError(err instanceof Error ? err.message : String(err));
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const send = ((method: string, params?: Record<string, unknown>) =>
        dbg.sendCommand(target, method, params)) as CdpSend;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new RpcError("TIMEOUT", `ação no debugger excedeu ${timeoutMs} ms`)),
          timeoutMs,
        );
      });
      return await Promise.race([fn(send), timeout]);
    } finally {
      clearTimeout(timer);
      await dbg.detach(target).catch(() => undefined);
    }
  };
  const prev = tails.get(tabId) ?? Promise.resolve();
  const result = prev.then(run, run);
  const tail = result.catch(() => undefined);
  tails.set(tabId, tail);
  void tail.then(() => {
    if (tails.get(tabId) === tail) tails.delete(tabId);
  });
  return result;
}

/** Ao iniciar, solta qualquer debuggee que tenha sobrado de uma sessão anterior. */
export async function detachLeftovers(
  dbg: Pick<typeof chrome.debugger, "getTargets" | "detach">,
): Promise<number> {
  const targets = await dbg.getTargets();
  let n = 0;
  for (const t of targets) {
    if (!t.attached || t.tabId === undefined) continue;
    try {
      await dbg.detach({ tabId: t.tabId });
      n += 1;
    } catch {
      // anexado por outra ferramenta (ex.: DevTools): não é nosso
    }
  }
  return n;
}

export async function resolveRef(send: CdpSend, ref: string): Promise<number> {
  const { root } = await send<{ root: { nodeId: number } }>("DOM.getDocument", { depth: 0 });
  const { nodeId } = await send<{ nodeId: number }>("DOM.querySelector", {
    nodeId: root.nodeId,
    selector: `[${REF_ATTR}="${ref.replace(/[^\w-]/g, "")}"]`,
  });
  if (!nodeId) {
    throw new RpcError("STALE_REF", `ref ${ref} obsoleto ou inexistente; faça um novo snapshot`);
  }
  return nodeId;
}

async function callOn(
  send: CdpSend,
  nodeId: number,
  fn: (...a: never[]) => unknown,
  args: unknown[] = [],
) {
  const { object } = await send<{ object: { objectId: string } }>("DOM.resolveNode", { nodeId });
  const res = await send<{ result: { value?: unknown }; exceptionDetails?: unknown }>(
    "Runtime.callFunctionOn",
    {
      objectId: object.objectId,
      functionDeclaration: fn.toString(),
      arguments: args.map((value) => ({ value })),
      returnByValue: true,
    },
  );
  if (res.exceptionDetails) throw new Error("falha ao executar na página");
  return res.result.value;
}

export function centerOf(quad: number[]): { x: number; y: number } {
  const xs = [quad[0], quad[2], quad[4], quad[6]] as number[];
  const ys = [quad[1], quad[3], quad[5], quad[7]] as number[];
  const avg = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
  return { x: avg(xs), y: avg(ys) };
}

function pageHidden(this: Element): boolean {
  return this.ownerDocument.visibilityState === "hidden";
}

/**
 * Aba em segundo plano: o Chrome descarta mouse/teclado do CDP sem erro (o clique "dá ok" e nada
 * acontece). Nesse caso usamos o caminho do content script, que tem as mesmas travas.
 */
async function assertPageVisible(send: CdpSend, nodeId: number): Promise<void> {
  if (await callOn(send, nodeId, pageHidden)) {
    throw new DebuggerUnavailableError("aba em segundo plano");
  }
}

export async function cdpClick(send: CdpSend, ref: string) {
  const nodeId = await resolveRef(send, ref);
  await assertPageVisible(send, nodeId);
  await send("DOM.scrollIntoViewIfNeeded", { nodeId });
  const { model } = await send<{ model: { content: number[] } }>("DOM.getBoxModel", { nodeId });
  const { x, y } = centerOf(model.content);
  const base = { x, y, button: "left", clickCount: 1 };
  await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  await send("Input.dispatchMouseEvent", { ...base, type: "mousePressed" });
  await send("Input.dispatchMouseEvent", { ...base, type: "mouseReleased" });
}

export async function cdpFill(send: CdpSend, ref: string, value: string) {
  const nodeId = await resolveRef(send, ref);
  await assertPageVisible(send, nodeId);
  await send("DOM.scrollIntoViewIfNeeded", { nodeId });
  await send("DOM.focus", { nodeId });
  await callOn(send, nodeId, focusAndSelect);
  if (value === "") {
    for (const type of ["keyDown", "keyUp"]) {
      await send("Input.dispatchKeyEvent", {
        type,
        key: "Backspace",
        code: "Backspace",
        windowsVirtualKeyCode: 8,
      });
    }
  } else {
    await send("Input.insertText", { text: value });
  }
  await callOn(send, nodeId, fireChange);
}

export async function cdpSelect(send: CdpSend, ref: string, option: string) {
  const nodeId = await resolveRef(send, ref);
  const ok = await callOn(send, nodeId, chooseOption, [option]);
  if (!ok) throw new Error(`opção "${option}" não existe em ${ref}`);
}

export async function cdpUpload(send: CdpSend, ref: string, filePath: string) {
  const nodeId = await resolveRef(send, ref);
  await send("DOM.setFileInputFiles", { files: [filePath], nodeId });
}
