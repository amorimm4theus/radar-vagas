export interface PromptDef {
  name: string;
  description: string;
  arguments?: { name: string; description: string; required: boolean }[];
  build(args: Record<string, string>): string;
}

export const PROMPTS: PromptDef[] = [
  {
    name: "rotina_diaria",
    description: "Rotina diária: status, coleta, triagem das melhores vagas novas.",
    build: () =>
      [
        "Execute a rotina diária de busca de vagas:",
        "1. radar_status para checar portal, agente e extensão.",
        "2. ver_perfil e coletar com as keywords do perfil (se uma fonte vier BLOQUEADA, avise e não repita).",
        "3. buscar_vagas sort=score status=[nova] limit=20.",
        "4. Resuma as 10 melhores com o motivo do encaixe no perfil (use ver_vaga se precisar).",
        "5. Sugira em quais candidatar-se e quais descartar; só mude status com mudar_status após minha confirmação.",
      ].join("\n"),
  },
  {
    name: "preparar_candidatura",
    description: "Prepara respostas para uma candidatura, sem enviar nada.",
    arguments: [{ name: "id", description: "id da vaga", required: true }],
    build: ({ id }) =>
      [
        `Prepare a candidatura da vaga ${id}:`,
        "1. ver_vaga para ler a descrição e ver_perfil para meus dados.",
        "2. Liste os requisitos e marque os que eu atendo ou não.",
        "3. Redija respostas e uma mensagem de apresentação curta.",
        "NUNCA envie a candidatura nem clique em enviar: apresente o rascunho para minha revisão.",
      ].join("\n"),
  },
];
