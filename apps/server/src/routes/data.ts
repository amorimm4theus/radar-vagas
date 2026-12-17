// Rotas de dados: relatório HTML, backup/restauração e importação do arquivo legado.

import { realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { extname, isAbsolute, relative, resolve } from "node:path";
import type { Clock, Logger, LogStore } from "@radar/core";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  BACKUP_LIMIT_BYTES,
  type BackupDeps,
  BackupFile,
  buildBackup,
  restoreBackup,
} from "../backup.js";
import { mapLegacy, readLegacyFile } from "../legacy.js";
import { renderReport } from "../report.js";
import { countByStatus } from "./jobs.js";

const RestoreQuery = z.object({
  dryRun: z.enum(["1", "true"]).optional(),
  profile: z.enum(["1", "true"]).optional(),
});

export function registerDataRoutes(
  app: FastifyInstance,
  deps: BackupDeps & {
    logs: LogStore;
    clock: Clock;
    logger: Logger;
    importDir?: string | undefined;
  },
): void {
  const { jobs, logs, profile, clock, logger } = deps;

  app.get("/api/report.html", async (_req, reply) => {
    const [all, recent] = await Promise.all([jobs.all(), logs.recent(200)]);
    return reply.type("text/html; charset=utf-8").send(
      renderReport({
        jobs: all,
        logs: recent,
        counts: countByStatus(all),
        generatedAt: clock.now().toISOString(),
      }),
    );
  });

  app.get("/api/backup", async (_req, reply) => {
    const at = clock.now().toISOString();
    const backup = await buildBackup(deps, at);
    return reply
      .header("content-disposition", `attachment; filename="radar-backup-${at.slice(0, 10)}.json"`)
      .type("application/json; charset=utf-8")
      .send(JSON.stringify(backup));
  });

  app.post("/api/restore", { bodyLimit: BACKUP_LIMIT_BYTES }, async (req, reply) => {
    const q = RestoreQuery.parse(req.query);
    const parsed = BackupFile.safeParse(req.body);
    if (!parsed.success) {
      return reply
        .code(400)
        .send({ error: "arquivo de backup inválido", issues: parsed.error.issues });
    }
    const counts = await restoreBackup(deps, parsed.data, {
      dryRun: q.dryRun !== undefined,
      profile: q.profile !== undefined,
    });
    if (!counts.dryRun) logger.info("backup", "backup restaurado", { ...counts });
    return counts;
  });

  // Só aceita .json dentro de importDir (padrão: home), resolvendo symlinks.
  app.post("/api/import/legacy", async (req, reply) => {
    const { path } = z.object({ path: z.string().min(1) }).parse(req.body);
    const invalid = () => reply.code(400).send({ error: "arquivo inválido" });
    const base = resolve(deps.importDir ?? homedir());
    const target = resolve(path);
    if (extname(target).toLowerCase() !== ".json") return invalid();
    let items: Awaited<ReturnType<typeof readLegacyFile>>;
    try {
      const [realBase, realTarget] = await Promise.all([realpath(base), realpath(target)]);
      const rel = relative(realBase, realTarget);
      if (rel === "" || rel.startsWith("..") || isAbsolute(rel)) return invalid();
      items = await readLegacyFile(realTarget);
    } catch {
      return invalid();
    }
    const current = await profile.get();
    const now = clock.now().toISOString();
    const mapped = items.map((i) => mapLegacy(i, current, now));
    const { inserted, updated } = await jobs.upsertMany(mapped);
    logger.info("import", `legado importado: ${inserted} novas, ${updated} existentes`, { path });
    return { total: mapped.length, inserted, updated };
  });
}
