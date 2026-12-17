export type StepState = "ok" | "pending" | "loading";

export interface OnboardingStep {
  id: "server" | "pairing" | "ai" | "profile";
  label: string;
  state: StepState;
  hint: string;
  href?: string;
}

export interface OnboardingInput {
  /** null = ainda checando */
  online: boolean | null;
  paired: boolean;
  /** null = ainda não carregou ou servidor fora do ar */
  agent: { configured: boolean; model: string | null } | null;
  profile: { homeCity?: unknown; skills?: unknown } | null;
  base: string;
}

export const profileReady = (p: OnboardingInput["profile"]): boolean =>
  !!p &&
  typeof p.homeCity === "string" &&
  p.homeCity.trim() !== "" &&
  Array.isArray(p.skills) &&
  p.skills.length > 0;

export function buildOnboarding(i: OnboardingInput): OnboardingStep[] {
  const checking = i.online === null;
  const up = i.online === true;
  const dependent = (ok: boolean, loaded: boolean): StepState =>
    checking ? "loading" : !up ? "pending" : ok ? "ok" : loaded ? "pending" : "loading";
  return [
    {
      id: "server",
      label: "Servidor local acessível",
      state: checking ? "loading" : up ? "ok" : "pending",
      hint: `Inicie o Radar de Vagas (${i.base}) e este passo fica verde sozinho.`,
    },
    {
      id: "pairing",
      label: "Extensão pareada",
      state: i.paired ? "ok" : "pending",
      hint: "Copie o token no portal e cole em Conexão, no fim do painel.",
      href: `${i.base}/agente`,
    },
    {
      id: "ai",
      label:
        i.agent?.configured && i.agent.model
          ? `IA configurada (${i.agent.model})`
          : "IA configurada",
      state: dependent(!!i.agent?.configured, i.agent !== null),
      hint: "Configure a chave e o modelo da IA nas configurações do agente.",
      href: `${i.base}/agente`,
    },
    {
      id: "profile",
      label: "Perfil preenchido",
      state: dependent(profileReady(i.profile), i.profile !== null),
      hint: "Informe sua cidade e suas habilidades para a nota das vagas fazer sentido.",
      href: `${i.base}/perfil`,
    },
  ];
}

export const onboardingDone = (steps: OnboardingStep[]): boolean =>
  steps.every((s) => s.state === "ok");
