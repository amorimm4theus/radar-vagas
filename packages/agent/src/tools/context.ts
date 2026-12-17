// Estado compartilhado das ferramentas de uma execução: snapshots, pacing e espera de navegação.
import type { Logger, PageElement, PageSnapshot } from "@radar/core";
import {
  type AgentRunOptions,
  DEFAULT_NAV_SETTLE,
  DEFAULT_PACING,
  type ToolDeps,
} from "../types.js";
import { domainOf, untrusted } from "./helpers.js";

export type RegistryDeps = ToolDeps &
  Pick<AgentRunOptions, "group" | "notes" | "nav" | "pacing" | "now" | "sleep" | "random"> & {
    logger?: Logger;
  };

const FIELD_ROLES = /^(textbox|combobox|select|checkbox|radio|textarea|searchbox|spinbutton|file)/i;

export function makeContext(deps: RegistryDeps) {
  const { browser, notes } = deps;
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const random = deps.random ?? Math.random;
  const nav = { ...DEFAULT_NAV_SETTLE, ...deps.nav };
  const pacing = { ...DEFAULT_PACING, ...deps.pacing };
  /** Último snapshot e elementos por aba; `callNo` conta chamadas (envio exige snapshot recente). */
  const last = new Map<number, PageSnapshot>();
  const seen = new Map<number, Map<string, PageElement>>();
  const snapAt = new Map<number, number>();
  const snapTime = new Map<number, number>();
  const state = { callNo: 0 };
  const notesShown = new Set<string>();

  const urlNow = async (tabId: number): Promise<string | null> => {
    try {
      return (await browser.listTabs()).find((t) => t.tabId === tabId)?.url ?? null;
    } catch {
      return null;
    }
  };
  /** Espera a URL parar de mudar (estável por `stableMs`, no máximo `capMs`). */
  const settleUrl = async (tabId: number): Promise<void> => {
    if (nav.capMs <= 0 || nav.stableMs <= 0) return;
    const start = now();
    let cur = await urlNow(tabId);
    let since = now();
    while (now() - start < nav.capMs && now() - since < nav.stableMs) {
      await sleep(Math.max(1, nav.pollMs));
      const u = await urlNow(tabId);
      if (u !== cur) {
        cur = u;
        since = now();
      }
    }
  };
  /** Pausa entre campos só em formulário grande; formulário pequeno não tem atraso. */
  const pace = async (tabId: number): Promise<void> => {
    const fields = last.get(tabId)?.elements.filter((e) => FIELD_ROLES.test(e.role)).length ?? 0;
    if (fields <= pacing.largeFormFields || pacing.maxMs <= 0) return;
    const span = Math.max(0, pacing.maxMs - pacing.minMs);
    await sleep(Math.round(pacing.minMs + random() * span));
  };
  const nameOf = (a: Record<string, unknown>) =>
    seen.get(Number(a.tabId))?.get(String(a.ref))?.name || String(a.ref);
  const highlight = async (a: Record<string, unknown>, label: string) => {
    try {
      if (!browser.highlight) return;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const limit = new Promise<void>((r) => {
        timer = setTimeout(r, 1000);
      });
      try {
        await Promise.race([browser.highlight(Number(a.tabId), String(a.ref), label), limit]);
      } finally {
        clearTimeout(timer);
      }
    } catch {
      /* feedback visual nunca pode derrubar a ação */
    }
  };
  /** Notas salvas do site, mostradas uma vez por domínio. */
  const notesBlock = async (url: string): Promise<string> => {
    const domain = domainOf(url);
    if (!notes || !domain || notesShown.has(domain)) return "";
    notesShown.add(domain);
    const list = (await notes.get(domain)).slice(0, 5);
    if (list.length === 0) return "";
    return `Notas deste site:\n${untrusted(list.map((n) => `- ${n}`).join("\n"))}\n`;
  };

  return {
    deps,
    browser,
    notes,
    group: deps.group,
    now,
    sleep,
    nav,
    last,
    seen,
    snapAt,
    snapTime,
    state,
    urlNow,
    settleUrl,
    pace,
    nameOf,
    highlight,
    notesBlock,
  };
}

export type Ctx = ReturnType<typeof makeContext>;
