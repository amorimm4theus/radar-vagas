// Hook que acompanha os logs ao vivo por SSE.
import type { LogEvent } from "@radar/contracts";
import { useEffect, useRef, useState } from "react";
import { getLogs, LOG_STREAM_URL } from "../api/client";

const MAX_ENTRIES = 1000;

export type StreamState = "connecting" | "live" | "offline";

/** Mescla eventos novos nos existentes, sem duplicar por id e mantendo o limite. */
export function mergeLogs(current: LogEvent[], incoming: LogEvent[]): LogEvent[] {
  const seen = new Set(current.map((e) => e.id).filter((id): id is number => id !== undefined));
  const fresh = incoming.filter((e) => e.id === undefined || !seen.has(e.id));
  return [...current, ...fresh].slice(-MAX_ENTRIES);
}

export function useLogStream() {
  const [entries, setEntries] = useState<LogEvent[]>([]);
  const [state, setState] = useState<StreamState>("connecting");
  const [error, setError] = useState<string | null>(null);
  const loaded = useRef(false);

  useEffect(() => {
    let cancelled = false;
    getLogs({ limit: 300 })
      .then((initial) => {
        if (cancelled) return;
        loaded.current = true;
        setEntries((cur) => mergeLogs(initial, cur));
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(e instanceof Error ? e.message : "Falha ao carregar logs");
      });

    const es = new EventSource(LOG_STREAM_URL);
    es.onopen = () => setState("live");
    es.onerror = () => setState(es.readyState === EventSource.CLOSED ? "offline" : "connecting");
    es.addEventListener("log", (ev) => {
      try {
        const event = JSON.parse((ev as MessageEvent<string>).data) as LogEvent;
        setEntries((cur) => mergeLogs(cur, [event]));
      } catch {
        /* evento malformado: ignora */
      }
    });
    return () => {
      cancelled = true;
      es.close();
    };
  }, []);

  return { entries, state, error, clear: () => setEntries([]) };
}
