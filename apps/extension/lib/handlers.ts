import type { PageSnapshot } from "@radar/core";
import type { AgentApi } from "./agent-api";
import { assertAutoSubmitAllowed, serverFetchAllowed } from "./auto-submit";
import { type CdpSend, cdpClick, cdpFill, cdpSelect, cdpUpload, withDebugger } from "./cdp";
import type { CursorKind } from "./cursor";
import type { Handlers } from "./dispatcher";
import { actWithFallback, uploadWithDebugger } from "./input";
import { RpcError } from "./protocol";
import { assertClickAllowed } from "./review";
import { API_BASE_KEY, CURSOR_KEY, cursorActive, normalizeApiBase } from "./settings";
import { addToGroup } from "./tab-groups";
import { assertHttpUrl } from "./url";

const str = (p: Record<string, unknown>, k: string): string => {
  const v = p[k];
  if (typeof v !== "string" || !v) throw new RpcError("BAD_PARAMS", `parâmetro ${k} obrigatório`);
  return v;
};
const num = (p: Record<string, unknown>, k: string): number => {
  const v = p[k];
  if (typeof v !== "number") throw new RpcError("BAD_PARAMS", `parâmetro ${k} obrigatório`);
  return v;
};

function waitForLoad(tabId: number, timeoutMs = 30_000): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      clearInterval(poll);
      chrome.tabs.onUpdated.removeListener(onUpdated);
      resolve();
    };
    const onUpdated = (id: number, info: { status?: string }) => {
      if (id === tabId && info.status === "complete") done();
    };
    // O evento "complete" pode passar antes de a URL existir; a checagem periódica cobre essa corrida.
    const check = () =>
      chrome.tabs
        .get(tabId)
        .then((t) => {
          if (t.status === "complete" && t.url && t.url !== "about:blank") done();
        })
        .catch(done);
    const timer = setTimeout(done, timeoutMs);
    const poll = setInterval(check, 250);
    chrome.tabs.onUpdated.addListener(onUpdated);
    void check();
  });
}

/** Injeta o agente (idempotente) e chama um método dele no mundo isolado da aba. */
async function agent<K extends keyof AgentApi>(
  tabId: number,
  method: K,
  args: Parameters<AgentApi[K]>,
): Promise<ReturnType<AgentApi[K]>> {
  await chrome.scripting.executeScript({ target: { tabId }, files: ["/agent.js"] });
  const [res] = await chrome.scripting.executeScript({
    target: { tabId },
    func: (m: string, a: unknown[]) => {
      const api = (
        globalThis as unknown as Record<string, Record<string, (...x: unknown[]) => unknown>>
      ).__radar;
      return api?.[m]?.(...a);
    },
    args: [method as string, args as unknown[]],
  });
  return res?.result as ReturnType<AgentApi[K]>;
}

async function guardBlocked(tabId: number) {
  const reason = await agent(tabId, "detectBlock", []);
  if (reason) throw new RpcError("BLOCKED", String(reason));
}

/** Ajuste temporário do servidor (fila de candidaturas); só vive enquanto o worker estiver ativo. */
let cursorOverride: boolean | null = null;

/** Cursor artificial antes da ação; desligado em Configurações ou com falha, a ação segue sem ele. */
async function glide(tabId: number, ref: string, kind: CursorKind) {
  const stored = (await chrome.storage.local.get(CURSOR_KEY))[CURSOR_KEY];
  if (!cursorActive(stored, cursorOverride)) return;
  await agent(tabId, "moveCursor", [ref, kind]).catch((err) =>
    console.warn("[radar] cursor indisponível", err),
  );
}

/** Entrada real (debugger, anexado só durante a ação); se o attach falhar, content script. */
async function act(
  tabId: number,
  ref: string,
  kind: CursorKind,
  viaCdp: (send: CdpSend) => Promise<void>,
  fallback: () => Promise<unknown>,
) {
  await guardBlocked(tabId);
  await glide(tabId, ref, kind);
  await actWithFallback({ viaCdp: () => withDebugger(chrome.debugger, tabId, viaCdp), fallback });
}

