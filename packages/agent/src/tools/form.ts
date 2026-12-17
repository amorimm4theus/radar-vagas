// Ferramentas de ação no formulário: clicar (nunca enviar), preencher, escolher, anexar e pedir revisão.
import { isEntryButton, isFinalSubmit } from "@radar/contracts";
import { z } from "zod";
import type { Tool } from "../types.js";
import type { Ctx } from "./context.js";
import { clip } from "./helpers.js";

const tab = z.number().int().describe("id da aba");
const ref = z.string().describe("ref do elemento, ex. e12");

export function formTools(c: Ctx): Tool[] {
  const { browser, resumes } = c.deps;
  const { last, seen, nav, sleep, urlNow, settleUrl, pace, nameOf, highlight } = c;
  return [
    {
      name: "click",
      description: "Clica no elemento. Nunca para enviar candidatura.",
      schema: z.object({ tabId: tab, ref }),
      describe: (a) => `Clicando em '${clip(nameOf(a))}'`,
      handler: async (a) => {
        const el = seen.get(Number(a.tabId))?.get(String(a.ref));
        if (!el) return "Erro: ref desconhecido. Tire um snapshot antes de clicar.";
        const url = last.get(Number(a.tabId))?.url;
        const submitRole = /submit/i.test(el.role);
        const blocked =
          isFinalSubmit(el.name, url, /button|submit/i.test(el.role)) ||
          (submitRole && !isEntryButton(el.name, url));
        if (blocked) {
          return `Erro: clique em "${el.name}" recusado, envio é ação humana. Use request_human_review.`;
        }
        await highlight(a, `Clicando em ${clip(el.name, 30)}`);
        const tabId = Number(a.tabId);
        const before = await urlNow(tabId);
        await browser.click(tabId, String(a.ref));
        // clique que navega (inclusive redirecionamentos em cadeia): espera a URL assentar
        if (before !== null && nav.probeMs > 0) {
          await sleep(nav.probeMs);
          const after = await urlNow(tabId);
          if (after !== null && after !== before) await settleUrl(tabId);
        }
        return "ok";
      },
    },
    {
      name: "fill",
      description: "Preenche um campo de texto.",
      schema: z.object({ tabId: tab, ref, value: z.string() }),
      describe: (a) => `Preenchendo '${clip(nameOf(a))}'`,
      handler: async (a) => {
        await highlight(a, `Preenchendo ${clip(nameOf(a), 30)}`);
        await browser.fill(Number(a.tabId), String(a.ref), String(a.value));
        await pace(Number(a.tabId));
        return "ok";
      },
    },
    {
      name: "select",
      description: "Escolhe uma opção de um select.",
      schema: z.object({ tabId: tab, ref, option: z.string() }),
      describe: (a) => `Escolhendo '${clip(String(a.option))}' em '${clip(nameOf(a))}'`,
      handler: async (a) => {
        await highlight(a, `Escolhendo ${clip(String(a.option), 30)}`);
        await browser.select(Number(a.tabId), String(a.ref), String(a.option));
        await pace(Number(a.tabId));
        return "ok";
      },
    },
    {
      name: "upload_resume",
      description: `Anexa um currículo permitido ao campo de arquivo. resumeId: ${Object.keys(resumes).join(", ") || "(nenhum)"}.`,
      schema: z.object({ tabId: tab, ref, resumeId: z.string() }),
      describe: () => "Anexando o currículo",
      handler: async (a) => {
        const id = String(a.resumeId);
        const path = Object.hasOwn(resumes, id) ? resumes[id] : undefined;
        if (!path) {
          return `Erro: resumeId "${id}" não permitido. Válidos: ${Object.keys(resumes).join(", ") || "nenhum"}.`;
        }
        await browser.upload(Number(a.tabId), String(a.ref), path);
        return "ok";
      },
    },
    {
      name: "request_human_review",
      description: "Pede ao humano para revisar e enviar. Use ao terminar o formulário.",
      schema: z.object({ tabId: tab, message: z.string() }),
      describe: () => "Pedindo para você revisar e enviar",
      terminal: "awaiting_human",
      handler: async (a) => {
        await browser.requestHumanReview(Number(a.tabId), String(a.message));
        return "ok, aguardando humano";
      },
    },
  ];
}
