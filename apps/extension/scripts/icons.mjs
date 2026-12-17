// Gera os PNGs do manifest a partir de public/brand/icon.svg (requer rsvg-convert).
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = path.join(root, "public/brand/icon.svg");
const SIZES = [16, 32, 48, 128];
const out = path.join(root, "public/icons");
mkdirSync(path.join(out, "toolbar"), { recursive: true });

const render = (svg, size, file) =>
  execFileSync("rsvg-convert", ["-w", String(size), "-h", String(size), "-o", file], {
    input: svg,
  });

// Ícones da loja/gerenciador: o quadrado de marca com cantos arredondados.
const svg = readFileSync(src);
for (const n of SIZES) render(svg, n, path.join(out, `${n}.png`));

// Barra de ferramentas: sem fundo, para ler bem em temas claros e escuros (monograma teal + grafite).
const bare = readFileSync(src, "utf8")
  .replace(/<rect [^>]*\/>/, "")
  .replace(/fill="#F7F8F5" stroke="#F7F8F5"/, 'fill="#5B6678" stroke="#5B6678"');
const toolbarSvg = Buffer.from(bare);
for (const n of SIZES) render(toolbarSvg, n, path.join(out, "toolbar", `${n}.png`));
console.log("ícones gerados em", out);
