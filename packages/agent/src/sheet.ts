import { type Candidate, DEFAULT_SALARY_RULE } from "@radar/contracts";
import { normalizeQuestion } from "@radar/core";

export const UNKNOWN_ANSWER = "não sei, use ask_user";

const yn = (b: boolean) => (b ? "Sim" : "Não");

/** Procura a resposta na ficha do candidato por palavras da pergunta. Nunca inventa. */
export function lookupInSheet(question: string, c?: Candidate): string | undefined {
  if (!c) return undefined;
  const q = ` ${normalizeQuestion(question)} `;
  const has = (...words: string[]) => words.some((w) => q.includes(` ${w} `));
  const text = (v: string | undefined) => (v?.trim() ? v : undefined);

  // Documentos e senhas nunca vêm da ficha.
  if (has("cpf", "rg", "senha", "password", "nascimento")) return undefined;

  if (has("salario", "salarial", "pretensao", "pretensoes", "remuneracao", "salary")) {
    const s = c.salary;
    if (!s) return undefined;
    const rows: Array<[string, number | undefined]> = [
      ["CLT remoto", s.cltRemote],
      ["PJ", s.pj],
      ["híbrido", s.hybrid],
      ["presencial em capital", s.onsiteCapital],
      ["fora da especialidade", s.outsideSpecialty],
    ];
    const txt = rows.filter(([, v]) => v !== undefined).map(([k, v]) => `${k}: ${v}`);
    if (!txt.length) return undefined;
    return `${txt.join("; ")}. ${c.salaryRule ?? DEFAULT_SALARY_RULE}`;
  }
  if (has("cnpj", "empresa aberta", "pessoa juridica", "mei")) {
    return c.hasCompany === undefined ? undefined : yn(c.hasCompany);
  }
  if (has("ingles", "english")) return c.englishLevel;
  if (has("espanhol", "spanish")) return c.spanishLevel;
  if (has("mudar", "mudanca", "relocation", "relocacao", "residir")) {
    if (c.relocation === undefined) return undefined;
    return [yn(c.relocation), text(c.relocationNotes)].filter(Boolean).join(". ");
  }
  if (has("anos de experiencia", "tempo de experiencia", "years of experience"))
    return c.yearsExperience === undefined ? undefined : String(c.yearsExperience);
  if (has("aviso previo", "disponibilidade para inicio", "quando pode comecar", "notice"))
    return text(c.noticePeriod);
  if (has("e mail", "email")) return text(c.email);
  if (has("telefone", "celular", "whatsapp", "phone")) return text(c.phone);
  if (has("linkedin")) return text(c.linkedin);
  if (has("github")) return text(c.github);
  if (has("portfolio", "site pessoal", "website")) return text(c.portfolio);
  if (has("resumo", "sobre voce", "fale sobre", "apresente")) return text(c.summary);
  if (has("nome completo", "seu nome", "full name", "nome")) return text(c.fullName);
  if (has("cidade", "city")) return text(c.city);
  if (has("estado", "uf", "state")) return text(c.state);
  return undefined;
}
