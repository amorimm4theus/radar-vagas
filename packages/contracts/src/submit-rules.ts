/**
 * Regras de botão do envio de candidatura, fonte única do agente e da extensão.
 * Sem dependências. Os domínios elegíveis/proibidos ficam em `auto-submit.ts`.
 */
import { AUTO_SUBMIT_ATS, hostMatches, hostOf } from "./auto-submit.js";

/** Rótulos de envio final/irreversível: sempre do humano. */
export const SUBMIT =
  /\b(enviar|submit|candidat(ar|e-se|ura simplificada)|aplicar|apply|finalizar|finish|done|concluir|confirmar|send|salvar|save|publicar|publish|postar|post)\b/i;

/** "Candidatar-se"/"Apply" que só abre o formulário (em ATS conhecido). */
const ENTRY_BUTTON =
  /^\s*(candidatar(-se)?|candidate-se|quero me candidatar|apply( now| for this job)?)\s*$/i;

/** Botões intermediários por site (na Sólides "Salvar e continuar" ENVIA, então não entra aqui). */
const STEP_BUTTONS: ReadonlyArray<readonly [domain: string, label: RegExp]> = [
  ["gupy.io", /^\s*(salvar e continuar|salvar e avançar|continuar|avançar|próxim[ao])\s*$/i],
];

/** Botão que só avança (entrada do ATS ou etapa do site). `hostOrUrl` vazio ou inválido: false. */
export function isEntryButton(label: string, hostOrUrl: string | undefined): boolean {
  const host = hostOrUrl ? hostOf(hostOrUrl) : "";
  if (!host) return false;
  if (ENTRY_BUTTON.test(label) && AUTO_SUBMIT_ATS.some((d) => hostMatches(host, d))) return true;
  return STEP_BUTTONS.some(([d, re]) => hostMatches(host, d) && re.test(label));
}

/**
 * O clique enviaria a candidatura? Botão de entrada/etapa nunca. `unnamedIsFinal`: controle de
 * envio sem nome visível conta como final, pois não dá para saber o que faz.
 */
export function isFinalSubmit(
  label: string,
  hostOrUrl: string | undefined,
  unnamedIsFinal = false,
): boolean {
  const text = label.trim();
  if (isEntryButton(text, hostOrUrl)) return false;
  return SUBMIT.test(text) || (unnamedIsFinal && !text);
}
