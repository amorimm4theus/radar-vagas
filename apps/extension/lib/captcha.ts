const CAPTCHA_FRAME =
  /recaptcha|hcaptcha|challenges\.cloudflare\.com|turnstile|arkoselabs|funcaptcha/i;
const CAPTCHA_TEXT = [
  /verify (that )?you are (a )?human/i,
  /verifying you are human/i,
  /are you a robot/i,
  /unusual traffic/i,
  /(não|nao) sou (um )?rob[oô]/i,
  /verifique (que )?voc[eê] (é|e) (um )?humano/i,
  /confirme que voc[eê] (é|e) humano/i,
  /security check/i,
  /verifica[cç][aã]o de seguran[cç]a/i,
];

/** Devolve o motivo se a página mostra CAPTCHA/verificação/bloqueio; senão null. Só detecta, nunca contorna. */
export function detectBlock(doc: Document, text = doc.body?.textContent ?? ""): string | null {
  for (const frame of Array.from(doc.querySelectorAll("iframe"))) {
    const src = frame.getAttribute("src") ?? "";
    if (CAPTCHA_FRAME.test(src) || CAPTCHA_FRAME.test(frame.getAttribute("title") ?? "")) {
      return `CAPTCHA detectado (${new URL(src, "http://x").hostname})`;
    }
  }
  if (doc.querySelector(".g-recaptcha, .h-captcha, .cf-turnstile, [data-sitekey]")) {
    return "CAPTCHA detectado";
  }
  const head = text.slice(0, 20_000);
  for (const re of CAPTCHA_TEXT) {
    if (re.test(head)) return `verificação detectada: "${re.exec(head)?.[0]}"`;
  }
  return null;
}
