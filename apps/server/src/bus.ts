// Barramento de logs em processo (assinantes SSE).
import type { LogEvent } from "@radar/contracts";

type Listener = (e: LogEvent) => void;

/** Barramento mínimo em processo para transmitir logs aos assinantes SSE. */
export class LogBus {
  private readonly listeners = new Set<Listener>();

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  publish(e: LogEvent): void {
    for (const fn of [...this.listeners]) {
      try {
        fn(e);
      } catch {
        this.listeners.delete(fn);
      }
    }
  }

  get size(): number {
    return this.listeners.size;
  }
}
