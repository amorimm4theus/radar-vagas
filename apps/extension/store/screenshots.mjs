// Gera os screenshots 1280x800 da loja a partir do build (.output/chrome-mv3) com dados fictícios.
// Uso: pnpm --filter @radar/extension build && node store/screenshots.mjs [pastaExtra]
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(here, "../.output/chrome-mv3");
const outDir = path.join(here, "screenshots");
const extra = process.argv[2];
mkdirSync(outDir, { recursive: true });

const TYPES = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".png": "image/png",
};
const server = createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  if (url.pathname === "/stage") {
    const q = url.searchParams;
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(`<!doctype html><meta charset=utf-8><style>
      body{margin:0;width:1280px;height:800px;background:#0b0f18;color:#f7f8f5;font:16px Inter,system-ui,sans-serif;display:flex;align-items:center;gap:72px;padding:0 96px;box-sizing:border-box;
      background-image:linear-gradient(rgba(95,227,207,.04) 1px,transparent 1px),linear-gradient(90deg,rgba(95,227,207,.04) 1px,transparent 1px);background-size:32px 32px}
      .t{flex:1}.k{font:500 13px ui-monospace,monospace;letter-spacing:.12em;color:#00c9ae;text-transform:uppercase}
      h1{font-size:44px;line-height:1.1;margin:14px 0}p{color:#a9b1be;font-size:19px;line-height:1.5;max-width:560px}
      iframe{width:420px;height:720px;border:1px solid #2a3242;border-radius:16px;box-shadow:0 30px 80px rgba(0,0,0,.6);background:#121722}
      </style><div class=t><div class=k>Radar de Vagas</div><h1>${q.get("h")}</h1><p>${q.get("p")}</p></div>
      <iframe src="/sidepanel.html" title="Painel lateral"></iframe>`);
    return;
  }
  const f = path.join(dist, url.pathname === "/" ? "sidepanel.html" : url.pathname);
  if (!f.startsWith(dist) || !existsSync(f)) {
    res.statusCode = 404;
    res.end();
    return;
  }
  res.setHeader("content-type", TYPES[path.extname(f)] ?? "application/octet-stream");
  res.end(readFileSync(f));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;

const RUNS = [
  {
    id: "r1",
    task: "Preencher o formulário da vaga de Desenvolvedor PHP na Acme e parar antes de enviar",
    status: "waiting_user",
    steps: 7,
    usage: { totalTokens: 9400 },
    question: { id: "q1", text: "Qual a sua pretensão salarial para esta vaga?" },
    summary: "",
    tabs: [],
  },
  {
    id: "r2",
    task: "Ler a vaga aberta e salvar como interesse",
    status: "running",
    steps: 3,
    usage: { totalTokens: 3100 },
    question: null,
    summary: "Lendo os requisitos da vaga…",
    tabs: [],
  },
  {
    id: "r3",
    task: "Comparar as abas abertas",
    status: "done",
    steps: 9,
    usage: { totalTokens: 12800 },
    question: null,
    summary: "Duas vagas combinam com o seu perfil; a da Acme tem a melhor nota.",
    tabs: [],
  },
];

const SCENES = [
  {
    file: "1-primeiros-passos.png",
    h: "Comece em quatro passos",
    p: "O painel confere sozinho: servidor, pareamento, IA e perfil. Quando tudo estiver verde, ele recolhe.",
    online: true,
    paired: false,
    agent: { configured: false, model: null },
    profile: { homeCity: "", skills: [] },
    runs: [],
  },
  {
    file: "2-tarefas.png",
    h: "Acompanhe o agente ao vivo",
    p: "Cada tarefa mostra o passo atual, pergunta quando precisa de você e tem botão Parar.",
    online: true,
    paired: true,
    agent: { configured: true, model: "claude-sonnet" },
    profile: { homeCity: "Sorocaba", skills: ["PHP", "TypeScript"] },
    runs: RUNS,
  },
  {
    file: "4-offline.png",
    h: "Sem servidor, sem susto",
    p: "Se o Radar local não estiver rodando, o painel explica e volta sozinho quando ele subir.",
    online: false,
    paired: false,
    agent: null,
    profile: null,
    runs: [],
  },
];

const mockChrome = ({ paired }) => {
  const local = { apiBase: "http://127.0.0.1:4319", token: paired ? "tok" : "" };
  const session = {
    connectionState: { status: paired ? "connected" : "disconnected", updatedAt: Date.now() },
  };
  const ev = () => ({ addListener() {}, removeListener() {} });
  const get = (store) => async (k) => (typeof k === "string" ? { [k]: store[k] } : { ...store });
  window.chrome = {
    storage: {
      local: { get: get(local), set: async () => {} },
      session: { get: get(session), remove: async () => {} },
      onChanged: ev(),
    },
    runtime: { getManifest: () => ({ version: "0.2.0" }), sendMessage: async () => {} },
    commands: { getAll: async () => [{ name: "_execute_action", shortcut: "Alt+Shift+R" }] },
    tabs: { query: async () => [] },
  };
  window.EventSource = class {
    addEventListener() {}
    close() {}
  };
};

const browser = await chromium.launch({
  executablePath: existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined,
});
for (const s of SCENES) {
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
  });
  await ctx.addInitScript(mockChrome, { paired: s.paired });
  await ctx.route("http://127.0.0.1:4319/**", (route) => {
    const p = new URL(route.request().url()).pathname;
    if (!s.online) return route.abort();
    const json = (b) => route.fulfill({ json: b, headers: { "access-control-allow-origin": "*" } });
    if (p === "/api/agent/runs") return json(s.runs);
    if (p === "/api/agent/status") return json(s.agent);
    if (p === "/api/profile") return json(s.profile);
    return route.fulfill({ status: 404 });
  });
  const page = await ctx.newPage();
  await page.goto(`${origin}/stage?${new URLSearchParams({ h: s.h, p: s.p })}`);
  const frame = page.frameLocator("iframe");
  await frame.locator(s.online ? "[data-testid=conn]" : "[data-testid=offline]").waitFor();
  await page.waitForTimeout(700);
  const targets = [path.join(outDir, s.file)];
  if (extra && s.file.startsWith("1-")) targets.push(path.join(extra, "painel-onboarding.png"));
  for (const t of targets) await page.screenshot({ path: t });
  await ctx.close();
}
await browser.close();
server.close();
console.log("screenshots em", outDir);
