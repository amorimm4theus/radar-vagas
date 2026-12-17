// Ferramentas de conversa: memória de respostas, perguntas ao humano e encerramento.
import { z } from "zod";
import { lookupInSheet, UNKNOWN_ANSWER } from "../sheet.js";
import type { Tool } from "../types.js";
import type { Ctx } from "./context.js";

export function answersTools(c: Ctx): Tool[] {
  const { deps } = c;
  const { answers, candidate, human } = deps;
  return [
    {
      name: "lookup_answer",
      description:
        "Procura a resposta de uma pergunta de formulário na memória de respostas e na ficha do candidato. Chame antes de ask_user.",
      schema: z.object({
        question: z.string().describe("texto da pergunta/rótulo do campo"),
        company: z.string().optional().describe("empresa da vaga, se souber"),
      }),
      handler: async (a) => {
        const q = String(a.question);
        const cand = typeof candidate === "function" ? await candidate() : candidate;
        const company = typeof a.company === "string" && a.company ? a.company : deps.company;
        return (
          (await answers?.get(q, company ? { company } : undefined)) ??
          lookupInSheet(q, cand) ??
          UNKNOWN_ANSWER
        );
      },
    },
    {
      name: "ask_user",
      description: "Pergunta ao humano. Obrigatório em CAPTCHA/verificação e dúvidas factuais.",
      schema: z.object({ question: z.string() }),
      handler: async (a) => {
        const q = String(a.question);
        const known = await answers?.get(q, deps.company ? { company: deps.company } : undefined);
        if (known !== undefined) return known;
        const r = await human.ask(q);
        const answer = typeof r === "string" ? r : r.answer;
        if (typeof r !== "string" && r.remember) await answers?.set(q, answer);
        return answer;
      },
    },
    {
      name: "finish",
      description: "Encerra a tarefa com um resumo.",
      schema: z.object({ summary: z.string() }),
      terminal: "finished",
      handler: async (a) => String(a.summary),
    },
  ];
}
