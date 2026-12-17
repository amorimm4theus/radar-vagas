import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { type ApplicationStatus, type Job, type Profile, WorkMode } from "@radar/contracts";
import { enrichJob } from "@radar/domain";
import { z } from "zod";

const LegacyItem = z.object({
  empresa: z.string().default(""),
  vaga: z.string().default(""),
  fonte: z.string().default(""),
  modo: z.string().optional().default(""),
  url: z.string().optional().default(""),
  status: z.string().optional().default(""),
  obs: z.string().optional().default(""),
});
export type LegacyItem = z.infer<typeof LegacyItem>;

const STATUS: Record<string, ApplicationStatus> = {
  enviada: "enviada",
  pendente: "pendente",
  eliminada: "eliminada",
  descartada: "descartada",
  processo: "processo",
};

export function legacyHash(it: Pick<LegacyItem, "empresa" | "vaga" | "url">): string {
  return createHash("sha1")
    .update(`${it.empresa.trim().toLowerCase()}|${it.vaga.trim().toLowerCase()}|${it.url.trim()}`)
    .digest("hex")
    .slice(0, 16);
}

function legacyMode(modo: string): Job["mode"] {
  const m = modo.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const parsed = WorkMode.safeParse(m);
  if (parsed.success) return parsed.data;
  if (m.startsWith("remot")) return "remoto";
  if (m.startsWith("hibrid")) return "hibrido";
  if (m.startsWith("presenc")) return "presencial";
  return "desconhecido";
}

export function mapLegacy(item: LegacyItem, profile: Profile, now: string): Job {
  const hash = legacyHash(item);
  const source = item.fonte.trim().split(/\s+/)[0]?.toLowerCase() || "legacy";
  const valid = z.url().safeParse(item.url.trim()).success;
  return enrichJob(
    {
      id: `legacy:${hash}`,
      source,
      sourceId: hash,
      url: valid ? item.url.trim() : `https://example.invalid/legacy/${hash}`,
      title: item.vaga.trim() || "(sem título)",
      company: item.empresa.trim() || "(sem empresa)",
      mode: legacyMode(item.modo),
      collectedAt: now,
      status: STATUS[item.status.trim().toLowerCase()] ?? "nova",
      notes: item.obs,
    },
    profile,
  );
}

export async function readLegacyFile(path: string): Promise<LegacyItem[]> {
  const raw = JSON.parse(await readFile(path, "utf8")) as unknown;
  return z.array(LegacyItem).parse(raw);
}
