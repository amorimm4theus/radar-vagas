import { readFileSync } from "node:fs";
import type { Clock } from "@radar/core";

export function fixture(name: string): string {
  return readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
}

export function fixtureJson(name: string): unknown {
  return JSON.parse(fixture(name));
}

/** Relógio falso: sleep avança o tempo e registra a duração. */
export class FakeClock implements Clock {
  readonly sleeps: number[] = [];
  constructor(private current = Date.parse("2026-12-15T12:00:00.000Z")) {}
  now(): Date {
    return new Date(this.current);
  }
  async sleep(ms: number): Promise<void> {
    this.sleeps.push(ms);
    this.current += ms;
  }
  advance(ms: number): void {
    this.current += ms;
  }
}

export interface FakeResponse {
  status?: number;
  body: string;
}

/** fetch falso: devolve respostas na ordem (ou por função) e registra as chamadas. */
export function fakeFetch(responder: FakeResponse[] | ((url: string, n: number) => FakeResponse)): {
  fetch: typeof fetch;
  calls: Array<{ url: string; headers: Record<string, string> }>;
} {
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const impl = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(input);
    const n = calls.length;
    calls.push({ url, headers: { ...(init?.headers as Record<string, string> | undefined) } });
    const next =
      typeof responder === "function"
        ? responder(url, n)
        : responder[Math.min(n, responder.length - 1)];
    if (!next) throw new Error("sem resposta configurada");
    const status = next.status ?? 200;
    // Response real recusa status fora de 200-599 (ex.: 999 do LinkedIn).
    if (status > 599) return { status, ok: false, text: async () => next.body } as Response;
    return new Response(next.body, { status });
  };
  return { fetch: impl as typeof fetch, calls };
}
