/** Contrato do Storage: mesma suíte para sqlite, postgres e mysql. */
import { type Job, Profile } from "@radar/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { createSqlStorage, migrationStatus, type Storage } from "../src/index.js";

export interface Target {
  /** URL de um banco novo e vazio. */
  fresh(): Promise<string>;
  /** Chamado depois de fechar o storage (apaga o banco criado). */
  cleanup?(url: string): Promise<void>;
}

let n = 0;
function job(over: Partial<Job> = {}): Job {
  n++;
  return {
    id: `j${n}`,
    source: "gupy",
    sourceId: `${n}`,
    url: `https://x.test/${n}`,
    title: `Dev ${n}`,
    company: `Empresa ${n}`,
    description: "",
    city: null,
    uf: null,
    country: "BR",
    mode: "remoto",
    contract: null,
    salary: null,
    techs: [],
    publishedAt: null,
    collectedAt: `2026-12-${String(10 + (n % 10)).padStart(2, "0")}T00:00:00Z`,
    beachCity: false,
    relocation: false,
    score: 50,
    scoreReasons: [],
    status: "nova",
    statusBy: "user",
    notes: "",
    ...over,
  };
}
const ids = (r: { items: Job[] }) => r.items.map((j) => j.id).sort();

/** Mesma suíte para qualquer dialeto: o contrato do Storage não muda com o banco. */
export function storageContract(name: string, target: Target, opts: { skip?: boolean } = {}) {
  const d = opts.skip ? describe.skip : describe;
  d(`contrato do storage (${name})`, () => {
    const open: Array<{ url: string; storage: Storage }> = [];
    const make = async () => {
      const url = await target.fresh();
      const storage = await createSqlStorage(url);
      open.push({ url, storage });
      return storage;
    };
    afterEach(async () => {
      for (const { url, storage } of open.splice(0)) {
        await storage.close();
        await target.cleanup?.(url);
      }
    });

    describe("migrações", () => {
      it("aplica as cinco versões e é idempotente ao reabrir", async () => {
        const url = await target.fresh();
        const a = await createSqlStorage(url);
        const names = (await migrationStatus(a.db, a.dialect)).map((m) => m.name);
        expect(names).toEqual([
          "001_inicial",
          "002_agente",
          "003_respostas",
          "004_job_techs",
          "005_status_by",
        ]);
        expect((await migrationStatus(a.db, a.dialect)).every((m) => m.executedAt)).toBe(true);
        await a.jobs.upsertMany([job({ id: "keep" })]);
        expect((await a.jobs.get("keep"))?.statusBy).toBe("user");
        await a.jobs.updateStatus("keep", "enviada", "x", "auto");
        expect((await a.jobs.get("keep"))?.statusBy).toBe("auto");
        // reimportar a vaga não devolve o status para "user"
        await a.jobs.upsertMany([job({ id: "keep" })]);
        expect((await a.jobs.get("keep"))?.statusBy).toBe("auto");
        await a.jobs.updateStatus("keep", "interesse");
        expect((await a.jobs.get("keep"))?.statusBy).toBe("user");
        await a.close();
        if (!url.includes(":memory:")) {
          const b = await createSqlStorage(url);
          expect(await b.jobs.get("keep")).not.toBeNull();
          await b.close();
        }
        await target.cleanup?.(url);
      });
    });

    describe("jobs", () => {
      it("upsert preserva status e notas do usuário", async () => {
        const { jobs } = await make();
        const a = job({ id: "a" });
        expect(await jobs.upsertMany([a])).toEqual({ inserted: 1, updated: 0 });
        await jobs.updateStatus("a", "enviada", "mandei");
        const r = await jobs.upsertMany([{ ...a, title: "Novo título", score: 90 }]);
        expect(r).toEqual({ inserted: 0, updated: 1 });
        expect(await jobs.get("a")).toMatchObject({
          title: "Novo título",
          score: 90,
          status: "enviada",
          notes: "mandei",
        });
        // a coluna de status (usada nos filtros) também ficou com o valor do usuário
        expect(ids(await jobs.list({ status: ["enviada"] }))).toEqual(["a"]);
        expect(ids(await jobs.list({ status: ["nova"] }))).toEqual([]);
      });

      it("upsert mantém collectedAt original (primeira vez visto)", async () => {
        const { jobs } = await make();
        const a = job({ id: "a", collectedAt: "2026-01-01T00:00:00Z" });
        await jobs.upsertMany([a]);
        await jobs.upsertMany([{ ...a, collectedAt: "2026-06-01T00:00:00Z" }]);
        expect((await jobs.get("a"))?.collectedAt).toBe("2026-01-01T00:00:00Z");
        expect((await jobs.list({ sort: "date" })).items[0]?.collectedAt).toBe(
          "2026-01-01T00:00:00Z",
        );
      });

      it("id repetido no mesmo lote conta uma inserção e uma atualização", async () => {
        const { jobs } = await make();
        const a = job({ id: "a" });
        expect(await jobs.upsertMany([a, { ...a, title: "Segunda" }])).toEqual({
          inserted: 1,
          updated: 1,
        });
        expect((await jobs.get("a"))?.title).toBe("Segunda");
      });

      it("get/updateStatus de id inexistente", async () => {
        const { jobs } = await make();
        expect(await jobs.get("x")).toBeNull();
        expect(await jobs.updateStatus("x", "enviada")).toBeNull();
      });

      it("filtra por texto (sem diferenciar caixa), status, modo, uf, fonte", async () => {
        const { jobs } = await make();
        await jobs.upsertMany([
          job({ id: "1", title: "Engenheiro PHP", company: "Acme" }),
          job({ id: "2", description: "usamos laravel_ 100%", company: "Beta", status: "enviada" }),
          job({ id: "3", mode: "presencial", uf: "SP", source: "vagas" }),
        ]);
        expect(ids(await jobs.list({ text: "php" }))).toEqual(["1"]);
        expect(ids(await jobs.list({ text: "PHP" }))).toEqual(["1"]);
        expect(ids(await jobs.list({ text: "acme" }))).toEqual(["1"]);
        expect(ids(await jobs.list({ text: "LARAVEL_" }))).toEqual(["2"]);
        expect(ids(await jobs.list({ text: "%" }))).toEqual(["2"]);
        expect(ids(await jobs.list({ text: "!" }))).toEqual([]);
        expect(ids(await jobs.list({ status: ["enviada"] }))).toEqual(["2"]);
        expect(ids(await jobs.list({ modes: ["presencial"] }))).toEqual(["3"]);
        expect(ids(await jobs.list({ uf: "sp" }))).toEqual(["3"]);
        expect(ids(await jobs.list({ source: "vagas" }))).toEqual(["3"]);
      });

      it("techs usa AND, sem diferenciar caixa, e acompanha as atualizações", async () => {
        const { jobs } = await make();
        await jobs.upsertMany([
          job({ id: "1", techs: ["PHP", "Laravel"] }),
          job({ id: "2", techs: ["PHP"] }),
        ]);
        expect(ids(await jobs.list({ techs: ["php"] }))).toEqual(["1", "2"]);
        expect(ids(await jobs.list({ techs: ["PHP", "laravel"] }))).toEqual(["1"]);
        await jobs.upsertMany([job({ id: "1", techs: ["Go"] })]);
        expect(ids(await jobs.list({ techs: ["laravel"] }))).toEqual([]);
        expect(ids(await jobs.list({ techs: ["go"] }))).toEqual(["1"]);
      });

      it("salário, relocação e praia", async () => {
        const { jobs } = await make();
        await jobs.upsertMany([
          job({ id: "1", salary: { text: "", min: 5000, max: 8000 } }),
          job({
            id: "2",
            salary: { text: "", min: 9000, max: 12000 },
            relocation: true,
            beachCity: true,
          }),
          job({ id: "3" }),
        ]);
        expect(ids(await jobs.list({ withSalary: true }))).toEqual(["1", "2"]);
        expect(ids(await jobs.list({ withSalary: false }))).toEqual(["3"]);
        expect(ids(await jobs.list({ minSalary: 10000 }))).toEqual(["2"]);
        expect(ids(await jobs.list({ relocation: true }))).toEqual(["2"]);
        expect(ids(await jobs.list({ relocation: false }))).toEqual(["1", "3"]);
        expect(ids(await jobs.list({ beachCity: true }))).toEqual(["2"]);
        expect(ids(await jobs.list({ beachCity: false }))).toEqual(["1", "3"]);
      });

      it("ordena, pagina e conta o total", async () => {
        const { jobs } = await make();
        await jobs.upsertMany([
          job({
            id: "1",
            score: 10,
            company: "Zeta",
            salary: { text: "", min: 1, max: 100 },
            collectedAt: "2026-01-01T00:00:00Z",
          }),
          job({
            id: "2",
            score: 90,
            company: "alfa",
            salary: { text: "", min: 1, max: 900 },
            collectedAt: "2026-03-01T00:00:00Z",
          }),
          job({ id: "3", score: 50, company: "Beta", collectedAt: "2026-02-01T00:00:00Z" }),
        ]);
        const order = async (sort: "score" | "salary" | "date" | "company") =>
          (await jobs.list({ sort })).items.map((j) => j.id);
        expect(await order("score")).toEqual(["2", "3", "1"]);
        expect(await order("salary")).toEqual(["2", "1", "3"]);
        expect(await order("date")).toEqual(["2", "3", "1"]);
        expect(await order("company")).toEqual(["2", "3", "1"]);
        const page = await jobs.list({ sort: "score", limit: 1, offset: 1 });
        expect(page.total).toBe(3);
        expect(page.items.map((j) => j.id)).toEqual(["3"]);
        expect(await jobs.all()).toHaveLength(3);
      });

      it("guarda descrição grande e texto com emoji", async () => {
        const { jobs } = await make();
        const description = `${"vaga longa ".repeat(10_000)} 🚀 ação`;
        await jobs.upsertMany([job({ id: "big", description, title: "Líder Técnico 🚀" })]);
        expect((await jobs.get("big"))?.description).toBe(description);
        expect(ids(await jobs.list({ text: "ação" }))).toEqual(["big"]);
      });

      it("vaga salva sem scoreReasons volta com lista vazia", async () => {
        const { jobs, db } = await make();
        const j = job();
        await jobs.upsertMany([j]);
        const { scoreReasons: _omit, ...legacy } = j;
        await db
          .updateTable("jobs")
          .set({ data: JSON.stringify(legacy) })
          .where("id", "=", j.id)
          .execute();
        expect((await jobs.get(j.id))?.scoreReasons).toEqual([]);
        expect((await jobs.all())[0]?.scoreReasons).toEqual([]);
      });
    });

    describe("outras stores", () => {
      it("LogStore devolve mais recentes primeiro e filtra escopo", async () => {
        const { logs } = await make();
        await logs.append({ at: "t1", level: "info", scope: "a", message: "um" });
        const e = await logs.append({
          at: "t2",
          level: "warn",
          scope: "b",
          message: "dois",
          data: { x: 1 },
        });
        expect(e.id).toBeGreaterThan(0);
        expect((await logs.recent(10)).map((l) => l.message)).toEqual(["dois", "um"]);
        expect((await logs.recent(10, "a")).map((l) => l.message)).toEqual(["um"]);
        expect((await logs.recent(1))[0]?.data).toEqual({ x: 1 });
      });

      it("LogStore guarda mensagem maior que 64 KB", async () => {
        const { logs } = await make();
        const message = "x".repeat(100_000);
        await logs.append({ at: "t", level: "error", scope: "a", message });
        expect((await logs.recent(1))[0]?.message).toHaveLength(100_000);
      });

      it("RunStore registra início e fim", async () => {
        const { runs } = await make();
        const query = { keywords: ["php"], cities: [], remoteOnly: false, limit: 10 };
        await runs.start({ id: "r1", startedAt: "2026-01-01T00:00:00Z", query });
        expect((await runs.recent(5))[0]).toMatchObject({
          id: "r1",
          finishedAt: null,
          result: null,
        });
        await runs.finish("r1", "2026-01-01T00:01:00Z", {
          perSource: {},
          inserted: 1,
          updated: 0,
          skipped: 0,
        });
        expect((await runs.recent(5))[0]).toMatchObject({
          finishedAt: "2026-01-01T00:01:00Z",
          result: { inserted: 1 },
        });
      });

      it("ProfileStore devolve padrão e persiste (sobrescreve)", async () => {
        const { profile } = await make();
        expect((await profile.get()).modes).toEqual(["remoto"]);
        await profile.set(Profile.parse({ name: "Ana", skills: ["php"] }));
        await profile.set(Profile.parse({ name: "Bia", skills: ["go"] }));
        expect(await profile.get()).toMatchObject({ name: "Bia", skills: ["go"] });
      });
    });

    describe("agente", () => {
      it("persiste resumos de tarefas, regrava o mesmo id e lista as mais recentes primeiro", async () => {
        const { agentRuns } = await make();
        const base = {
          task: "t",
          status: "finished",
          finishedAt: null,
          steps: 2,
          usage: { calls: 1 },
          summary: "ok",
          tabs: [7],
        };
        await agentRuns.save({ ...base, id: "a", startedAt: "2026-01-01T00:00:00Z" });
        await agentRuns.save({ ...base, id: "b", startedAt: "2026-01-02T00:00:00Z" });
        await agentRuns.save({
          ...base,
          id: "a",
          startedAt: "2026-01-01T00:00:00Z",
          summary: "v2",
        });
        expect((await agentRuns.list(10)).map((r) => r.id)).toEqual(["b", "a"]);
        expect(await agentRuns.get("a")).toMatchObject({
          tabs: [7],
          usage: { calls: 1 },
          summary: "v2",
        });
        expect(await agentRuns.get("x")).toBeNull();
      });

      it("notas: dedupe e teto de 20 por domínio, descartando as mais antigas", async () => {
        const { siteNotes } = await make();
        await siteNotes.add("Gupy.io", "use o botão X");
        await siteNotes.add("gupy.io", "use o botão X");
        expect(await siteNotes.get("gupy.io")).toEqual(["use o botão X"]);
        for (let i = 0; i < 25; i++) await siteNotes.add("gupy.io", `nota ${i}`);
        const notes = await siteNotes.get("gupy.io");
        expect(notes).toHaveLength(20);
        expect(notes[0]).toBe("nota 5");
        await siteNotes.add("outro.com", "n");
        expect(await siteNotes.get("gupy.io")).toHaveLength(20);
        const [first] = await siteNotes.list("outro.com");
        expect(await siteNotes.delete(first?.id ?? 0)).toBe(true);
        expect(await siteNotes.delete(first?.id ?? 0)).toBe(false);
      });

      it("limita tamanho das notas, ignora vazias e poda o histórico em 500", async () => {
        const { siteNotes, agentRuns } = await make();
        await siteNotes.add("a.com", "   ");
        await siteNotes.add("a.com", `  ${"x".repeat(400)}  `);
        expect((await siteNotes.get("a.com"))[0]).toHaveLength(300);
        await siteNotes.add("d".repeat(200), "n");
        expect((await siteNotes.list()).some((x) => x.domain.length === 120)).toBe(true);
        for (let i = 0; i < 505; i++)
          await agentRuns.save({
            id: `r${i}`,
            task: "t",
            status: "finished",
            startedAt: `2026-01-01T00:00:${String(i).padStart(6, "0")}Z`,
            finishedAt: null,
            steps: 0,
            usage: null,
            summary: "",
            tabs: [],
          });
        expect(await agentRuns.list(1000)).toHaveLength(500);
        expect(await agentRuns.get("r0")).toBeNull();
        expect(await agentRuns.get("r504")).not.toBeNull();
      }, 60_000);

      it("subdomínio herda notas do domínio-pai, específicas primeiro", async () => {
        const { siteNotes } = await make();
        await siteNotes.add("inhire.app", "geral");
        await siteNotes.add("zallpy.inhire.app", "específica");
        expect(await siteNotes.get("zallpy.inhire.app")).toEqual(["específica", "geral"]);
        expect(await siteNotes.get("inhire.app")).toEqual(["geral"]);
        expect(await siteNotes.get("outro.com")).toEqual([]);
      });
    });

    describe("respostas", () => {
      it("busca exata normalizada e atualiza a mesma pergunta", async () => {
        const { answers } = await make();
        await answers.set("Você possui CNPJ?", "Sim");
        expect(await answers.get("voce possui cnpj")).toBe("Sim");
        await answers.set("VOCÊ possui CNPJ", "Não");
        expect(await answers.list()).toHaveLength(1);
        expect(await answers.get("Você possui CNPJ?")).toBe("Não");
      });

      it("busca aproximada por Jaccard >= 0,7 sem stopwords nem a empresa", async () => {
        const { answers } = await make();
        await answers.set("Qual seu nível de inglês?", "avançado");
        expect(await answers.get("Qual seu nível de inglês atual?")).toBe("avançado");
        expect(await answers.get("Qual seu nível de espanhol?")).toBeUndefined();
        await answers.set("Você trabalha atualmente nesta empresa?", "Não");
        expect(await answers.get("Você trabalha na empresa EMPRESA CONFIDENCIAL?")).toBe("Não");
        expect(await answers.get("Você trabalha na empresa Acme?", { company: "Acme" })).toBe(
          "Não",
        );
      });

      it("ignora respostas vazias, apaga por id e semeia só com tabela vazia", async () => {
        const { answers } = await make();
        expect(await answers.seed([{ question: "Pretensão?", answer: "" }])).toBe(1);
        expect(await answers.get("Pretensão?")).toBeUndefined();
        expect(await answers.seed([{ question: "Outra?" }])).toBe(0);
        const [a] = await answers.list();
        expect(await answers.delete(a?.id as number)).toBe(true);
        expect(await answers.delete(999)).toBe(false);
      });
    });
  });
}
