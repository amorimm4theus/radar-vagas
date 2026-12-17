// Logger que grava no banco, publica no barramento e espelha no pino.
import type { LogEvent } from "@radar/contracts";
import type { Clock, Logger, LogStore } from "@radar/core";
import type { LogBus } from "./bus.js";

type Level = LogEvent["level"];

/** Grava no LogStore, transmite no barramento (SSE) e espelha no stdout via pino. */
export function createLogger(opts: {
  store: LogStore;
  bus: LogBus;
  clock: Clock;
  pino?: { [K in Level]: (obj: object, msg: string) => void };
}): Logger {
  const emit = (level: Level, scope: string, message: string, data?: Record<string, unknown>) => {
    opts.pino?.[level]({ scope, ...data }, message);
    const base: Omit<LogEvent, "id"> = {
      at: opts.clock.now().toISOString(),
      level,
      scope,
      message,
      ...(data ? { data } : {}),
    };
    opts.store
      .append(base)
      .then((saved) => opts.bus.publish(saved))
      .catch((err) => opts.pino?.error({ err }, "falha ao gravar log"));
  };
  return {
    debug: (s, m, d) => emit("debug", s, m, d),
    info: (s, m, d) => emit("info", s, m, d),
    warn: (s, m, d) => emit("warn", s, m, d),
    error: (s, m, d) => emit("error", s, m, d),
  };
}
