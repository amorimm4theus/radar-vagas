import { BlockedError, type Clock } from "@radar/core";

export const USER_AGENT = "RadarDeVagas/0.1 (+https://github.com/amorimm4theus/radar-vagas)";

const BLOCKED_STATUS = new Set([429, 403, 999]);
const CHALLENGE_TITLE =
  /<title[^>]*>[^<]*(just a moment|attention required|captcha|verif|are you a robot|access denied)/i;
const CHALLENGE_MARKUP = /cf-chl|id="challenge-form"|g-recaptcha|h-captcha|px-captcha/i;

export class HttpError extends Error {
  constructor(
    readonly url: string,
    readonly status: number,
  ) {
    super(`HTTP ${status} em ${url}`);
    this.name = "HttpError";
  }
}

export interface HostPacing {
  /** Intervalo mínimo entre requisições ao mesmo host. */
  minIntervalMs: number;
  /** Jitter aleatório somado ao intervalo (0 a jitterMs). */
  jitterMs: number;
}

export interface HttpClientOptions {
  fetch?: typeof fetch;
  clock: Clock;
  defaultPacing?: HostPacing;
  hostPacing?: Record<string, HostPacing>;
  timeoutMs?: number;
  maxRetries?: number;
  backoffBaseMs?: number;
  random?: () => number;
}

export interface RequestOptions {
  /** Nome da fonte, usado na mensagem do BlockedError. */
  source: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export function looksLikeChallenge(body: string): boolean {
  const head = body.trimStart();
  if (!head.startsWith("<")) return false;
  return CHALLENGE_TITLE.test(head) || CHALLENGE_MARKUP.test(head);
}

/**
 * Cliente HTTP educado: ritmo por host, User-Agent descritivo, timeout, backoff só para 5xx/rede.
 * Bloqueio (429/403/999/CAPTCHA) vira BlockedError e nunca é repetido.
 */
export class HttpClient {
  private readonly fetchFn: typeof fetch;
  private readonly clock: Clock;
  private readonly defaultPacing: HostPacing;
  private readonly hostPacing: Record<string, HostPacing>;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly backoffBaseMs: number;
  private readonly random: () => number;
  private readonly lastRequestAt = new Map<string, number>();

  constructor(opts: HttpClientOptions) {
    this.fetchFn = opts.fetch ?? fetch;
    this.clock = opts.clock;
    this.defaultPacing = opts.defaultPacing ?? { minIntervalMs: 1000, jitterMs: 500 };
    this.hostPacing = opts.hostPacing ?? {};
    this.timeoutMs = opts.timeoutMs ?? 20_000;
    this.maxRetries = opts.maxRetries ?? 2;
    this.backoffBaseMs = opts.backoffBaseMs ?? 1000;
    this.random = opts.random ?? Math.random;
  }

  async getText(url: string, opts: RequestOptions): Promise<string> {
    for (let attempt = 0; ; attempt++) {
      await this.pace(url, opts.signal);
      try {
        return await this.attempt(url, opts);
      } catch (error) {
        if (!this.isRetryable(error, opts.signal) || attempt >= this.maxRetries) throw error;
        await this.clock.sleep(this.backoffBaseMs * 2 ** attempt, opts.signal);
      }
    }
  }

  async getJson(url: string, opts: RequestOptions): Promise<unknown> {
    const text = await this.getText(url, {
      ...opts,
      headers: { accept: "application/json", ...opts.headers },
    });
    try {
      return JSON.parse(text);
    } catch {
      throw new HttpError(url, 200);
    }
  }

  private isRetryable(error: unknown, signal?: AbortSignal): boolean {
    if (error instanceof BlockedError) return false;
    if (signal?.aborted) return false;
    if (error instanceof HttpError) return error.status >= 500;
    return true; // erro de rede ou timeout
  }

  private async attempt(url: string, opts: RequestOptions): Promise<string> {
    const timeout = AbortSignal.timeout(this.timeoutMs);
    const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
    const response = await this.fetchFn(url, {
      headers: { "user-agent": USER_AGENT, ...opts.headers },
      signal,
    });
    if (BLOCKED_STATUS.has(response.status)) {
      throw new BlockedError(opts.source, `HTTP ${response.status}`);
    }
    const body = await response.text();
    if (looksLikeChallenge(body))
      throw new BlockedError(opts.source, "página de verificação/CAPTCHA");
    if (!response.ok) throw new HttpError(url, response.status);
    return body;
  }

  /** Reserva a próxima janela do host de forma síncrona, antes de qualquer await. */
  private async pace(url: string, signal?: AbortSignal): Promise<void> {
    const host = new URL(url).host;
    const pacing = this.hostPacing[host] ?? this.defaultPacing;
    const now = this.clock.now().getTime();
    const last = this.lastRequestAt.get(host);
    const slot =
      last === undefined
        ? now
        : Math.max(now, last + pacing.minIntervalMs + this.random() * pacing.jitterMs);
    this.lastRequestAt.set(host, slot);
    if (slot > now) await this.clock.sleep(Math.ceil(slot - now), signal);
  }
}
