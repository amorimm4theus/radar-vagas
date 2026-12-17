/** Respostas salvas de formulários: busca exata normalizada e aproximada (Jaccard). */
import { bestFuzzy, matchKey, normalizeQuestion } from "@radar/core";
import type { Db, Dialect } from "./schema.js";
import { upsert } from "./sql.js";

export interface AnswerRecord {
  id: number;
  question: string;
  answer: string;
  updatedAt: string;
}

const MAX_NORM_CHARS = 255;

/** Memória persistente de respostas (pergunta normalizada → resposta). */
export class SqlAnswers {
  constructor(
    private readonly db: Db,
    private readonly dialect: Dialect,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Busca exata pela pergunta normalizada; senão, aproximada (Jaccard ≥ 0,7 sem stopwords nem o nome da empresa). Ignora respostas vazias. */
  async get(question: string, opts?: { company?: string }): Promise<string | undefined> {
    const norm = normalizeQuestion(question).slice(0, MAX_NORM_CHARS);
    if (!norm) return undefined;
    const exact = await this.db
      .selectFrom("answers")
      .select("answer")
      .where("question_norm", "=", norm)
      .where("answer", "<>", "")
      .executeTakeFirst();
    if (exact) return exact.answer;
    const rows = await this.db
      .selectFrom("answers")
      .select(["question_norm", "answer"])
      .where("answer", "<>", "")
      .execute();
    return bestFuzzy(
      matchKey(question),
      rows.map((r) => ({ questionNorm: r.question_norm, answer: r.answer })),
      opts?.company,
    )?.answer;
  }

  async set(question: string, answer: string): Promise<void> {
    const norm = normalizeQuestion(question).slice(0, MAX_NORM_CHARS);
    if (!norm) return;
    await upsert(
      this.db,
      this.dialect,
      "answers",
      {
        question_norm: norm,
        question: question.trim(),
        answer,
        updated_at: this.now().toISOString(),
      },
      ["question_norm"],
      ["question", "answer", "updated_at"],
    );
  }

  async list(): Promise<AnswerRecord[]> {
    const rows = await this.db
      .selectFrom("answers")
      .selectAll()
      .orderBy("updated_at", "desc")
      .orderBy("id", "desc")
      .execute();
    return rows.map((r) => ({
      id: r.id,
      question: r.question,
      answer: r.answer,
      updatedAt: r.updated_at,
    }));
  }

  async count(): Promise<number> {
    const r = await this.db
      .selectFrom("answers")
      .select((eb) => eb.fn.countAll().as("n"))
      .executeTakeFirstOrThrow();
    return Number(r.n);
  }

  async delete(id: number): Promise<boolean> {
    const r = await this.db.deleteFrom("answers").where("id", "=", id).executeTakeFirst();
    return Number(r.numDeletedRows) > 0;
  }

  /** Semeia só com tabela vazia. Devolve quantas entradas inseriu. */
  async seed(items: Array<{ question: string; answer?: string }>): Promise<number> {
    if ((await this.count()) > 0) return 0;
    let n = 0;
    for (const i of items) {
      if (!i.question?.trim()) continue;
      await this.set(i.question, i.answer ?? "");
      n++;
    }
    return n;
  }
}
