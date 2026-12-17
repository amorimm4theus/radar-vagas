import type { ColumnDefinitionBuilder, CreateTableBuilder } from "kysely";
import type { Dialect } from "../schema.js";

/** Chave primária inteira autoincrementada (Postgres usa `serial`). */
export function autoId<T extends string>(t: CreateTableBuilder<T>, d: Dialect, name = "id") {
  return d === "postgres"
    ? t.addColumn(name, "serial", (c) => c.primaryKey())
    : t.addColumn(name, "integer", (c: ColumnDefinitionBuilder) => c.primaryKey().autoIncrement());
}
