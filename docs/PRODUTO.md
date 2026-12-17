# Radar de Vagas como produto — análise (15/12/2026)

## Tese

Copiloto de busca de vagas **local-first, código aberto e com o seu próprio modelo de IA (BYO-LLM)**.
Ele faz o trabalho chato (achar, filtrar, ler, preencher) e, **se você ligar o modo volume, envia as candidaturas compatíveis por você**, com portão de nota e limite diário.

> **Princípio atualizado em 15/12/2026.** O princípio anterior, "humano sempre envia" (o Radar nunca envia por você), está **superado**.
> Motivo: o dono do produto decidiu que a automação deve cobrir o maior número possível de vagas **compatíveis**. A revisão humana de cada
> candidatura virou o gargalo (no mutirão, o tempo foi todo gasto em formulários repetidos) e a qualidade passa a ser garantida por um portão
> de nota, não por um clique manual. O "humano sempre envia" continua valendo como padrão (modo desligado) e no modo por site.

## Por que esse posicionamento

- **Concorrentes:** Simplify, LazyApply, Huntr, Teal e Jobright cobram de US$ 30 a 40/mês. Os de auto-apply em massa geram
  reclamação de candidaturas genéricas e de **banimento de conta**: o próprio criador do AIHawk teve a conta restringida.
- **Dados de conversão:** em uma análise de 1,39 milhão de candidaturas (Huntr, 2º tri de 2025), a candidatura personalizada converteu 5,75% em entrevista
  e a genérica 2,68%. No nosso mutirão, a Gupy converteu cerca de 17% e o LinkedIn cerca de 3%.
- **Brasil:** não há um copiloto assistivo local-first dominante. A HiGen (2025) vai pelo caminho do auto-apply.

## Regras de produto

1. ~~Nunca envia, salva nem publica~~ (**superada em 15/12/2026**, ver acima). Agora: por padrão o agente não envia; com o modo **volume** ligado ele envia sozinho,
   somente se **todas** as condições valerem: ATS da lista conhecida, nota da vaga ≥ nota mínima (padrão 60), vaga nova ou com interesse, sem aviso
   de "Parecida com candidatura já registrada", campos obrigatórios preenchidos, snapshot recente com a mesma URL e limite diário (padrão 30, teto 100).
   A trava do botão final existe no agente **e** na extensão, e a extensão confere de novo com o servidor.
2. Volume com portão de qualidade: o que não passa na nota vai para revisão humana, nunca é enviado em massa. Cada candidatura leva uma apresentação
   direcionada à vaga, sem inventar experiência.
3. Nada de evasão de detecção. O Radar usa o navegador real, no ritmo humano, e para diante de bloqueio ou CAPTCHA.
4. LinkedIn e Indeed ficam só em leitura assistida e rastreio, sem automação de envio (nem no modo volume). Só os ATS da lista conhecida entram.
5. Resposta de LLM vira só ações validadas (JSON). Código vindo do modelo nunca é executado (regra da Chrome Web Store sobre código remoto).
6. Por padrão, a chave de IA é do próprio usuário (BYOK), e a política de privacidade diz para onde vai o texto (LGPD).

## Riscos e mitigação

| Risco                                                     | Mitigação                                                                                                                                                              |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Revisão da Chrome Web Store (`debugger` gera aviso forte) | `debugger` é obrigatório (o Chrome não permite que seja opcional); justificativa clara na loja, anexado só durante cada ação; alternativa por content script se falhar |
| LGPD (currículo é dado pessoal)                           | Local-first, sem nuvem no MVP, política clara; consultar advogado antes de oferecer sync                                                                               |
| Termos do LinkedIn                                        | Sem automação no LinkedIn; avisos no README e no painel                                                                                                                |
| Candidaturas em massa de baixa qualidade e bloqueio       | Portão de nota, limite diário, no máximo 3 abas em paralelo, pausa entre campos em formulários grandes e parada total da fila em CAPTCHA ou bloqueio, sem evasão       |

## Monetização (hipóteses a validar)

- **Núcleo aberto gratuito:** portal, coletores, extensão e agente BYOK.
- **Primeiro plano pago:** backup e sync cifrados, R$ 15 a 25/mês.
- **Créditos de IA** para quem não tem chave.
- **Plano para mentores e coaches de carreira** (vários candidatos), R$ 99 a 199/mês, depois de validar.

## Lançamento

TabNews ("construí um copiloto de vagas que candidata por você, só nas vagas que combinam"), demo em GIF no LinkedIn, comunidades de devs,
Show HN e Product Hunt em inglês. Métrica pública: "candidaturas enviadas com nota mínima e apresentação direcionada".

## Roadmap do MVP

1. ~~`debugger` opcional~~ — inviável: o Chrome não aceita `debugger` em `optional_permissions`. Digitação real virou padrão.
2. Onboarding no painel: servidor → pareamento → IA → perfil.
3. Nota explicável: mostrar por que a vaga combina.
4. Atalho de teclado, ícones PNG, versão sincronizada e material para a loja.
5. Página de privacidade pública.
6. Backup e exportação dos dados (JSON) antes de pensar em sync.
