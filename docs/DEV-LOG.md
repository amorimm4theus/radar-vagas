# Registro de desenvolvimento

Cada parte foi construída num worktree próprio (`feat/*`), revisada por um verificador independente
(sem acesso ao raciocínio de quem construiu) e só então mesclada na `main`.

| Parte              | Testes   | Achados do verificador corrigidos                                                                                                                                                                                 |
| ------------------ | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| storage + servidor | 43       | corrida no guard de coleta; DNS rebinding (checagem de Host); importação lia qualquer arquivo e ecoava erro; SSE quebrava com cliente morto; `collectedAt` sobrescrito; filtro booleano com chave ausente         |
| modo IA            | 44       | garantia dura de "nunca enviar" no `click`; URLs só http(s) públicas; compactação no modo JSON; `tool_call_id` sem resposta; exceção na proteção de supply-chain removida (versão fixada); cache por hash com LRU |
| coletores          | 62       | página de desafio em 5xx era repetida; `pace()` não atômico; paginação sem parada; um item inválido derrubava a fonte; 404 silencioso; UF ausente nas ATS; janela de 6h da Remotive persistível                   |
| extensão + ponte   | 61 + e2e | frame `null` derrubava o servidor; vazamento de campos sensíveis (cartão, OTP, CPF); corrida de conexão; chamadas penduradas; debugger sem mutex/timeout; refs sem versão; `click` em Enviar; esquemas de URL     |
| portal             | 26       | exceções de supply-chain removidas; dados de exemplo fictícios; divisão de código por rota; histórico de coleta com fontes bloqueadas                                                                             |

Integração (main): a coleta passou a ignorar vagas já salvas com outro id (achado no teste ponta a ponta:
uma vaga importada voltava como "nova").

Teste ponta a ponta (15/12/2026): 224 vagas importadas do mutirão; coleta com `node`, `laravel`, `full stack`
trouxe 103 vagas (Gupy 40, Himalayas 40, Remotive 12, GitHub 11), 7 já conhecidas ignoradas.

## 15/12/2026 (madrugada) — MCP e agente v2

| Parte            | Achados do verificador corrigidos                                                                                                                                                                                                                                         |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MCP (`apps/mcp`) | coleta passava do timeout do cliente; texto de vaga/página sem marcação de dado não confiável; `RADAR_URL` aceitava host externo; schemas marcavam campos com default como obrigatórios; `.mcp.json` com caminho fixo; `mudar_status` para enviada/oferta sem confirmação |
| Trava de envio   | passou a cobrir aplicar, candidatura simplificada, salvar, publicar, done/finish e botões sem nome (agente **e** extensão)                                                                                                                                                |
| Agente v2        | escape de `<dados_nao_confiaveis>` burlável por aninhamento; URL do cabeçalho fora da moldura; detector de loop burlável com `find`; `listTabs` sem try/catch; destaque sem timeout; diff colapsava elementos repetidos                                                   |
| Orquestrador     | nota por site sem limite de tamanho; abas deduzidas por regex (trocado por proxy do driver por tarefa); parada não liberava a vaga se a ferramenta travasse; tabela de histórico sem poda                                                                                 |
| Painel lateral   | **exclusão do overlay falsificável pela página** (passou para shadow root fechado, por identidade); URL do servidor aceitava host externo; token visível                                                                                                                  |
| Portal           | status de pergunta só atualizava no polling; chave da linha do tempo                                                                                                                                                                                                      |

Teste real com a API da Anthropic (modo compatível OpenAI): a tarefa funcionou, mas revelou dois bugs
corrigidos em seguida — o planejador não conhecia as ferramentas, e uma resposta final em texto era
registrada como "erro".

## Postura sobre "não ser detectado como bot"

O Radar não implementa evasão de detecção (fingerprint falso, ocultar automação, resolver CAPTCHA).
O que ele faz — e é o que o torna seguro de usar — é agir **no navegador real da pessoa, com a sessão dela,
no ritmo de uma pessoa, uma aba por vez por tarefa, com o humano revisando e clicando em Enviar**.
Quando um site bloqueia ou pede verificação, ele para e devolve o controle. Isso é uma escolha de produto:
ferramentas de auto-apply em massa são as que geram banimento de conta.

## 15/12/2026 (madrugada, autônomo) — nível produto

- Extensão 0.2.0:
  - `debugger` opcional, com alternativa por content script;
  - primeiros passos guiados, atalho Alt+Shift+R, ícones PNG;
  - estados vazio e de erro, acessibilidade, material para a loja.
- Nota explicável ("por que essa nota") no domínio, no portal, no relatório e no MCP; recalculada ao mudar o perfil.
- Notas por site semeadas com o aprendizado do mutirão (Gupy, InHire, Sólides, Catho, LinkedIn, Trampos), com herança de domínio-pai.
- Backup e restauração (sem segredos), página Dados e `docs/privacidade.html`.
- Planejador (Opus) separado do executor (Sonnet) e da extração (Haiku).
- Incidente: a regra `data/` do `.gitignore` escondeu `apps/web/src/features/data`. Corrigida para `/data/` e página recriada.
- Testes: 353 passando. Tipos e lint sem erros.

## 15/12/2026 — correção: `debugger` não pode ser opcional

A documentação do Chrome lista `debugger` entre as permissões que **não podem** ir em `optional_permissions`.
O modo avançado opcional nunca funcionava; os testes headless não pegavam porque não exibem o prompt.
Decisão: digitação real (CDP) é o padrão; content script só como plano B quando o attach falha.
Junto veio o cursor animado (seta teal com rótulo, ondinha no clique, caret ao digitar), no shadow root fechado.
