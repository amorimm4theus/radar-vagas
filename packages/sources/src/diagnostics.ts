import type { Logger } from "@radar/core";
import { z } from "zod";

/** Coleta avisos não fatais (itens ignorados, boards ausentes) e repassa ao Logger opcional. */
export class Diagnostics {
  readonly warnings: string[] = [];

  constructor(
    private readonly scope = "sources",
    private readonly logger?: Logger,
  ) {}

  warn(message: string, data?: Record<string, unknown>): void {
    this.warnings.push(message);
    this.logger?.warn(this.scope, message, data);
  }

  skipped(count: number, what: string): void {
    if (count > 0) this.warn(`${count} item(ns) inválido(s) ignorado(s) em ${what}`, { count });
  }
}

export interface Lenient<T> {
  items: T[];
  skipped: number;
}

/** Array tolerante: itens que não passam no schema são descartados e contados. */
export function lenientArray<S extends z.ZodType>(item: S) {
  return z.array(z.unknown()).transform((raw): Lenient<z.output<S>> => {
    const items: z.output<S>[] = [];
    let skipped = 0;
    for (const entry of raw) {
      const parsed = item.safeParse(entry);
      if (parsed.success) items.push(parsed.data);
      else skipped++;
    }
    return { items, skipped };
  });
}
