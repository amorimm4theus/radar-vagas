/** Configuração de banco a partir do ambiente (DATABASE_URL, RADAR_DB). */
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";

export interface DatabaseConfig {
  /** URL final (DATABASE_URL, ou o SQLite padrão ao lado do arquivo antigo). */
  url: string;
  /** SQLite do `radar.db` (esquema antigo) (RADAR_DB): importado uma vez e nunca alterado. */
  legacyPath: string;
  /** Pasta de dados do usuário (token da extensão, answers.json...). */
  dataDir: string;
}

/**
 * Resolve a configuração de banco a partir do ambiente.
 * Padrão: `sqlite://<pasta de RADAR_DB>/<nome>-sql.db`. É um arquivo vizinho, e não o próprio
 * RADAR_DB, porque o esquema antigo não é compatível e o antigo precisa ficar intacto.
 */
export function databaseConfig(env: NodeJS.ProcessEnv = process.env): DatabaseConfig {
  const legacyPath = env.RADAR_DB ?? join(homedir(), ".local/share/radar-vagas/radar.db");
  const dataDir = dirname(legacyPath);
  const url =
    env.DATABASE_URL || `sqlite://${join(dataDir, `${basename(legacyPath, ".db")}-sql.db`)}`;
  return { url, legacyPath, dataDir };
}
