import type { MigrationProvider } from "kysely/migration";
import type { Dialect } from "../schema.js";
import { m001 } from "./m001.js";
import { m002 } from "./m002.js";
import { m003 } from "./m003.js";
import { m004 } from "./m004.js";
import { m005 } from "./m005.js";

/**
 * Migrações versionadas, definidas em módulos TS (sem pasta de arquivos: empacota limpo).
 * Para adicionar uma: crie `mNNN.ts`, registre aqui com o próximo prefixo numérico.
 * Nunca altere uma migração já publicada.
 */
export function migrationProvider(d: Dialect): MigrationProvider {
  return {
    async getMigrations() {
      return {
        "001_inicial": m001(d),
        "002_agente": m002(d),
        "003_respostas": m003(d),
        "004_job_techs": m004(d),
        "005_status_by": m005(d),
      };
    },
  };
}
