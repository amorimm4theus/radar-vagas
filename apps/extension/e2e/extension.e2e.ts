import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, expect, test } from "@playwright/test";
import { BrowserBridge } from "@radar/browser-bridge";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const extensionPath = path.join(root, ".output/chrome-mv3");
const TOKEN = "token-e2e";

test("snapshot, cursor, fill, select, upload e revisão humana pela extensão real", () =>
  scenario(false));

test("fallback do content script quando o attach do debugger falha", () => scenario(true));

async function scenario(forceFallback: boolean) {
  const html = readFileSync(path.join(here, "fixtures/form.html"));
  const web: Server = createServer((_q, r) => {
    r.setHeader("content-type", "text/html; charset=utf-8");
    r.end(html);
  });
  await new Promise<void>((r) => web.listen(0, "127.0.0.1", r));
  const webPort = (web.address() as { port: number }).port;

  const bridge = new BrowserBridge({ token: TOKEN, timeoutMs: 15_000 });
  const bridgePort = await bridge.listen(0);

  const context = await chromium.launchPersistentContext(
    mkdtempSync(path.join(tmpdir(), "radar-")),
    {
      channel: "chromium",
      headless: true,
      args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
    },
  );
  try {
    const [sw] = context.serviceWorkers().length
      ? context.serviceWorkers()
      : [await context.waitForEvent("serviceworker")];
    await sw?.evaluate(([token, url]) => chrome.storage.local.set({ token, serverUrl: url }), [
      TOKEN,
      `ws://127.0.0.1:${bridgePort}/ws/extension`,
    ] as const);
    await expect.poll(() => bridge.isConnected(), { timeout: 15_000 }).toBe(true);

    const url = `http://127.0.0.1:${webPort}/`;
    const tabId = await bridge.openTab(url, { group: "Radar #e2e" });
    const group = await sw?.evaluate(async (id) => {
      const t = await chrome.tabs.get(id);
      const g = t.groupId >= 0 ? await chrome.tabGroups.get(t.groupId) : null;
      return g ? { title: g.title, color: g.color } : null;
    }, tabId);
    expect(group).toEqual({ title: "Radar #e2e", color: "cyan" });
    // Segunda aba do mesmo título reutiliza o grupo.
    const tab2 = await bridge.openTab(url, { group: "Radar #e2e" });
    expect(
      await sw?.evaluate(
        async ([a, b]) =>
          (await chrome.tabs.get(a as number)).groupId ===
          (await chrome.tabs.get(b as number)).groupId,
        [tabId, tab2] as const,
      ),
    ).toBe(true);
    expect((await bridge.listTabs()).some((t) => t.tabId === tabId && t.url === url)).toBe(true);

    const snap = await bridge.snapshot(tabId);
    expect(snap.text).toContain("Desenvolvedor PHP");
    const nome = snap.elements.find((e) => e.name === "Nome completo");
    const nivel = snap.elements.find((e) => e.name === "Nível");
    const enviar = snap.elements.find((e) => e.name === "Enviar candidatura");
    expect(nome).toMatchObject({ role: "textbox", required: true });
    expect(nivel?.options).toEqual(["Júnior", "Pleno"]);

    if (forceFallback) {
      // Attach recusado de verdade: a própria extensão já está anexada à aba ("Another debugger").
      await sw?.evaluate((id) => chrome.debugger.attach({ tabId: id }, "1.3"), tabId);
      try {
        await bridge.fill(tabId, nome?.ref as string, "Maria da Silva");
      } finally {
        await sw?.evaluate((id) => chrome.debugger.detach({ tabId: id }), tabId);
      }
      const fb = context.pages().find((p) => p.url() === url);
      if (!fb) throw new Error("aba não encontrada");
      await expect(fb.locator("#nome")).toHaveValue("Maria da Silva");
      const flags = await fb.evaluate(() => (window as unknown as { trusted: boolean[] }).trusted);
      expect(flags?.length).toBeGreaterThan(0);
      expect(flags?.includes(true)).toBe(false);
      return;
    }

    // Destaque visual: aparece, tem rótulo e selo, e fica fora do snapshot.
    const pg = context.pages().find((p) => p.url() === url);
    if (!pg) throw new Error("aba não encontrada");
    await bridge.highlight(tabId, nome?.ref as string, "Preenchendo 'Nome completo'");
    // O shadow é fechado: lê o texto pela API do content script (mundo isolado).
    const overlay = () =>
      sw?.evaluate(async (id) => {
        const [r] = await chrome.scripting.executeScript({
          target: { tabId: id },
          func: () =>
            (globalThis as unknown as { __radar: { overlayText(): string } }).__radar.overlayText(),
        });
        return r?.result as string;
      }, tabId);
    expect(await overlay()).toContain("> Preenchendo 'Nome completo'");
    expect(await overlay()).toContain("Radar agindo");
    expect(await pg.locator("body > div").count()).toBeLessThanOrEqual(1);
    const during = await bridge.snapshot(tabId);
    expect(during.text).not.toContain("Radar agindo");
    expect(during.elements.some((e) => e.name.includes("Radar"))).toBe(false);
    await expect.poll(overlay, { timeout: 8000 }).toBe("");

    // O snapshot de checagem renumerou os refs; usa os novos.
    const nome2 = during.elements.find((e) => e.name === "Nome completo");
    const nivel2 = during.elements.find((e) => e.name === "Nível");
    await bridge.fill(tabId, nome2?.ref as string, "Maria da Silva");
    await bridge.select(tabId, nivel2?.ref as string, "Pleno");
    await bridge.requestHumanReview(tabId, "Revise e envie");

    const page = context.pages().find((p) => p.url() === url);
    if (!page) throw new Error("aba não encontrada");
    await expect(page.locator("#nome")).toHaveValue("Maria da Silva");
    // Entrada real por padrão: o preenchimento gera eventos confiáveis.
    const trusted = await page.evaluate(
      () => (window as unknown as { trusted: boolean[] }).trusted,
    );
    expect(trusted.length).toBeGreaterThan(0);
    expect(trusted.includes(true)).toBe(true);
    await expect(page.locator("#nivel")).toHaveValue("Pleno");
    expect(
      await sw?.evaluate(async (id) => {
        const [r] = await chrome.scripting.executeScript({
          target: { tabId: id },
          func: () =>
            (globalThis as unknown as { __radar: { overlayText(): string } }).__radar.overlayText(),
        });
        return r?.result as string;
      }, tabId),
    ).toContain("Revise e envie");
    expect(
      await page.locator("#enviar").evaluate((e) => (e as HTMLElement).style.outline),
    ).toContain("3px");
    expect(enviar).toBeDefined();

    // Cursor artificial: o host do overlay existe, ignora o mouse e o clique chega no elemento real.
    const mais = during.elements.find((e) => e.name === "Mais detalhes");
    await bridge.click(tabId, mais?.ref as string);
    expect(await overlay()).toContain("> Clicando em 'Mais detalhes'");
    const host = page.locator("body > div[style*='2147483646']");
    await expect(host).toHaveCount(1);
    expect(await host.evaluate((e) => getComputedStyle(e).pointerEvents)).toBe("none");
    const clicks = await page.evaluate(
      () => (window as unknown as { clicks: { id: string; trusted: boolean }[] }).clicks,
    );
    expect(clicks).toEqual([{ id: "mais", trusted: true }]);
    const clean = await bridge.snapshot(tabId);
    expect(clean.text).not.toContain("Clicando");

    // Upload funciona por padrão (debugger obrigatório).
    const cvPath = path.join(mkdtempSync(path.join(tmpdir(), "radar-cv-")), "cv.pdf");
    writeFileSync(cvPath, "%PDF-1.4 teste");
    await bridge.upload(
      tabId,
      clean.elements.find((e) => e.name === "Currículo")?.ref as string,
      cvPath,
    );
    expect(
      await page.locator("#cv").evaluate((e) => (e as HTMLInputElement).files?.[0]?.name),
    ).toBe("cv.pdf");

    // Página da extensão fala com o servidor local sem CORS (host_permissions).
    const api: Server = createServer((_q, r) => r.end('[{"id":"r1"}]'));
    await new Promise<void>((r) => api.listen(0, "127.0.0.1", r));
    try {
      const extId = new URL(sw?.url() as string).host;
      const panel = await context.newPage();
      await panel.goto(`chrome-extension://${extId}/sidepanel.html`);
      const body = await panel.evaluate(
        async (u) => (await fetch(u)).text(),
        `http://127.0.0.1:${(api.address() as { port: number }).port}/api/agent/runs`,
      );
      expect(body).toBe('[{"id":"r1"}]');
      await expect(panel.getByText("RADAR", { exact: true })).toBeVisible();
      await expect(panel.getByTestId("footer-meta")).toContainText("v0.2.0");
      // Debugger obrigatório: sem card de modo avançado, só o aviso e o toggle do cursor.
      await expect(panel.getByTestId("advanced-card")).toHaveCount(0);
      await panel.getByText("Configurações").click();
      await expect(panel.getByTestId("typing-info")).toContainText("Digitação real ativa");
      await expect(panel.getByRole("switch", { name: "Animação do cursor" })).toHaveAttribute(
        "aria-checked",
        "true",
      );
    } finally {
      api.close();
    }
  } finally {
    await context.close();
    await bridge.close();
    web.close();
  }
}
