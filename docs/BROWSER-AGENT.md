# Agente de navegador v2 — mais leve, multitarefa e com painel próprio

Base: pesquisa sobre Claude in Chrome, nanobrowser, browser-use, Stagehand, Playwright MCP e Atlas (dez/2026).

## Princípios

1. **Árvore de elementos com refs, não screenshot.** Snapshot enxuto (interativos e visíveis) + `find` para buscar sem reenviar tudo.
2. **Menos turnos de LLM.** Várias ações por turno, interrompidas se a URL mudar; snapshot por _diff_ depois do primeiro.
3. **Uma tarefa = um agente = um grupo de abas.** Contexto, lock de abas e perguntas próprios. Até 3 tarefas em paralelo.
4. **Papéis por modelo.** Planejador (modelo grande, 1 chamada) escreve os passos; executor (configurável) navega.
5. **Memória por site.** Notas curtas por domínio ("na Gupy, 'Continuar' fica no rodapé") salvas pelo agente e injetadas quando ele volta ao site.
6. **Detector de loop.** Mesma ação 3x sem mudança de página → aviso; persistiu → encerra com explicação.
7. **Segurança em camadas.** Texto de página sempre dentro de `<dados_nao_confiaveis>`; botão final só com envio automático liberado (trava no agente **e** na extensão, ver "Modo volume"); salvar/publicar continuam proibidos; URLs só http(s) públicas; CAPTCHA/bloqueio → para e chama o humano; perfil separado de navegador recomendado.
8. **Supervisão visível.** Antes de agir, a extensão destaca o elemento (contorno teal + rótulo do passo) e mostra o selo "Radar agindo" na aba; painel lateral com passo atual e botão Parar.

## Modo volume (15/12/2026)

Princípio de produto: **volume com portão de qualidade, respeito aos sites e humano nos bloqueios**. Substitui o antigo "humano sempre envia"
(superado em 15/12/2026: a revisão manual de cada candidatura virou o gargalo; a qualidade agora vem da nota da vaga). Sem LinkedIn/Indeed e sem stealth.

`Profile.autoSubmit.mode`: `"off"` (padrão) | `"por-site"` (comportamento anterior: sites ligados um a um, depois de 3 candidaturas revisadas por você) | `"volume"`.

No modo `volume`:

- Todo ATS elegível (`gupy.io`, `inhire.app`, `solides.com.br`, `greenhouse.io`, `lever.co`, `ashbyhq.com`, `workable.com`) vale, sem exigir revisões.
  LinkedIn, Indeed e Catho continuam bloqueados no agente, no servidor e na extensão.
- Portão por vaga: `score >= minScore` (padrão 60) **e** sem "Parecida com candidatura já registrada" nas notas **e** status `nova` ou `interesse`.
  Vaga que não está salva no Radar nunca é enviada (não há nota).
- Limite diário `dailyLimit` (padrão 30, máximo 100) com reserva atômica.
- Continuam valendo: campos obrigatórios preenchidos, snapshot de até 60 s com a mesma URL, botão final verificado no agente e conferido de novo na extensão
  (que repassa a URL da aba para o servidor reaplicar o portão de nota).
- Vagas enviadas assim ficam `enviada` com `statusBy: "auto"`.
- CAPTCHA, login ou bloqueio: o agente para e chama o humano, sem tentar contornar.

### Fila de candidaturas (`apply-queue`)

| Método | Rota                    | Descrição                                                                                           |
| ------ | ----------------------- | --------------------------------------------------------------------------------------------------- |
| POST   | `/api/apply-queue`      | `{minScore?, max?, sources?}` inicia; 409 se já houver fila ou se a extensão estiver offline        |
| GET    | `/api/apply-queue`      | `{state, reason, total, done, submitted, awaitingReview, failed, items[]}` com o resultado por vaga |
| POST   | `/api/apply-queue/stop` | para a fila (cancela as pendentes e as tarefas em andamento)                                        |

