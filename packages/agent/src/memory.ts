import { bestFuzzy, matchKey, normalizeQuestion } from "@radar/core";
import type { AnswersMemory, CachePort } from "./types.js";

export class MemoryCache implements CachePort {
  private m = new Map<string, string>();
  constructor(private max = 500) {}
  async get(key: string) {
    const v = this.m.get(key);
    if (v !== undefined) {
      this.m.delete(key);
      this.m.set(key, v);
    }
    return v;
  }
  async set(key: string, value: string) {
    this.m.delete(key);
    this.m.set(key, value);
    while (this.m.size > this.max) this.m.delete(this.m.keys().next().value as string);
  }
}

export class MemoryAnswers implements AnswersMemory {
  private m = new Map<string, { question: string; answer: string }>();
  async get(question: string, opts?: { company?: string }) {
    const n = normalizeQuestion(question);
    const hit = this.m.get(n);
    if (hit) return hit.answer;
    const list = [...this.m].map(([questionNorm, v]) => ({ questionNorm, answer: v.answer }));
    return bestFuzzy(matchKey(question), list, opts?.company)?.answer;
  }
  async set(question: string, answer: string) {
    this.m.set(normalizeQuestion(question), { question, answer });
  }
}
