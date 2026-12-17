// Handlers MSW que simulam a API local.
import type { ApplicationStatus, Job, LogEvent, Profile } from "@radar/contracts";
import { delay, HttpResponse, http, sse } from "msw";
import type {
  AgentRun,
  AgentRunDetail,
  AgentStatus,
  AgentStepEvent,
  Facets,
  RememberedAnswer,
  SiteNote,
} from "../api/types";
import { sampleJobs, sampleLogs, sampleProfile, sampleRuns, sampleSources } from "./data";

export function createHandlers() {
  const jobs: Job[] = sampleJobs.map((j) => ({ ...j }));
  let profile: Profile = { ...sampleProfile };
  const answers: RememberedAnswer[] = [];

  const facets = (): Facets => {
    const counts: Partial<Record<ApplicationStatus, number>> = {};
    for (const j of jobs) counts[j.status] = (counts[j.status] ?? 0) + 1;
    return {
      sources: [...new Set(jobs.map((j) => j.source))],
      ufs: [...new Set(jobs.flatMap((j) => (j.uf ? [j.uf] : [])))].sort(),
      techs: [...new Set(jobs.flatMap((j) => j.techs))].sort(),
      counts,
    };
  };

  const extConnected = true;
  const agent: AgentStatus = {
    configured: true,
    model: "cx/gpt-5.5",
    baseURL: "http://localhost:20128/v1",
    browserConnected: true,
    running: null,
    question: null,
    last: null,
  };
  const ago = (s: number) => new Date(Date.now() - s * 1000).toISOString();
  const mkEvents = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      at: ago((n - i) * 20),
      step: i + 1,
      kind: "tool",
      text: [
        "Abrindo a aba da vaga",
        "Lendo os requisitos",
        "Preenchendo o formulário",
        "Conferindo os campos",
      ][i % 4] as string,
      tokens: 900 + i * 40,
    }));
  const runs: AgentRunDetail[] = [
    {
      id: "r1",
      task: "Leia a vaga da aba atual e salve como interesse",
      status: "awaiting_answer",
      startedAt: ago(140),
      finishedAt: null,
      steps: 4,
      usage: { promptTokens: 4200, completionTokens: 380, calls: 4 },
      question: {
        id: 1,
        text: "Qual é a sua pretensão salarial para esta vaga?",
        askedAt: ago(10),
      },
      summary: "",
      tabs: [101],
      events: mkEvents(4),
    },
    {
      id: "r2",
      task: "Preencha o formulário da vaga aberta e pare antes de enviar",
      status: "running",
      startedAt: ago(60),
      finishedAt: null,
      steps: 3,
      usage: { promptTokens: 2900, completionTokens: 250, calls: 3 },
      question: null,
      summary: "",
      tabs: [102],
      events: mkEvents(3),
    },
    {
      id: "r3",
      task: "Liste minhas vagas com nota acima de 70 em Curitiba",
      status: "finished",
      startedAt: ago(900),
      finishedAt: ago(840),
      steps: 6,
      usage: { promptTokens: 8200, completionTokens: 640, calls: 6 },
      question: null,
      summary: "Encontrei 4 vagas com nota acima de 70 em Curitiba.",
      tabs: [],
      events: mkEvents(6),
    },
  ];
  const summary = ({ events: _e, ...r }: AgentRunDetail): AgentRun => r;
  const notes: SiteNote[] = [
    {
      id: 1,
      domain: "gupy.io",
      note: "O botão Candidatar fica no rodapé fixo da página.",
      createdAt: ago(5000),
    },
    {
      id: 2,
      domain: "gupy.io",
      note: "Pretensão salarial é campo numérico sem máscara.",
      createdAt: ago(4000),
    },
    {
      id: 3,
      domain: "linkedin.com",
      note: "Candidatura simplificada abre um modal em etapas.",
      createdAt: ago(3000),
    },
  ];
  const activeCount = () =>
    runs.filter((r) => r.status === "running" || r.status === "awaiting_answer").length;

  return [
    http.post("/api/restore", ({ request }) =>
      HttpResponse.json({
        dryRun: new URL(request.url).searchParams.has("dryRun"),
        jobs: { added: 2, updated: 1, unchanged: 4 },
        siteNotes: { added: 1, skipped: 2 },
        agentRuns: { added: 3, skipped: 0 },
        profile: { replaced: false },
      }),
    ),
    http.get("/api/agent/status", () => HttpResponse.json(agent)),
    http.get("/api/agent/runs", () => HttpResponse.json(runs.map(summary))),
    http.post("/api/agent/runs", async ({ request }) => {
      if (activeCount() >= 3)
        return HttpResponse.json({ error: "Limite de 3 tarefas" }, { status: 429 });
      const { task } = (await request.json()) as { task: string };
      const id = `r${runs.length + 1}`;
      runs.unshift({
        id,
        task,
        status: "running",
        startedAt: new Date().toISOString(),
        finishedAt: null,
        steps: 0,
        usage: null,
        question: null,
        summary: "",
        tabs: [],
        events: [],
      });
      return HttpResponse.json({ id }, { status: 202 });
    }),
    http.get("/api/agent/runs/:id", ({ params }) => {
      const r = runs.find((x) => x.id === params.id);
      return r
        ? HttpResponse.json(r)
        : HttpResponse.json({ error: "Não encontrada" }, { status: 404 });
    }),
    http.post("/api/agent/runs/:id/answer", async ({ params, request }) => {
      const r = runs.find((x) => x.id === params.id);
      const { questionId } = (await request.json()) as { questionId: number };
      if (!r || r.question?.id !== questionId)
        return HttpResponse.json({ error: "Pergunta não está mais pendente" }, { status: 409 });
      r.question = null;
      r.status = "running";
      return HttpResponse.json({ ok: true });
    }),
    http.post("/api/agent/runs/:id/stop", ({ params }) => {
      const r = runs.find((x) => x.id === params.id);
      if (!r || (r.status !== "running" && r.status !== "awaiting_answer"))
        return HttpResponse.json({ error: "Nada em execução" }, { status: 409 });
      r.status = "cancelled";
      r.question = null;
      r.finishedAt = new Date().toISOString();
      return HttpResponse.json({ ok: true });
    }),
    http.get("/api/site-notes", ({ request }) => {
      const d = new URL(request.url).searchParams.get("domain");
      return HttpResponse.json(d ? notes.filter((n) => n.domain === d) : notes);
    }),
    http.delete("/api/site-notes/:id", ({ params }) => {
      const i = notes.findIndex((n) => String(n.id) === params.id);
      if (i >= 0) notes.splice(i, 1);
      return new HttpResponse(null, { status: 204 });
    }),
    http.get("/api/answers", () => HttpResponse.json(answers)),
    http.put("/api/answers", async ({ request }) => {
      const b = (await request.json()) as { question: string; answer: string };
      const cur = answers.find((a) => a.question === b.question);
      if (cur) Object.assign(cur, b, { updatedAt: new Date().toISOString() });
      else
        answers.unshift({
          id: Math.max(0, ...answers.map((a) => a.id)) + 1,
          ...b,
          updatedAt: new Date().toISOString(),
        });
      return HttpResponse.json({ ok: true });
    }),
    http.delete("/api/answers/:id", ({ params }) => {
      const i = answers.findIndex((a) => String(a.id) === params.id);
      if (i >= 0) answers.splice(i, 1);
      return HttpResponse.json({ ok: true });
    }),
    http.get("/api/extension/status", () => HttpResponse.json({ connected: extConnected })),
    http.get("/api/extension/token", () =>
      HttpResponse.json({ token: "rv_mock_4f8a1c9e27b05d36" }),
    ),
    http.get("/api/health", () => HttpResponse.json({ ok: true, version: "mock" })),
    http.get("/api/jobs", async ({ request }) => {
      await delay(150);
      const p = new URL(request.url).searchParams;
      const list = (k: string) => p.get(k)?.split(",").filter(Boolean) ?? [];
      const text = p.get("text")?.toLowerCase();
      const status = list("status");
      const modes = list("modes");
      const techs = list("techs");
      let items = jobs.filter(
        (j) =>
          (!text || `${j.title} ${j.company}`.toLowerCase().includes(text)) &&
          (!status.length || status.includes(j.status)) &&
          (!modes.length || modes.includes(j.mode)) &&
          (!p.get("uf") || j.uf === p.get("uf")) &&
          (!p.get("source") || j.source === p.get("source")) &&
          techs.every((t) => j.techs.includes(t)) &&
          (p.get("withSalary") === null ||
            (p.get("withSalary") === "true") === (j.salary !== null)) &&
          (p.get("relocation") !== "true" || j.relocation) &&
          (p.get("beachCity") !== "true" || j.beachCity),
      );
      const total = items.length;
      const offset = Number(p.get("offset") ?? 0);
      const limit = Number(p.get("limit") ?? 25);
      items = items.slice(offset, offset + limit);
      return HttpResponse.json({ items, total });
    }),
    http.get("/api/jobs/:id", ({ params }) => {
      const job = jobs.find((j) => j.id === params.id);
      return job
        ? HttpResponse.json(job)
        : HttpResponse.json({ error: "não encontrada" }, { status: 404 });
    }),
    http.patch("/api/jobs/:id", async ({ params, request }) => {
      const data = (await request.json()) as { status: ApplicationStatus; notes?: string };
      const job = jobs.find((j) => j.id === params.id);
      if (!job) return HttpResponse.json({ error: "não encontrada" }, { status: 404 });
      job.status = data.status;
      if (data.notes !== undefined) job.notes = data.notes;
      return HttpResponse.json(job);
    }),
    http.get("/api/facets", () => HttpResponse.json(facets())),
    http.get("/api/auto-submit", () =>
      HttpResponse.json({
        mode: profile.autoSubmit.mode,
        minScore: profile.autoSubmit.minScore,
        dailyLimit: profile.autoSubmit.dailyLimit,
        usedToday: 0,
        requireReviewedCount: 3,
        domains: [
          { domain: "gupy.io", enabled: false, reviewed: 4, canEnable: true },
          { domain: "lever.co", enabled: false, reviewed: 1, canEnable: false },
        ],
      }),
    ),
    http.get("/api/apply-queue", () =>
      HttpResponse.json({
        state: "idle",
        reason: null,
        startedAt: null,
        minScore: null,
        total: 0,
        done: 0,
        submitted: 0,
        awaitingReview: 0,
        failed: 0,
        items: [],
      }),
    ),
    http.get("/api/profile", () => HttpResponse.json(profile)),
    http.put("/api/profile", async ({ request }) => {
      profile = (await request.json()) as Profile;
      return HttpResponse.json(profile);
    }),
    http.get("/api/sources", () => HttpResponse.json(sampleSources)),
    http.post("/api/collect", () => HttpResponse.json({ runId: 3 })),
    http.get("/api/runs", () => HttpResponse.json(sampleRuns)),
    http.get("/api/logs", () => HttpResponse.json(sampleLogs)),
    sse<{ step: AgentStepEvent }>("/api/agent/stream", ({ client, request }) => {
      const timer = setInterval(() => {
        const r = runs.find((x) => x.id === "r2");
        if (!r || r.status !== "running") return;
        const step = r.steps + 1;
        r.steps = step;
        const ev = {
          at: new Date().toISOString(),
          step,
          kind: "tool",
          text: `Executando o passo ${step}`,
          tokens: 120,
        };
        r.events.push(ev);
        client.send({ event: "step", data: { runId: r.id, ...ev } });
      }, 4000);
      request.signal.addEventListener("abort", () => clearInterval(timer));
    }),
    sse<{ log: LogEvent }>("/api/logs/stream", ({ client, request }) => {
      let n = 100;
      const timer = setInterval(() => {
        n += 1;
        client.send({
          event: "log",
          data: {
            id: n,
            at: new Date().toISOString(),
            level: "info",
            scope: "mock",
            message: `Evento ao vivo #${n}`,
          },
        });
      }, 3000);
      request.signal.addEventListener("abort", () => clearInterval(timer));
    }),
  ];
}
