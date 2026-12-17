import { createHash } from "node:crypto";
import type OpenAI from "openai";
import { z } from "zod";
import { MemoryCache } from "./memory.js";
import { parseLooseJson, truncate } from "./text.js";
import type { CachePort, LlmConfig } from "./types.js";

export const JobFields = z.object({
  title: z.string().default(""),
  company: z.string().default(""),
  salary: z.string().nullable().default(null),
  mode: z.enum(["remoto", "hibrido", "presencial", "desconhecido"]).default("desconhecido"),
  requirements: z.array(z.string()).default([]),
  questions: z.array(z.string()).default([]),
});
export type JobFields = z.infer<typeof JobFields>;

const SYS =
  'Extraia da vaga um JSON: {"title","company","salary"(texto ou null),"mode"(remoto|hibrido|presencial|desconhecido),"requirements"[],"questions"[]}. Responda só o JSON.';

/** Extração barata com o modelo pequeno (cai para o grande), com cache por hash do conteúdo/URL. */
export async function extractJobFields(
  deps: { client: OpenAI; config: LlmConfig; cache?: CachePort },
  text: string,
  _url?: string,
): Promise<JobFields> {
  const cache = deps.cache ?? defaultCache;
  const key = `extract:${createHash("sha256").update(text).digest("hex")}`;
  const hit = await cache.get(key);
  if (hit) {
    try {
      return JobFields.parse(JSON.parse(hit));
    } catch {
      // entrada corrompida: ignora e extrai de novo
    }
  }
  const res = await deps.client.chat.completions.create({
    model: deps.config.modelSmall ?? deps.config.modelLarge,
    messages: [
      { role: "system", content: SYS },
      { role: "user", content: truncate(text, deps.config.maxToolChars ?? 6000) },
    ],
  });
  const fields = JobFields.parse(parseLooseJson(res.choices[0]?.message?.content ?? ""));
  await cache.set(key, JSON.stringify(fields));
  return fields;
}

const defaultCache = new MemoryCache();
