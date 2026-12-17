/** Helpers de SQL portáveis entre dialetos (upsert, insert com id, lotes). */
import { type Expression, type InsertQueryBuilder, type Kysely, sql } from "kysely";
import type { Dialect } from "./schema.js";

// Os helpers abaixo escondem as diferenças entre os dialetos. Ficam em `any` porque
// operam sobre qualquer tabela; as lojas que os chamam mantêm o tipo forte.
// biome-ignore lint/suspicious/noExplicitAny: helpers genéricos sobre tabelas arbitrárias
type AnyDb = Kysely<any>;

/** Coluna de texto longa (MySQL: LONGTEXT, pois TEXT guarda só 64 KB). */
export const longText = (d: Dialect) => (d === "mysql" ? sql`longtext` : sql`text`);

/** Insere ou atualiza `update` quando a chave `keys` já existe. */
export async function upsert(
  db: AnyDb,
  d: Dialect,
  table: string,
  rowIn: object,
  keys: string[],
  update: string[],
): Promise<void> {
  const row = rowIn as Record<string, unknown>;
  const set = Object.fromEntries(update.map((c) => [c, row[c]]));
  const q = db.insertInto(table).values(row);
  if (d === "mysql") {
    // Sem colunas para atualizar, `id = id` vira um no-op.
    await (update.length
      ? q.onDuplicateKeyUpdate(set)
      : q.onDuplicateKeyUpdate({ [keys[0] as string]: row[keys[0] as string] })
    ).execute();
    return;
  }
  await q
    .onConflict((oc) =>
      update.length ? oc.columns(keys).doUpdateSet(set) : oc.columns(keys).doNothing(),
    )
    .execute();
}

/** INSERT que ignora duplicata (chave única) sem erro. */
export async function insertIgnore(
  db: AnyDb,
  d: Dialect,
  table: string,
  row: object,
): Promise<void> {
  const q = db.insertInto(table).values(row);
  if (d === "mysql") await q.ignore().execute();
  else await q.onConflict((oc) => oc.doNothing()).execute();
}

/** Insere e devolve o id gerado (Postgres usa RETURNING; os demais, insertId). */
export async function insertReturningId(
  d: Dialect,
  // biome-ignore lint/suspicious/noExplicitAny: qualquer tabela
  q: InsertQueryBuilder<any, any, any>,
): Promise<number> {
  if (d === "postgres") {
    const r = (await q.returning("id").executeTakeFirstOrThrow()) as { id: number | string };
    return Number(r.id);
  }
  const r = await q.executeTakeFirstOrThrow();
  return Number(r.insertId);
}

/** Linhas afetadas por um DELETE/UPDATE. */
export const affected = (r: { numDeletedRows?: bigint; numUpdatedRows?: bigint }): number =>
  Number(r.numDeletedRows ?? r.numUpdatedRows ?? 0);

/** `lower(col) like lower(?)` com escape próprio ('!' é aceito igual nos três dialetos). */
export function likeInsensitive(col: string, term: string): Expression<boolean> {
  const pattern = `%${term.replace(/[!%_]/g, (c) => `!${c}`)}%`;
  return sql<boolean>`lower(${sql.ref(col)}) like lower(${pattern}) escape '!'`;
}

/** Divide em lotes (limite de parâmetros por comando). */
export function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
