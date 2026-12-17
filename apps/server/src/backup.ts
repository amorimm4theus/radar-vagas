// Exportação e restauração de backup (vagas, perfil, notas por site, tarefas do agente).
import { ApplicationStatus, Job, Profile } from "@radar/contracts";
import type { JobRepository } from "@radar/core";
import type { AgentRunRecord, AgentRunStore, ProfileStore } from "@radar/storage-sql";
import { z } from "zod";
import { rescoreAll } from "./rescore.js";

export const BACKUP_FORMAT = "radar-backup";
export const BACKUP_VERSION = 1;
export const BACKUP_LIMIT_BYTES = 20 * 1024 * 1024;

const SiteNote = z.object({
  domain: z.string().min(1).max(120),
  note: z.string().min(1).max(300),
  createdAt: z.string().default(""),
});

const AgentRun = z.object({
  id: z.string().min(1),
  task: z.string(),
  status: z.string(),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
  steps: z.number(),
  usage: z.unknown().default(null),
  summary: z.string(),
  tabs: z.array(z.number()),
});

export const BackupFile = z.object({
  format: z.literal(BACKUP_FORMAT),
  version: z.literal(BACKUP_VERSION),
  exportedAt: z.string(),
  profile: Profile,
  jobs: z.array(Job),
  siteNotes: z.array(SiteNote).default([]),
  agentRuns: z.array(AgentRun).default([]),
});
export type BackupFile = z.infer<typeof BackupFile>;

export interface BackupDeps {
  jobs: JobRepository;
  profile: ProfileStore;
  agentRuns?: AgentRunStore | undefined;
  siteNotes?:
    | {
        list(): Promise<Array<{ domain: string; note: string; createdAt: string }>>;
        add(domain: string, note: string): Promise<void>;
      }
    | undefined;
}

export interface RestoreCounts {
  dryRun: boolean;
  jobs: { added: number; updated: number; unchanged: number };
  siteNotes: { added: number; skipped: number };
  agentRuns: { added: number; skipped: number };
  profile: { replaced: boolean };
}

const rank = (s: ApplicationStatus) => ApplicationStatus.options.indexOf(s);

export async function buildBackup(deps: BackupDeps, exportedAt: string): Promise<BackupFile> {
  const [profile, jobs] = await Promise.all([deps.profile.get(), deps.jobs.all()]);
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt,
    profile,
    jobs,
    siteNotes: ((await deps.siteNotes?.list()) ?? []).map(({ domain, note, createdAt }) => ({
      domain,
      note,
      createdAt,
    })),
    agentRuns: (await deps.agentRuns?.list(MAX_EXPORT_RUNS)) ?? [],
  };
}

const MAX_EXPORT_RUNS = 500;

/**
 * Mescla o backup no banco. Vagas novas entram; nas existentes só status e anotações
 * podem mudar: vale o status mais avançado no funil (empate mantém o atual) e as
 * anotações acompanham o status vencedor (ou preenchem anotação vazia).
 */
export async function restoreBackup(
  deps: BackupDeps,
  backup: BackupFile,
  opts: { dryRun: boolean; profile: boolean },
): Promise<RestoreCounts> {
  const counts: RestoreCounts = {
    dryRun: opts.dryRun,
    jobs: { added: 0, updated: 0, unchanged: 0 },
    siteNotes: { added: 0, skipped: 0 },
    agentRuns: { added: 0, skipped: 0 },
    profile: { replaced: opts.profile },
  };

  const fresh: Job[] = [];
  const patches: Array<{ id: string; status: ApplicationStatus; notes: string }> = [];
  for (const job of backup.jobs) {
    const cur = await deps.jobs.get(job.id);
    if (!cur) {
      fresh.push(job);
      counts.jobs.added++;
      continue;
    }
    const wins = rank(job.status) > rank(cur.status);
    const notes = wins || !cur.notes ? job.notes || cur.notes : cur.notes;
    const status = wins ? job.status : cur.status;
    if (status === cur.status && notes === cur.notes) {
      counts.jobs.unchanged++;
    } else {
      patches.push({ id: job.id, status, notes });
      counts.jobs.updated++;
    }
  }

  const known = new Set(
    ((await deps.siteNotes?.list()) ?? []).map((n) => `${n.domain}\n${n.note}`),
  );
  const notes = backup.siteNotes.filter((n) => {
    const key = `${n.domain.trim().toLowerCase()}\n${n.note.trim()}`;
    if (known.has(key)) {
      counts.siteNotes.skipped++;
      return false;
    }
    known.add(key);
    counts.siteNotes.added++;
    return true;
  });

  const runs: AgentRunRecord[] = [];
  for (const r of backup.agentRuns) {
    if (await deps.agentRuns?.get(r.id)) counts.agentRuns.skipped++;
    else {
      runs.push(r);
      counts.agentRuns.added++;
    }
  }

  if (opts.dryRun) return counts;

  if (fresh.length) await deps.jobs.upsertMany(fresh);
  for (const p of patches) await deps.jobs.updateStatus(p.id, p.status, p.notes);
  for (const n of notes) await deps.siteNotes?.add(n.domain, n.note);
  for (const r of runs) await deps.agentRuns?.save(r);
  if (opts.profile) {
    const saved = await deps.profile.set(backup.profile);
    await rescoreAll(deps.jobs, saved);
  }
  return counts;
}