export function createHandlers(): Handlers {
  return {
    async listTabs() {
      const tabs = await chrome.tabs.query({});
      return tabs
        .filter((t) => t.id !== undefined)
        .map((t) => ({ tabId: t.id as number, url: t.url ?? "", title: t.title ?? "" }));
    },
    async openTab(p) {
      const tab = await chrome.tabs.create({ url: assertHttpUrl(str(p, "url")), active: false });
      const id = tab.id as number;
      const group = typeof p.group === "string" ? p.group.trim() : "";
      if (group && tab.windowId !== undefined) {
        await addToGroup(
          {
            group: (o) => chrome.tabs.group(o as chrome.tabs.GroupOptions),
            query: (q) => chrome.tabGroups.query(q),
            update: (gid, props) =>
              chrome.tabGroups.update(gid, props as chrome.tabGroups.UpdateProperties),
          },
          id,
          tab.windowId,
          group,
        ).catch((err) => console.warn("[radar] não foi possível agrupar a aba", err));
      }
      await waitForLoad(id);
      return id;
    },
    async navigate(p) {
      const tabId = num(p, "tabId");
      await chrome.tabs.update(tabId, { url: assertHttpUrl(str(p, "url")) });
      await waitForLoad(tabId);
      return null;
    },
    async snapshot(p) {
      const tabId = num(p, "tabId");
      const maxChars = typeof p.maxChars === "number" ? p.maxChars : undefined;
      const res = await agent(tabId, "snapshot", [{ maxChars }]);
      if (!res) throw new RpcError("NO_AGENT", "não foi possível ler a página");
      if ("blocked" in res) throw new RpcError("BLOCKED", res.blocked);
      return { tabId, ...res.snapshot } satisfies PageSnapshot;
    },
    async click(p) {
      const tabId = num(p, "tabId");
      const ref = str(p, "ref");
      await guardBlocked(tabId);
      assertClickAllowed(await agent(tabId, "isSubmit", [ref]));
      await act(
        tabId,
        ref,
        "click",
        (send) => cdpClick(send, ref),
        () => agent(tabId, "clickFallback", [ref]),
      );
      return null;
    },
    /** Envio automático opt-in: confere lista fixa e servidor, e só então clica no botão final. */
    async submitFinal(p) {
      const tabId = num(p, "tabId");
      const ref = str(p, "ref");
      const tab = await chrome.tabs.get(tabId);
      const base = normalizeApiBase(
        (await chrome.storage.local.get(API_BASE_KEY))[API_BASE_KEY] as string | undefined,
      );
      const jobId = typeof p.jobId === "string" && p.jobId ? p.jobId : undefined;
      await assertAutoSubmitAllowed(tab.url, str(p, "domain"), serverFetchAllowed(base), jobId);
      await guardBlocked(tabId);
      if (!(await agent(tabId, "isSubmit", [ref]))) {
        throw new RpcError("AUTO_SUBMIT_DENIED", "o elemento não é um botão de envio final");
      }
      await act(
        tabId,
        ref,
        "click",
        (send) => cdpClick(send, ref),
        () => agent(tabId, "clickSubmit", [ref]),
      );
      return null;
    },
    async fill(p) {
      const tabId = num(p, "tabId");
      const ref = str(p, "ref");
      const value = typeof p.value === "string" ? p.value : "";
      await act(
        tabId,
        ref,
        "fill",
        (send) => cdpFill(send, ref, value),
        () => agent(tabId, "fillFallback", [ref, value]),
      );
      return null;
    },
    async select(p) {
      const tabId = num(p, "tabId");
      const ref = str(p, "ref");
      const option = str(p, "option");
      await act(
        tabId,
        ref,
        "select",
        (send) => cdpSelect(send, ref, option),
        () => agent(tabId, "selectFallback", [ref, option]),
      );
      return null;
    },
    async upload(p) {
      const tabId = num(p, "tabId");
      const ref = str(p, "ref");
      const filePath = str(p, "filePath");
      await guardBlocked(tabId);
      await glide(tabId, ref, "upload");
      await uploadWithDebugger(() =>
        withDebugger(chrome.debugger, tabId, (send) => cdpUpload(send, ref, filePath)),
      );
      return null;
    },
    /** A fila de candidaturas desliga a animação do cursor para ganhar velocidade. */
    setCursor(p) {
      cursorOverride = p.animate === false ? false : null;
      return null;
    },
    async highlight(p) {
      const tabId = num(p, "tabId");
      const label = typeof p.label === "string" ? p.label : "";
      await agent(tabId, "highlight", [str(p, "ref"), label]);
      return null;
    },
    async requestHumanReview(p) {
      const tabId = num(p, "tabId");
      await agent(tabId, "requestReview", [str(p, "message")]);
      return null;
    },
  };
}
