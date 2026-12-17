import { eligibleAtsDomain, isNeverAutoSubmit } from "@radar/contracts";
import { RpcError } from "./protocol";

// Regras de domínio: `@radar/contracts` (mesma lista do servidor), casando por sufixo.

export type FetchAllowed = (
  domain: string,
  tabUrl?: string,
  jobId?: string,
) => Promise<{ allowed: boolean; reason?: string }>;

const deny = (message: string) => new RpcError("AUTO_SUBMIT_DENIED", message);

/**
 * Dupla checagem antes do clique final: lista fixa, aba realmente no domínio pedido (https)
 * e o servidor confirmando que o site está ligado e dentro do limite. Qualquer dúvida recusa.
 */
export async function assertAutoSubmitAllowed(
  tabUrl: string | undefined,
  domain: string,
  fetchAllowed: FetchAllowed,
  jobId?: string,
): Promise<string> {
  let url: URL;
  try {
    url = new URL(tabUrl ?? "");
  } catch {
    throw deny("não foi possível identificar o site da aba");
  }
  if (url.protocol !== "https:") throw deny("envio automático só em páginas https");
  if (isNeverAutoSubmit(url.hostname)) throw deny(`${url.hostname} nunca tem envio automático`);
  const eligible = eligibleAtsDomain(url.hostname);
  if (!eligible) throw deny(`${url.hostname} não é um ATS liberado para envio automático`);
  if (eligible !== domain.toLowerCase()) throw deny("o domínio pedido não é o da aba");
  let answer: Awaited<ReturnType<FetchAllowed>>;
  try {
    answer = await (jobId ? fetchAllowed(eligible, tabUrl, jobId) : fetchAllowed(eligible, tabUrl));
  } catch {
    throw deny("não consegui confirmar com o servidor; envio cancelado");
  }
  if (answer.allowed !== true) {
    throw deny(answer.reason ?? "o servidor não liberou o envio automático neste site");
  }
  return eligible;
}

/** Consulta o servidor local (`GET /api/auto-submit/allowed`). */
export function serverFetchAllowed(
  base: string,
  fetchImpl: typeof fetch = (i, init) => fetch(i, init),
): FetchAllowed {
  return async (domain, tabUrl, jobId) => {
    // a URL da aba deixa o servidor aplicar o portão de nota da vaga (modo volume)
    const extra = tabUrl ? `&url=${encodeURIComponent(tabUrl.slice(0, 2000))}` : "";
    const job = jobId ? `&jobId=${encodeURIComponent(jobId.slice(0, 100))}` : "";
    const res = await fetchImpl(
      `${base}/api/auto-submit/allowed?domain=${encodeURIComponent(domain)}${extra}${job}`,
    );
    if (!res.ok) throw new Error(`status ${res.status}`);
    const body = (await res.json()) as { allowed?: unknown; reason?: unknown };
    return {
      allowed: body.allowed === true,
      ...(typeof body.reason === "string" ? { reason: body.reason } : {}),
    };
  };
}

/** Domínios (ATS elegíveis) das abas de uma tarefa com o envio automático liberado agora. */
export async function enabledDomains(
  tabUrls: string[],
  fetchAllowed: FetchAllowed,
): Promise<string[]> {
  const found = new Set<string>();
  for (const raw of tabUrls) {
    try {
      const d = eligibleAtsDomain(new URL(raw).hostname);
      if (d) found.add(d);
    } catch {
      // aba sem URL válida: ignora
    }
  }
  const out: string[] = [];
  for (const d of found) {
    try {
      if ((await fetchAllowed(d)).allowed) out.push(d);
    } catch {
      // servidor fora do ar: sem selo
    }
  }
  return out;
}
