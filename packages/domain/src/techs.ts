const TECHS: ReadonlyArray<readonly [string, RegExp]> = [
  ["Node.js", /\bnode(\.?js)?\b/i],
  ["TypeScript", /\btypescript\b/i],
  ["React Native", /react[\s-]?native/i],
  ["React", /\breact(\.?js)?\b(?![\s-]?native)/i],
  ["Next.js", /\bnext\.?js\b/i],
  ["NestJS", /\bnest\.?js\b/i],
  ["PHP", /\bphp\b/i],
  ["Laravel", /\blaravel\b/i],
  ["Vue", /\bvue(\.?js)?\b/i],
  ["Angular", /\bangular\b/i],
  ["JavaScript", /\bjavascript\b/i],
  ["Java", /\bjava\b(?!\s*script)/i],
  [".NET / C#", /\.net\b|\bc#/i],
  ["Python", /\bpython\b/i],
  ["Go", /\bgolang\b/i],
  ["Flutter", /\bflutter\b/i],
  ["Kotlin/Swift", /\bkotlin\b|\bswift\b/i],
  [
    "IA / LLM",
    /\bllms?\b|intelig[eê]ncia artificial|\bgenai\b|\bia generativa|\bagentes? de ia|\bai engineer|\brag\b|openai/i,
  ],
  ["AWS", /\baws\b/i],
  ["Docker", /\bdocker\b/i],
  ["Kubernetes", /kubernetes|\bk8s\b/i],
  ["SQL", /\bsql\b|postgres|mysql/i],
];

export const KNOWN_TECHS = TECHS.map(([name]) => name);

export function extractTechs(...texts: Array<string | null | undefined>): string[] {
  const t = texts.filter(Boolean).join("\n");
  return TECHS.filter(([, rx]) => rx.test(t)).map(([name]) => name);
}
