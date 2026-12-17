// Ferramenta opt-in submit_application: único caminho de envio automático, cheia de travas.
import { eligibleAtsDomain, findJobByUrl, isFinalSubmit, tabMatchesJob } from "@radar/contracts";
import { z } from "zod";
import type { AutoSubmitPort, Tool } from "../types.js";
import type { Ctx } from "./context.js";
import { domainOf, emptyRequired } from "./helpers.js";

/** Idade máxima do snapshot usado para liberar um envio automático. */
export const SNAPSHOT_MAX_AGE_MS = 60_000;

export function submitTool(c: Ctx, port: AutoSubmitPort): Tool {
  const { browser, jobs, logger } = c.deps;
  const { last, seen, snapAt, snapTime, now, state, highlight } = c;
  const currentUrl = async (tabId: number): Promise<string> => {
    try {
      const t = (await browser.listTabs()).find((x) => x.tabId === tabId);
      if (t?.url) return t.url;
    } catch {
      /* cai no último snapshot */
    }
    return last.get(tabId)?.url ?? "";
  };
  return {
    name: "submit_application",
    description:
      "Envia a candidatura clicando no botão final. Só funciona em sites com envio automático ligado pelo usuário e dentro do limite diário; exige um snapshot recente sem campos obrigatórios vazios. Senão use request_human_review.",
    schema: z.object({
      tabId: z.number().int().describe("id da aba"),
      ref: z.string().describe("ref do elemento, ex. e12"),
    }),
    describe: (a) => {
      const d = eligibleAtsDomain(last.get(Number(a.tabId))?.url ?? "");
      return `Envio automático em ${d ?? domainOf(last.get(Number(a.tabId))?.url ?? "")}`;
    },
    available: async () => {
      try {
        for (const t of await browser.listTabs()) {
          if (!last.has(t.tabId)) continue;
          const d = eligibleAtsDomain(t.url);
          if (d && (await port.check(d)).ok) return true;
        }
      } catch {
        /* sem navegador: indisponível */
      }
      return false;
    },
    handler: async (a) => {
      const tabId = Number(a.tabId);
      const refusal = (why: string) =>
        `Erro: envio automático recusado, ${why}. Use request_human_review.`;
      const el = seen.get(tabId)?.get(String(a.ref));
      if (!el) return "Erro: ref desconhecido. Tire um snapshot antes de enviar.";
      const url = await currentUrl(tabId);
      const domain = eligibleAtsDomain(url);
      if (!domain) return refusal("este site não está liberado para envio automático");
      const gate = await port.check(domain);
      if (!gate.ok) return refusal(gate.reason);
      const snap = last.get(tabId);
      const at = snapAt.get(tabId);
      if (!snap || at === undefined || state.callNo - at > 2)
        return refusal("tire um snapshot logo antes de enviar");
      if (url !== snap.url) return refusal("a página mudou desde o snapshot, tire outro");
      if (now() - (snapTime.get(tabId) ?? 0) > SNAPSHOT_MAX_AGE_MS)
        return refusal("o snapshot tem mais de 60 segundos, tire outro");
      const empty = emptyRequired(snap);
      if (empty.length > 0)
        return refusal(`campos obrigatórios vazios: ${empty.slice(0, 5).join(", ")}`);
      if (!(/button|submit/i.test(el.role) && isFinalSubmit(el.name, snap.url)))
        return refusal(`"${el.name}" não é um botão de envio final`);
      if (!browser.submitFinal) return refusal("o navegador não suporta envio automático");
      const all = await jobs.all();
      const jobId = c.deps.jobId;
      const job = jobId ? all.find((j) => j.id === jobId) : findJobByUrl(all, snap.url);
      if (jobId && job) {
        if (eligibleAtsDomain(job.url) !== domain) return refusal("a aba não é do site da vaga");
        const other = findJobByUrl(all, snap.url);
        if (!tabMatchesJob(job.url, snap.url) || (other && other.id !== jobId))
          return refusal("a aba não é da vaga desta tarefa");
      }
      if (port.gateJob) {
        const vaga = await port.gateJob(job ?? null);
        if (!vaga.ok) return refusal(vaga.reason);
      }
      // reserva a vaga do limite diário ANTES de clicar; devolve se o clique falhar
      const slot = await port.reserve(domain);
      if (!slot.ok) return refusal(slot.reason);
      try {
        await highlight(a, `Envio automático em ${domain}`);
        await browser.submitFinal(tabId, String(a.ref), domain, jobId);
      } catch (err) {
        await port.release(domain);
        throw err;
      }
      await port.record(domain);
      logger?.info("agent", `Envio automático em ${domain}`, { domain });
      if (job) {
        const note = `Envio automático em ${domain} em ${new Date(now()).toISOString().slice(0, 16).replace("T", " ")} UTC`;
        await jobs.updateStatus(
          job.id,
          "enviada",
          job.notes ? `${job.notes}\n${note}` : note,
          "auto",
        );
      }
      return `ok: candidatura enviada automaticamente em ${domain}${job ? `; vaga "${job.title}" marcada como enviada` : ""}. Confirme com snapshot e chame finish.`;
    },
  };
}
