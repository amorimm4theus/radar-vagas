import { describe, expect, it } from "vitest";
import { detectBlock } from "../lib/captcha";

const doc = (html: string) => {
  document.body.innerHTML = html;
  return document;
};

describe("detectBlock", () => {
  it.each([
    ["recaptcha", '<iframe src="https://www.google.com/recaptcha/api2/anchor"></iframe>'],
    ["hcaptcha", '<iframe src="https://newassets.hcaptcha.com/captcha/v1"></iframe>'],
    ["turnstile", '<iframe src="https://challenges.cloudflare.com/cdn-cgi/x"></iframe>'],
    ["widget", '<div class="g-recaptcha" data-sitekey="k"></div>'],
    ["texto en", "<p>Please verify you are human to continue</p>"],
    ["texto pt", '<label><input type="checkbox" /> Não sou um robô</label>'],
  ])("detecta %s", (_n, html) => {
    expect(detectBlock(doc(html))).toBeTruthy();
  });

  it("não acusa página comum", () => {
    expect(detectBlock(doc("<h1>Dev PHP</h1><p>Venha trabalhar conosco</p>"))).toBeNull();
    expect(detectBlock(doc('<iframe src="https://www.youtube.com/embed/x"></iframe>'))).toBeNull();
  });
});
