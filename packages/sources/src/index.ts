import type { Clock, JobSource, Logger } from "@radar/core";
import { createAshbySource } from "./ashby.js";
import { Diagnostics } from "./diagnostics.js";
import { GithubListsSource } from "./github-lists.js";
import { createGreenhouseSource } from "./greenhouse.js";
import { GupySource } from "./gupy.js";
import { HimalayasSource } from "./himalayas.js";
import { HttpClient } from "./http.js";
import { createLeverSource } from "./lever.js";
import { RemotiveSource, type SourceState } from "./remotive.js";

export interface SourcesOptions {
  fetch?: typeof fetch;
  clock: Clock;
  boards?: { greenhouse?: string[]; lever?: string[]; ashby?: string[] };
  githubToken?: string;
  /** Recebe avisos não fatais (itens inválidos ignorados, boards 404). */
  logger?: Logger;
  /** Persistência da janela de 6h da Remotive entre processos (padrão: memória). */
  state?: SourceState;
}

/** Monta as fontes na ordem de prioridade: Gupy, boards ATS, agregadores remotos, listas do GitHub. */
export function createSources(opts: SourcesOptions): JobSource[] {
  const http = new HttpClient({
    ...(opts.fetch ? { fetch: opts.fetch } : {}),
    clock: opts.clock,
    defaultPacing: { minIntervalMs: 1000, jitterMs: 500 },
    hostPacing: {
      "portal.gupy.io": { minIntervalMs: 4000, jitterMs: 1500 },
      "himalayas.app": { minIntervalMs: 3000, jitterMs: 1000 },
    },
  });
  const now = () => opts.clock.now();
  const diag = (scope: string) => new Diagnostics(scope, opts.logger);
  const sources: JobSource[] = [new GupySource(http, now, diag("gupy"))];
  const { greenhouse = [], lever = [], ashby = [] } = opts.boards ?? {};
  if (greenhouse.length)
    sources.push(createGreenhouseSource(http, now, greenhouse, diag("greenhouse")));
  if (lever.length) sources.push(createLeverSource(http, now, lever, diag("lever")));
  if (ashby.length) sources.push(createAshbySource(http, now, ashby, diag("ashby")));
  sources.push(
    new HimalayasSource(http, now, diag("himalayas")),
    new RemotiveSource(http, opts.clock, diag("remotive"), opts.state),
    new GithubListsSource(
      http,
      now,
      opts.githubToken ? { token: opts.githubToken } : {},
      diag("github"),
    ),
  );
  return sources;
}

export { createAshbySource } from "./ashby.js";
export { Diagnostics } from "./diagnostics.js";
export { GithubListsSource, parseIssueTitle } from "./github-lists.js";
export { createGreenhouseSource } from "./greenhouse.js";
export { GupySource } from "./gupy.js";
export { HimalayasSource } from "./himalayas.js";
export { htmlToText } from "./html.js";
export { HttpClient, HttpError, USER_AGENT } from "./http.js";
export { createLeverSource } from "./lever.js";
export {
  MemoryState,
  REMOTIVE_MIN_INTERVAL_MS,
  RemotiveSource,
  type SourceState,
} from "./remotive.js";
