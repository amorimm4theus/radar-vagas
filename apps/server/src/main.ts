// Ponto de entrada: banco, permissões 700/600, fontes, servidor, extensão e encerramento limpo.
import { chmodSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { BrowserBridge } from "@radar/browser-bridge";
import { findSimilarApplied } from "@radar/domain";
import { createSources } from "@radar/sources";
import { createSqlStorage, databaseConfig, parseDatabaseUrl } from "@radar/storage-sql";
import pino from "pino";
import { llmConfigFromEnv, loadPairingToken, registerIntegrations } from "./integrations.js";
import { rescoreAll } from "./rescore.js";
import { buildServer } from "./server.js";

// Carrega o .env da raiz do repositório, se existir.
const envFile = new URL("../../../.env", import.meta.url).pathname;
if (existsSync(envFile)) process.loadEnvFile(envFile);

const port = Number(process.env.RADAR_PORT ?? 4319);
const { url: databaseUrl, legacyPath: legacyDbPath, dataDir } = databaseConfig();
mkdirSync(dataDir, { recursive: true });
const sqliteFile = databaseUrl.startsWith("sqlite:") ? parseDatabaseUrl(databaseUrl).target : null;

// Dados pessoais: pasta e arquivos SQLite legíveis só pelo dono do computador (não vale para Postgres/MySQL).
process.umask(0o077);
const sqliteFiles = [
  legacyDbPath,
  ...(sqliteFile && sqliteFile !== ":memory:" ? [sqliteFile] : []),
].flatMap((p) => [p, `${p}-wal`, `${p}-shm`]);
const lockDown = () => {
  try {
    chmodSync(dataDir, 0o700);
    for (const f of sqliteFiles) if (existsSync(f)) chmodSync(f, 0o600);
  } catch {}
};
lockDown();
const log = pino();
const storage = await createSqlStorage(databaseUrl, {
  legacySqlitePath: legacyDbPath,
  log: (msg, data) => log.info(data ?? {}, msg),
  warn: (msg, data) => log.warn(data ?? {}, msg),
});
lockDown();
// Vagas novas parecidas com candidaturas já registradas ganham aviso (status não muda).
{
  const all = await storage.jobs.all();
  const applied = all.filter((j) => !["nova", "interesse", "descartada"].includes(j.status));
  for (const j of all) {
    if (j.status !== "nova" || j.notes) continue;
    const twin = findSimilarApplied(j, applied);
    if (twin) {
      await storage.jobs.updateStatus(
        j.id,
        j.status,
        `⚠ Parecida com candidatura já registrada (${twin.status}): ${twin.company} — ${twin.title}`.slice(
          0,
          500,
        ),
      );
    }
  }
}
// Notas por site aprendidas no mutirão (idempotente: o store deduplica).
{
  const seedPath = new URL("../seeds/site-notes.json", import.meta.url).pathname;
  if (existsSync(seedPath)) {
    const seed = JSON.parse(readFileSync(seedPath, "utf8")) as Record<string, string[]>;
    for (const [domain, notes] of Object.entries(seed)) {
      for (const note of notes) await storage.siteNotes.add(domain, note);
    }
  }
}
// Respostas-modelo do usuário (fora do repositório): só se a tabela estiver vazia.
{
  const answersFile = join(dataDir, "answers.json");
  if (existsSync(answersFile)) {
    try {
      const seed = JSON.parse(readFileSync(answersFile, "utf8")) as Array<{
        question: string;
        answer?: string;
      }>;
      await storage.answers.seed(Array.isArray(seed) ? seed : []);
    } catch {
      /* arquivo inválido: ignora, o agente simplesmente pergunta */
    }
  }
}
// Recalcula as notas na subida: correções na regra de nota valem também para vagas já salvas.
await rescoreAll(storage.jobs, await storage.profile.get());
const clock = {
  now: () => new Date(),
  sleep: (ms: number, signal?: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
      const t = setTimeout(resolve, ms);
      signal?.addEventListener("abort", () => {
        clearTimeout(t);
        reject(signal.reason);
      });
    }),
};

const list = (v: string | undefined) =>
  v
    ? v
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : [];

// O logger do app só existe depois do buildServer; as fontes recebem um proxy que repassa.
let appLogger: import("@radar/core").Logger | null = null;
const sourceLogger: import("@radar/core").Logger = {
  debug: (s, m, d) => appLogger?.debug(s, m, d),
  info: (s, m, d) => appLogger?.info(s, m, d),
  warn: (s, m, d) => appLogger?.warn(s, m, d),
  error: (s, m, d) => appLogger?.error(s, m, d),
};

const sources = createSources({
  clock,
  logger: sourceLogger,
  boards: {
    greenhouse: list(process.env.RADAR_GREENHOUSE),
    lever: list(process.env.RADAR_LEVER),
    ashby: list(process.env.RADAR_ASHBY),
  },
  ...(process.env.GITHUB_TOKEN ? { githubToken: process.env.GITHUB_TOKEN } : {}),
});

const app = await buildServer({
  jobs: storage.jobs,
  logs: storage.logs,
  runs: storage.runs,
  profile: storage.profile,
  agentRuns: storage.agentRuns,
  siteNotes: storage.siteNotes,
  sources,
  clock,
  port,
  importDir: process.env.RADAR_IMPORT_DIR ?? homedir(),
  staticDir: new URL("../../web/dist", import.meta.url).pathname,
  pino: {
    debug: (o, m) => log.debug(o, m),
    info: (o, m) => log.info(o, m),
    warn: (o, m) => log.warn(o, m),
    error: (o, m) => log.error(o, m),
  },
});
appLogger = app.logger;

const tokenPath = join(dataDir, "extension-token.txt");
const extensionIds = list(process.env.RADAR_EXTENSION_ID);
const pairingToken = loadPairingToken(tokenPath);
const bridge = new BrowserBridge({
  token: pairingToken,
  ...(extensionIds.length ? { allowedExtensionIds: extensionIds } : {}),
});
const resume = process.env.RADAR_RESUME;
const integrations = registerIntegrations(app, {
  bridge,
  pairingToken,
  jobs: storage.jobs,
  clock,
  history: storage.agentRuns,
  siteNotes: storage.siteNotes,
  answers: storage.answers,
  candidate: async () => (await storage.profile.get()).candidate,
  autoSubmit: app.autoSubmit,
  logger: app.logger,
  llm: llmConfigFromEnv(process.env),
  ...(process.env.LLM_MODEL_PLANNER ? { plannerModel: process.env.LLM_MODEL_PLANNER } : {}),
  resumes: resume ? { cv: resume } : {},
  profileText: async () => {
    // A ficha vai em bloco próprio no prompt; aqui só as preferências de busca.
    const { candidate: _ficha, autoSubmit: _auto, ...prefs } = await storage.profile.get();
    return JSON.stringify(prefs);
  },
});
bridge.attach(app.server);

// Encerramento: espera as gravações de histórico e fecha as conexões do banco.
let closing = false;
app.addHook("onClose", async () => {
  await integrations.flush();
  await storage.close();
});
for (const sig of ["SIGINT", "SIGTERM"] as const)
  process.once(sig, () => {
    if (closing) return;
    closing = true;
    log.info(`${sig}: encerrando`);
    app
      .close()
      .catch((err) => log.error({ err }, "falha ao encerrar"))
      .finally(() => process.exit(0));
  });

// Somente loopback: o servidor nunca é exposto à rede.
await app.listen({ host: "127.0.0.1", port });
log.info(`Radar de Vagas em http://127.0.0.1:${port}`);
log.info(`Token da extensão: veja o arquivo ${tokenPath}`);