Escolhe vagas `nova` que passam no portão, em ATS elegíveis e com URL válida, da maior nota para a menor, até `max` (padrão 10, teto 100).
Cada vaga vira uma tarefa do `RunManager` (aba e grupo de abas próprios), respeitando `RADAR_MAX_RUNS` (3 em paralelo). A tarefa abre a vaga, lê a descrição,
preenche com a ficha, escreve a apresentação e escolhe habilidades, e envia se o modo volume permitir; senão chama `request_human_review`.
Um `BlockedError` (CAPTCHA) **pausa a fila inteira** (estado `paused`, motivo no log e em `reason`). Ao terminar, o limite diário esgotado também encerra a fila.
Portal: painel "Aplicar em lote" na página Agente. Painel lateral: linha compacta de progresso.

### Apresentação e habilidades

O prompt manda: em "Apresente-se", "conte sobre você" ou carta de apresentação, **sempre** escrever um texto direcionado e verdadeiro de 600 a 1000 caracteres,
ligando a ficha aos requisitos da vaga (lendo antes a descrição); em seletores de skills, escolher as mais relevantes que existam na ficha ou no resumo, até o limite permitido.
Nunca inventar experiência.

### Melhorias da primeira rodada real

- **URL estável:** depois de um clique que navega (e de `open_tab`/`navigate`), o agente consulta `listTabs` e espera a URL ficar parada por ~1,5 s (teto de 8 s) antes do
  próximo snapshot. Evita falso "precisa de login" em cadeias de redirecionamento (ex.: Gupy `candidates/auth`).
- **`lookup_answer`:** a comparação aproximada ignora stopwords, o nome da empresa da vaga, trechos entre aspas e nomes em CAIXA ALTA; limiar de similaridade 0,7.
  "Você trabalha na empresa EMPRESA CONFIDENCIAL?" casa com "Você trabalha atualmente nesta empresa?".
- **Ritmo:** sem atraso artificial em formulários pequenos. Em formulários com mais de 15 campos, pausa de 300 a 700 ms entre preenchimentos.
  Configurável por `RADAR_PACING_FIELDS`, `RADAR_PACING_MIN_MS` e `RADAR_PACING_MAX_MS` (0 desliga).
- **Cursor:** `BrowserDriver.setCursor({animate})` (RPC `setCursor` na extensão). A fila desliga a animação enquanto roda e religa no fim; ela nunca liga um cursor que o usuário desligou.

## API de tarefas (servidor)

| Método | Rota                         | Descrição                                                                                                   |
| ------ | ---------------------------- | ----------------------------------------------------------------------------------------------------------- |
| POST   | `/api/agent/runs`            | `{task}` → `{id}`; 429 se já houver 3 rodando                                                               |
| GET    | `/api/agent/runs`            | lista (ativas primeiro): `{id, task, status, startedAt, finishedAt, steps, usage, question, summary, tabs}` |
| GET    | `/api/agent/runs/:id`        | detalhe + últimos eventos                                                                                   |
| POST   | `/api/agent/runs/:id/answer` | `{questionId, answer, remember?}`                                                                           |
| POST   | `/api/agent/runs/:id/stop`   | cancela                                                                                                     |
| GET    | `/api/agent/runs/:id/stream` | SSE `event: step` com `{runId, step, kind, text, tokens?}`                                                  |

Rotas antigas `/api/agent/run|status|answer|stop` continuam funcionando apontando para a tarefa mais recente.

## Ficha e memória de respostas

`Profile.candidate` vira o bloco "Ficha do candidato" no prefixo estável do prompt (antes do texto da tarefa).
`lookup_answer {question}` consulta a memória persistente (exata normalizada, depois Jaccard ≥ 0,7 sem stopwords nem o nome da empresa) e a ficha;
sem resposta devolve "não sei, use ask_user".

## Identidade visual (painel lateral) — amorim-co.de

Grafite `#121722`, superfície `#1a2130`, borda `#2a3242`, texto `#f7f8f5`, secundário `#a9b1be`, teal `#00c9ae`,
ciano `#5fe3cf`, lavanda `#c3ccd8`, pêssego `#f0c9a0`. Inter (texto) + JetBrains Mono (kickers, prompt `> _`).
Raio 6px botões, 12px cards. Transição 180ms `cubic-bezier(0.16,1,0.3,1)`. Motivo HUD/terminal: grade sutil,
linha de scan teal, caret piscando. Marca: monograma "M" com chevron teal `>`.
