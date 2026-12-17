# Mercado de auto-apply — pesquisa de 15/12/2026

**Legenda:** [V] = verificado em fonte; [E] = estimativa, ou fonte de concorrente.

## Precedentes

- **Sonara** [V]: encerrou em fev/2024 por falta de funding. A marca foi depois comprada pela BOLD.
- **Wonsulting** [V]: descontinuou o próprio auto-apply em ago/2025.
  - Motivo: "quantity without quality just means you get rejected faster".
- **LazyApply:** vivo, com cerca de 2,5/5 no Trustpilot.
  - Queixas: reembolso, erros, perguntas de triagem respondidas errado.
- **Simplify** [V]: 1M+ de usuários do Copilot (autofill). O núcleo do produto é gratuito.
- **Jobright** [V]: cerca de US$ 7,7M captados.
- **Preços** [E]:
  - AIApply, JobCopilot e LoopCV: US$ 10–60/mês, com créditos.
- **Brasil:** nenhum SaaS de auto-apply para Gupy encontrado.

## Resultados

- **Huntr** [V, com viés]: currículo adaptado tem 5,7% de entrevistas, contra 2,7–3,1% do genérico. Base: 1,39M de candidaturas.
- **Greenhouse** [V]: cerca de 254 candidatos por vaga, e +412% de candidaturas por recrutador ("doom loop").
- **Gupy:**
  - Os termos permitem suspender contas por uso indevido.
  - Nenhum relato público de candidato banido por automação.

## Riscos de hospedar multi-tenant

- **LGPD:** guardar CVs de terceiros torna você controlador. Exige base legal, encarregado e plano de incidente.
- **Bloqueio em massa:** bloqueio de IP/fingerprint da VPS derrubaria todos os usuários.
  - Mitigação: a ação acontece na extensão, no navegador do próprio usuário (IP residencial).
- **Chrome Web Store:** extensão que envia formulários em volume é alvo fácil de rejeição.
- **Custo real:** não é infraestrutura. É manutenção contra mudanças nos formulários dos ATS, mais suporte.

## Veredito da pesquisa

Como SaaS para dev solo: arriscado e de monetização fraca.

- O churn é alto por natureza: quem consegue a vaga cancela.
- O CAC é alto, num público desconfiado de "bots".

Como portfólio open source e post no LinkedIn: muito forte.

Caminho de menor risco:

1. Open source e self-hosted.
2. Cada usuário com a própria chave de IA.
3. Volume sempre com filtro de qualidade (nota mínima).
4. Hospedagem paga só depois de 10–20 pedidos reais.
