// Relatório HTML estático (vagas, contagens e logs recentes).
import type { Job, LogEvent } from "@radar/contracts";

export function escapeHtml(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const safeHref = (u: string) => (/^https?:\/\//i.test(u) ? escapeHtml(u) : "#");

export function renderReport(input: {
  jobs: Job[];
  logs: LogEvent[];
  counts: Record<string, number>;
  generatedAt: string;
}): string {
  const kpis = Object.entries(input.counts)
    .map(
      ([k, n]) =>
        `<div class="kpi"><span class="n">${escapeHtml(n)}</span><span class="l">${escapeHtml(k)}</span></div>`,
    )
    .join("");
  const rows = input.jobs
    .map((j) => {
      const loc = [j.city, j.uf].filter(Boolean).join(" - ");
      const why = [...j.scoreReasons]
        .sort((a, b) => Math.abs(b.points) - Math.abs(a.points))
        .slice(0, 2)
        .map((r) => escapeHtml(r.label))
        .join(" · ");
      const whyHtml = why ? `<div class="why">${why}</div>` : "";
      return `<tr><td>${escapeHtml(j.company)}</td><td>${escapeHtml(j.title)}${whyHtml}</td><td>${escapeHtml(j.mode)}</td><td>${escapeHtml(loc)}</td><td>${escapeHtml(j.salary?.text ?? "")}</td><td class="num">${escapeHtml(Math.round(j.score))}</td><td><span class="tag">${escapeHtml(j.status)}</span></td><td><a href="${safeHref(j.url)}" rel="noopener noreferrer">abrir</a></td></tr>`;
    })
    .join("");
  const logs = input.logs
    .slice(0, 200)
    .map(
      (l) =>
        `<div class="log ${escapeHtml(l.level)}"><time>${escapeHtml(l.at)}</time> <b>${escapeHtml(l.level)}</b> [${escapeHtml(l.scope)}] ${escapeHtml(l.message)}</div>`,
    )
    .join("");
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Radar de Vagas - relatório</title>
<style>
body{margin:0;padding:32px;background:#fff;color:#121722;font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif;line-height:1.5}
h1{margin:0 0 4px}h1 span{color:#00c9ae}h2{margin:32px 0 12px;border-left:4px solid #00c9ae;padding-left:10px}
.muted{color:#5b6475;font-size:13px}
.kpis{display:flex;flex-wrap:wrap;gap:12px}.kpi{border:1px solid #e3e7ee;border-radius:10px;padding:12px 18px;min-width:90px}
.kpi .n{display:block;font-size:26px;font-weight:700;color:#00c9ae}.kpi .l{font-size:12px;text-transform:uppercase;letter-spacing:.05em}
table{border-collapse:collapse;width:100%;font-size:14px}th,td{text-align:left;padding:8px 10px;border-bottom:1px solid #e3e7ee}
th{background:#f4f7fa}td.num{text-align:right}a{color:#00a28c}.tag{background:#e6fbf8;color:#007a69;border-radius:999px;padding:2px 10px;font-size:12px}
.why{color:#5b6475;font-size:12px;margin-top:2px}
.log{font-family:ui-monospace,monospace;font-size:12px;padding:2px 0;border-bottom:1px solid #f0f2f6}.log.error{color:#b42318}.log.warn{color:#b54708}
</style></head><body>
<h1>Radar de <span>Vagas</span></h1>
<p class="muted">Gerado em ${escapeHtml(input.generatedAt)} - ${escapeHtml(input.jobs.length)} vagas</p>
<h2>Candidaturas</h2><div class="kpis">${kpis}</div>
<h2>Vagas</h2>
<table><thead><tr><th>Empresa</th><th>Vaga</th><th>Modo</th><th>Local</th><th>Salário</th><th>Score</th><th>Status</th><th>Link</th></tr></thead><tbody>${rows}</tbody></table>
<h2>Últimos logs</h2>${logs}
</body></html>`;
}
