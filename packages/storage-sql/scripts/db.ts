// Uso: pnpm db:migrate | pnpm db:status   (lê DATABASE_URL; padrão: SQLite local)
import { existsSync, mkdirSync } from "node:fs";
import {
  createSqlStorage,
  databaseConfig,
  migrateUrl,
  parseDatabaseUrl,
  statusUrl,
} from "../src/index.js";

const envFile = new URL("../../../.env", import.meta.url).pathname;
if (existsSync(envFile)) process.loadEnvFile(envFile);

const { url, dataDir, legacyPath } = databaseConfig();
const where = url.replace(/\/\/([^:@/]+):[^@]*@/, "//$1:***@");
const { dialect, target } = parseDatabaseUrl(url);
if (dialect === "sqlite" && target !== ":memory:") mkdirSync(dataDir, { recursive: true });

const cmd = process.argv[2];
if (cmd === "migrate") {
  console.log(`Banco: ${where}`);
  const applied = await migrateUrl(url);
  console.log(
    applied.length
      ? `Aplicadas: ${applied.join(", ")}`
      : "Nada a aplicar: já está na última versão.",
  );
  // Importação do SQLite antigo (só roda com o banco novo vazio).
  const s = await createSqlStorage(url, {
    legacySqlitePath: legacyPath,
    log: (m, d) => console.log(m, d ?? ""),
  });
  await s.close();
} else if (cmd === "status") {
  console.log(`Banco: ${where}`);
  for (const m of await statusUrl(url))
    console.log(`${m.executedAt ? "aplicada " : "pendente "} ${m.name}`);
} else {
  console.error("Uso: db.ts migrate | status");
  process.exit(1);
}
