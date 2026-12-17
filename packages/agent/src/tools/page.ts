// Ferramentas de leitura de página: abas, navegação, snapshot, busca e notas do site.

import type { PageElement } from "@radar/core";
import { z } from "zod";
import type { Tool } from "../types.js";
import type { Ctx } from "./context.js";
import {
  clip,
  DIFF_HEADER,
  domainOf,
  elementLine,
  isSafeUrl,
  json,
  SNAPSHOT_HEADER,
  shortUrl,
  untrusted,
} from "./helpers.js";

const tab = z.number().int().describe("id da aba");
const safeUrl = z
  .url()
  .refine(isSafeUrl, "URL não permitida (só http/https públicas)")
  .describe("URL http(s)");

export function pageTools(c: Ctx): Tool[] {
  const { browser, group, notes, last, seen, snapAt, snapTime, now, settleUrl, notesBlock } = c;
  return [
    {
      name: "list_tabs",
      description: "Lista as abas abertas.",
      schema: z.object({}),
      describe: () => "Listando as abas abertas",
      handler: async () => json(await browser.listTabs()),
    },
    {
      name: "open_tab",
      description: "Abre uma URL em nova aba; devolve tabId.",
      schema: z.object({ url: safeUrl }),
      describe: (a) => `Abrindo ${shortUrl(String(a.url))}`,
      handler: async (a) => {
        const tabId = await browser.openTab(String(a.url), { group });
        await settleUrl(tabId);
        return json({ tabId });
      },
    },
    {
      name: "navigate",
      description: "Navega a aba para a URL.",
      schema: z.object({ tabId: tab, url: safeUrl }),
      describe: (a) => `Navegando para ${shortUrl(String(a.url))}`,
      handler: async (a) => {
        await browser.navigate(Number(a.tabId), String(a.url));
        await settleUrl(Number(a.tabId));
        return "ok";
      },
    },
    {
      name: "snapshot",
      description:
        "Texto podado e elementos interativos (refs) da aba. Prefira a adivinhar. Na mesma URL devolve só o que mudou; full:true força o snapshot completo.",
      schema: z.object({
        tabId: tab,
        maxChars: z.number().int().positive().optional(),
        full: z.boolean().optional().describe("força o snapshot completo, sem diff"),
      }),
      describe: (a) => {
        const u = last.get(Number(a.tabId))?.url;
        return u ? `Lendo a página ${shortUrl(u)}` : `Lendo a aba ${String(a.tabId)}`;
      },
      handler: async (a) => {
        const s = await browser.snapshot(
          Number(a.tabId),
          a.maxChars ? { maxChars: Number(a.maxChars) } : undefined,
        );
        const prev = last.get(s.tabId);
        seen.set(s.tabId, new Map(s.elements.map((e) => [e.ref, e])));
        last.set(s.tabId, s);
        snapAt.set(s.tabId, c.state.callNo);
        snapTime.set(s.tabId, now());
        const notesText = await notesBlock(s.url);
        // a URL é controlada pela página: sem quebras/controle e curta, para não forjar cabeçalhos
        // biome-ignore lint/suspicious/noControlCharactersInRegex: saneamento intencional
        const safeUrl = s.url.replace(/[\x00-\x20\x7f]/g, "").slice(0, 200);
        const tag = `url=${safeUrl} elementos=${s.elements.length} aba=${s.tabId}`;
        if (!a.full && prev && prev.url === s.url) {
          const tally = (els: PageElement[]) => {
            const m = new Map<string, number>();
            for (const l of els.map(elementLine)) m.set(l, (m.get(l) ?? 0) + 1);
            return m;
          };
          const before = tally(prev.elements);
          const current = tally(s.elements);
          const delta = (a: Map<string, number>, b: Map<string, number>) =>
            [...a].flatMap(([l, n]) => Array<string>(Math.max(0, n - (b.get(l) ?? 0))).fill(l));
          const added = delta(current, before);
          const removed = delta(before, current);
          const oldText = new Set(prev.text.split("\n"));
          const newText = s.text.split("\n").filter((l) => !oldText.has(l));
          const same = s.elements.length - added.length;
          const body = [
            ...added.map((l) => `+ ${l}`),
            ...removed.map((l) => `- ${l}`),
            ...(newText.length ? ["Texto novo:", ...newText] : []),
          ].join("\n");
          return `${DIFF_HEADER} ${tag}\n${notesText}${same} elementos iguais omitidos${body ? `\n${untrusted(body)}` : "; nada mudou na página (use full:true se precisar do conteúdo completo)"}${s.truncated ? "\n[página truncada]" : ""}`;
        }
        const els = s.elements.map(elementLine).join("\n");
        return `${SNAPSHOT_HEADER} ${tag}\n${notesText}${untrusted(`${s.title}\n${s.text}\n${els}`)}${s.truncated ? "\n[página truncada]" : ""}`;
      },
    },
    {
      name: "find",
      description:
        "Busca no último snapshot da aba (nome/papel/valor dos elementos e texto) e devolve até 10 refs. Use em vez de um novo snapshot quando possível; não acessa o navegador.",
      schema: z.object({ tabId: tab, query: z.string().min(1) }),
      describe: (a) => `Procurando '${clip(String(a.query))}' na página`,
      handler: async (a) => {
        const s = last.get(Number(a.tabId));
        if (!s) return "Erro: sem snapshot desta aba. Use snapshot primeiro.";
        const words = String(a.query).toLowerCase().split(/\s+/).filter(Boolean);
        const score = (hay: string) => {
          const h = hay.toLowerCase();
          return words.filter((w) => h.includes(w)).length;
        };
        const hits = [
          ...s.elements.map((e) => ({
            n: score(`${e.name} ${e.role} ${e.value ?? ""}`),
            line: elementLine(e),
          })),
          ...s.text
            .split("\n")
            .map((l) => ({ n: score(l), line: `texto: ${clip(l.trim(), 200)}` })),
        ]
          .filter((h) => h.n > 0)
          .sort((x, y) => y.n - x.n)
          .slice(0, 10);
        if (hits.length === 0) return "Nada encontrado no último snapshot.";
        return untrusted(hits.map((h) => h.line).join("\n"));
      },
    },
    {
      name: "save_site_note",
      description:
        "Guarda uma nota curta (até 200 caracteres) sobre o site da aba, útil nas próximas visitas (ex.: onde fica o login).",
      schema: z.object({ tabId: tab, note: z.string().min(1).max(200) }),
      describe: () => "Anotando uma dica sobre o site",
      handler: async (a) => {
        if (!notes) return "ok (notas desativadas)";
        let url = last.get(Number(a.tabId))?.url;
        if (!url) url = (await browser.listTabs()).find((t) => t.tabId === Number(a.tabId))?.url;
        const domain = domainOf(url ?? "");
        if (!domain) return "Erro: não foi possível identificar o site da aba.";
        await notes.add(domain, String(a.note));
        return `ok, nota salva para ${domain}`;
      },
    },
  ];
}
