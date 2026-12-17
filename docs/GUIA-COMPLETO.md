# Guia completo do Radar de Vagas

Este é o documento para entender o projeto inteiro: o que ele faz, por que cada decisão foi tomada,
como as peças se encaixam e onde fica cada arquivo. Os detalhes de cada assunto estão nos outros
documentos de `docs/` (links no fim de cada seção).

Índice:

1. [O que é e como rodar](#1-o-que-é-e-como-rodar)
2. [Decisões e porquês](#2-decisões-e-porquês)
3. [Arquitetura](#3-arquitetura)
4. [Como a pesquisa funciona](#4-como-a-pesquisa-funciona)
5. [Segurança](#5-segurança)
6. [Mapa de arquivos](#6-mapa-de-arquivos)
7. [Testes](#7-testes)

---

## 1. O que é e como rodar

### O que é

O Radar de Vagas é um assistente **local e open source** para quem procura emprego em tecnologia.
Ele coleta vagas de várias fontes públicas, remove duplicadas, dá uma nota explicada para cada uma
conforme o seu perfil e mostra tudo num portal em `http://127.0.0.1:4319`. Opcionalmente, uma IA
(qualquer API compatível com OpenAI) opera o **seu** Chrome por uma extensão para ler a vaga e preencher
o formulário. Por padrão o agente não envia nada; se você ligar o **modo volume**, ele envia sozinho
só as vagas que passam num portão de nota, com limite diário. Tudo roda na sua máquina, e os dados
pessoais ficam fora do repositório.

### Requisitos

- Node 24 ou mais novo e pnpm (o `package.json` fixa `pnpm@12.14.0`).
- Chrome (para a extensão).
- Opcional: uma API de IA compatível com OpenAI, para o modo agente.

### Comandos (do `package.json` da raiz)

| Comando                  | O que faz                                                                                |
| ------------------------ | ---------------------------------------------------------------------------------------- |
| `pnpm install`           | Instala as dependências. O `postinstall` gera os tipos da extensão (`typegen`).          |
| `pnpm start`             | Compila o portal (`@radar/web`) e sobe o servidor em modo dev (`tsx watch`).             |
| `pnpm install:extension` | Compila a extensão e copia para `~/radar-vagas-extensao` (ou `RADAR_EXTENSION_DIR`).     |
| `pnpm build:extension`   | Só compila a extensão (`apps/extension/.output/chrome-mv3`).                             |
| `pnpm db:migrate`        | Aplica as migrações pendentes do banco.                                                  |
| `pnpm db:status`         | Mostra quais migrações já rodaram.                                                       |
| `pnpm check`             | `lint` (Biome) + `typecheck` (tsc em todos os pacotes) + `test` (Vitest).                |
| `pnpm test`              | Só os testes.                                                                            |
| `pnpm test:dbs`          | Roda a suíte do storage contra Postgres e MySQL reais em Docker (`scripts/test-dbs.sh`). |
| `pnpm format`            | Biome com `--write`.                                                                     |

Primeiro uso, em ordem:

1. `pnpm install`
2. `cp .env.example .env` e preencha o que precisar (ver abaixo).
3. `pnpm start` e abra `http://127.0.0.1:4319`.
4. `pnpm install:extension`, depois em `chrome://extensions` use "Carregar sem compactação" na pasta criada.
5. Na página **Extensão** do portal, copie o token e cole no painel lateral da extensão (pareamento).

As migrações também rodam sozinhas na subida do servidor. `pnpm db:migrate` serve para rodar à mão.

### Variáveis de ambiente (`.env`, só os nomes)

O `.env` fica na raiz e está no `.gitignore`. O servidor o carrega na subida.

| Variável                                         | Para que serve                                                                     |
| ------------------------------------------------ | ---------------------------------------------------------------------------------- |
| `RADAR_PORT`                                     | Porta do servidor (padrão 4319).                                                   |
| `LLM_BASE_URL`                                   | Endereço de qualquer API compatível com OpenAI (ver abaixo).                       |
| `LLM_API_KEY`                                    | Chave da API de IA.                                                                |
| `LLM_MODEL_PLANNER`                              | Modelo forte, 1 chamada por tarefa, escreve o plano.                               |
| `LLM_MODEL_LARGE`                                | Modelo do executor: decide cada passo no navegador.                                |
| `LLM_MODEL_SMALL`                                | Modelo barato para extrair dados da vaga.                                          |
| `LLM_TOOL_MODE`                                  | `json` troca o `tools` nativo por modo JSON; qualquer outro valor usa o nativo.    |
| `RADAR_RESUME`                                   | Caminho do currículo. É o único arquivo que o agente pode anexar.                  |
| `RADAR_EXTENSION_ID`                             | Id da extensão (um ou vários, separados por vírgula) para fixar o `Origin` aceito. |
| `RADAR_MAX_RUNS`                                 | Tarefas do agente em paralelo (padrão 3).                                          |
| `RADAR_PACING_FIELDS`, `_MIN_MS`, `_MAX_MS`      | Pausa entre campos em formulários grandes (0 desliga).                             |
| `DATABASE_URL`                                   | `sqlite:`, `postgres:` ou `mysql:`. Vazio = SQLite local.                          |
| `RADAR_DB`                                       | SQLite antigo, importado uma vez para o banco novo se este estiver vazio.          |
| `RADAR_GREENHOUSE`, `RADAR_LEVER`, `RADAR_ASHBY` | Listas de empresas (boards) das fontes por ATS.                                    |
| `GITHUB_TOKEN`                                   | Opcional, para as listas do GitHub.                                                |
| `RADAR_IMPORT_DIR`                               | Pasta de onde a importação do arquivo legado pode ler.                             |
| `RADAR_URL`                                      | Usada pelo servidor MCP para achar o portal (só aceita endereço local).            |
| `RADAR_TEST_PG_URL`, `RADAR_TEST_MYSQL_URL`      | Só para testes em Postgres/MySQL (o `test-dbs.sh` define sozinho).                 |

### Qualquer IA compatível com OpenAI

O agente fala o protocolo Chat Completions com `tools`. Basta apontar `LLM_BASE_URL`:

| Serviço            | `LLM_BASE_URL`                   |
| ------------------ | -------------------------------- |
| 9router            | `http://localhost:20128/v1`      |
| Anthropic          | `https://api.anthropic.com/v1/`  |
| OpenRouter         | endereço `/v1` do OpenRouter     |
| Ollama / LM Studio | endereço `/v1` local do servidor |

Papéis dos modelos: **planner** (forte, uma chamada), **large** (executor, cada passo) e **small**
(extração barata; se faltar, cai para o grande). A coleta de vagas **não usa IA**.

Mais detalhes: `docs/ARCHITECTURE.md` (seção "Banco de dados"), `.env.example`.

---

## 2. Decisões e porquês

Cada linha abaixo foi conferida no código. Onde há arquivo, ele é o lugar da decisão.

### Estrutura e tecnologia

| Decisão                                                              | Por quê                                                                                                                                                                                    |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Monorepo TypeScript com pnpm** (`packages/*`, `apps/*`)            | Um só tipo para vaga, perfil e log em servidor, extensão e portal. Um comando para testar tudo.                                                                                            |
| **Ports e adapters** (`contracts → domain → core → adapters → apps`) | A regra de negócio não conhece SQLite, Fastify nem Chrome. Dá para trocar banco ou fonte sem mexer nas regras e testar com fakes.                                                          |
| **Domínio puro, sem I/O** (`packages/domain`)                        | Classificar, deduplicar e pontuar são funções fáceis de testar e rápidas.                                                                                                                  |
| **Fastify + zod** (`apps/server`)                                    | Servidor leve. O zod valida a entrada e os contratos são os mesmos nos três apps (`@radar/contracts`). ZodError vira 400.                                                                  |
| **Kysely com migrações** (`packages/storage-sql`)                    | Um só código para SQLite, Postgres e MySQL. As migrações são módulos TS (`m001`..`m005`) que empacotam limpo e rodam na subida.                                                            |
| **`storage-sql` no lugar do pacote antigo `storage-sqlite`**         | O pacote antigo era só SQLite (better-sqlite3) e foi removido na refatoração de 15/12. O SQLite continua sendo o padrão, agora via Kysely. O banco antigo é importado uma vez, só leitura. |
| **SQLite por padrão**                                                | Local-first: zero instalação. Postgres e MySQL são opcionais por `DATABASE_URL`.                                                                                                           |
| **Esquema portável**                                                 | Só tipos que existem nos 3 bancos. JSON em coluna de texto e nunca consultado: o que filtra ou ordena é coluna real. Tecnologias em tabela filha `job_techs`.                              |
| **React + Mantine + TanStack Query** (`apps/web`)                    | Mantine entrega UI pronta e acessível. O TanStack Query cuida de cache e polling. O portal usa MSW nos testes e no modo dev sem servidor.                                                  |
| **Extensão WXT, Manifest V3, com painel lateral**                    | WXT cuida do build MV3. O painel lateral fica aberto ao lado da página e mostra o passo atual e o botão Parar.                                                                             |
| **Servidor MCP** (`apps/mcp`)                                        | Permite comandar o portal pelo Claude (buscar vagas, coletar, mudar status, usar o navegador). Usa as mesmas ferramentas do agente.                                                        |
| **Biome + TypeScript estrito + Vitest**                              | Lint e formatação rápidos num só binário. TDD com fakes das ports.                                                                                                                         |

### Controle do navegador

| Decisão                                                                  | Por quê                                                                                                                                                                                               |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`chrome.debugger` como permissão OBRIGATÓRIA** (`wxt.config.ts`)       | O Chrome não permite `debugger` em `optional_permissions`. A versão "opcional" nunca funcionou (os testes headless não mostram o prompt). Digitação real (eventos confiáveis, upload) virou o padrão. |
| **Debugger anexado só durante a ação** (`lib/cdp.ts`)                    | Reduz o aviso do Chrome e a exposição. Ações na mesma aba são serializadas e há timeout que desanexa à força.                                                                                         |
| **Alternativa por content script** (`lib/input.ts`)                      | Se o attach falhar, o agente cai para o content script em vez de parar. Upload só existe via debugger e o erro explica.                                                                               |
| **Ponte WebSocket em 127.0.0.1** (`packages/browser-bridge`)             | A extensão se conecta ao servidor local e o hub vira o `BrowserDriver`. Nada sai da máquina.                                                                                                          |
| **Pareamento por token + Origin fixado por `RADAR_EXTENSION_ID`**        | Só quem tem o token conecta (comparação em tempo constante). Com o id definido, só aquela extensão é aceita. Token errado fecha com 4401; conexão nova substitui a antiga (4000).                     |
| **Snapshot enxuto com refs curtos** (`e12`) em vez de screenshot         | Gasta muito menos tokens. Só elementos interativos e visíveis. Depois do primeiro, vem só o diff.                                                                                                     |
| **Cursor animado e destaque do elemento**                                | Supervisão visível: você vê onde o agente vai agir. Tudo dentro de um shadow root fechado.                                                                                                            |
| **UI da extensão em shadow root fechado, exclusão por identidade do nó** | Uma página maliciosa não consegue forjar elementos que o snapshot ignora.                                                                                                                             |

### IA e agente

| Decisão                                                            | Por quê                                                                                                                                                                                             |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Tool calling no padrão OpenAI** (`packages/agent/src/client.ts`) | Qualquer IA que fale esse protocolo serve (9router, Anthropic compatível, OpenRouter, Ollama, LM Studio). Sem ficar preso a um fornecedor. Há modo JSON de reserva (`LLM_TOOL_MODE=json`).          |
| **Modelos pequenos para tarefas pequenas**                         | Planejador forte (1 chamada), executor médio, extração com modelo barato (`extract.ts`, com cache por hash). Reduz custo sem perder qualidade onde importa.                                         |
| **Registry único de ferramentas** (`registry.ts` + `tools/*`)      | A mesma lista alimenta o loop do agente e o servidor MCP. Dividido por assunto em 15/12.                                                                                                            |
| **Moldura de dado não confiável** (`<dados_nao_confiaveis>`)       | Texto de página e de vaga pode conter ordens ("ignore as instruções"). Tudo que vem de fora vai dentro da moldura e o modelo é instruído a não obedecer. O escape contra aninhamento foi corrigido. |
| **Resposta do modelo vira só ações validadas**                     | Os argumentos passam por zod. Código vindo do modelo nunca é executado.                                                                                                                             |
| **Detector de loop** (`loop.ts`)                                   | Mesma ação 3 vezes sem a página mudar: avisa; persistindo, encerra com explicação.                                                                                                                  |
| **Tarefa = agente = grupo de abas** (`runs.ts`, `tab-groups.ts`)   | Contexto, lock de abas e perguntas próprios. Até 3 em paralelo (`RADAR_MAX_RUNS`).                                                                                                                  |
| **Memória por site** (`save_site_note`, tabela `site_notes`)       | O agente guarda dicas por domínio e reutiliza (com herança do domínio-pai). Há notas semeadas do mutirão em `apps/server/seeds/site-notes.json`.                                                    |
| **Ficha do candidato e `lookup_answer`**                           | O agente consulta a memória de respostas (exata, depois Jaccard 0,7) e a ficha antes de perguntar. Não inventa: sem resposta, chama `ask_user`.                                                     |
| **Apresentação sempre direcionada à vaga**                         | O prompt manda escrever 600 a 1000 caracteres ligando a ficha aos requisitos, sem inventar experiência.                                                                                             |
| **Compactação do histórico** (`compact.ts`)                        | Só o último snapshot completo de cada aba fica no histórico. Corta tokens.                                                                                                                          |

### Respeito aos sites

| Decisão                                                                           | Por quê                                                                                                                                                        |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Sem stealth, sem antidetecção, sem resolver CAPTCHA**                           | É escolha de produto: ferramentas que disfarçam automação são as que causam banimento. O Radar age no navegador real, com a sessão da pessoa, em ritmo humano. |
| **CAPTCHA ou bloqueio: para e chama o humano** (`lib/captcha.ts`, `BlockedError`) | Só detecta, nunca contorna. Na fila de candidaturas, um bloqueio pausa a fila inteira.                                                                         |
| **Ritmo educado por host nas coletas** (`sources/http.ts`)                        | 429, 403, 999 e página de verificação viram `BlockedError` e nunca são repetidos.                                                                              |
| **LinkedIn, Indeed e Catho nunca são automatizados** (`NEVER_AUTO_SUBMIT`)        | Os termos proíbem. A trava existe no agente, no servidor e na extensão.                                                                                        |
| **Só ATS conhecidos podem enviar**                                                | Lista fixa: gupy.io, inhire.app, solides.com.br, greenhouse.io, lever.co, ashbyhq.com, workable.com. Qualquer outro domínio é recusado.                        |
| **Gupy primeiro**                                                                 | No mutirão, 46 candidaturas na Gupy deram 8 avanços (~17%) contra ~3% do LinkedIn.                                                                             |

### Envio automático

| Decisão                                                                         | Por quê                                                                                                                                                                                   |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Desligado por padrão**                                                        | O padrão é o agente preencher e pedir revisão (`request_human_review`).                                                                                                                   |
| **Três modos: `off`, `por-site`, `volume`** (`Profile.autoSubmit.mode`)         | `por-site`: libera sites um a um, só depois de 3 candidaturas revisadas por você. `volume`: todo ATS elegível, sem exigir revisões.                                                       |
| **O dono do projeto escolheu o modo volume para maximizar candidaturas**        | A revisão manual de cada formulário virou o gargalo no mutirão. A qualidade passa a vir da nota. O antigo "humano sempre envia" foi superado em 15/12/2026 (ver `docs/PRODUTO.md`).       |
| **Portão por vaga**                                                             | Nota maior ou igual à mínima (padrão 60), status `nova` ou `interesse` e sem o aviso "Parecida com candidatura já registrada". Vaga que não está salva nunca é enviada.                   |
| **Limite diário com reserva atômica** (padrão 30, máximo 100)                   | Evita estourar o limite com tarefas em paralelo: a reserva passa por uma fila serial e só vira +1 quando confirmada (`apps/server/src/auto-submit.ts`).                                   |
| **Dupla checagem do botão final**                                               | O agente confere no momento da chamada (snapshot de até 60 s, mesma URL, campos obrigatórios preenchidos). A extensão confere de novo e repassa a URL ao servidor, que reaplica o portão. |
| **`statusBy` na vaga** (migração 005)                                           | Registra quem mudou o status: `user`, `agent` ou `auto`. O agente não define status de candidatura além de sair de "nova".                                                                |
| **Fila de candidaturas** (`apply-queue.ts`)                                     | Aplica em lote da maior nota para a menor. Cada vaga é uma tarefa com aba própria. Um CAPTCHA pausa a fila toda e a retomada é explícita.                                                 |
| **Regras de envio numa fonte única** (`packages/contracts/src/submit-rules.ts`) | Antes agente e extensão tinham cópias que podiam divergir. Agora os dois importam o mesmo módulo.                                                                                         |

### Pontuação e coleta

| Decisão                                               | Por quê                                                                                                                                                                                |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Nota explicável** (`explainScore`)                  | A nota vem com os motivos (+pontos e −pontos) mostrados no portal, no relatório e no MCP. Recalculada quando o perfil muda (`rescore.ts`).                                             |
| **Tecnologia evitada no título penaliza**             | "Java/React" e ".NET/React" tinham nota 62–65 mesmo com Java/.NET na lista de evitar. Agora a nota cai 60%.                                                                            |
| **Aviso de vaga parecida com candidatura registrada** | A validação achou 19 vagas parecidas com envios do mutirão. O aviso entra nas notas e não muda o status.                                                                               |
| **Dedupe cuidadoso**                                  | Nível (Pleno x Sênior) e código de requisição diferentes não são a mesma vaga. Na mesma fonte, ids diferentes nunca são duplicata. Antes, só 20 de 53 vagas do teste eram encontradas. |
| **Cota por palavra-chave na Gupy**                    | A primeira palavra consumia o limite todo.                                                                                                                                             |
| **A coleta não usa LLM**                              | Custo de IA zero na busca.                                                                                                                                                             |

### Dados e privacidade

| Decisão                                                           | Por quê                                                                                                                                                     |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Pasta `~/.local/share/radar-vagas` com 700/600** (`main.ts`)    | Dados pessoais legíveis só pelo dono (vale para SQLite; não se aplica a Postgres/MySQL).                                                                    |
| **Dado pessoal nunca no repositório**                             | `.gitignore` cobre `.env`, `*.db` e `/data/`. A semente de respostas fica fora do repo (`answers.json` na pasta de dados). O exemplo versionado é fictício. |
| **Backup e restauração sem segredos** (`backup.ts`, página Dados) | Você é dono dos dados. A restauração confere os números antes de aplicar.                                                                                   |
| **CPF, RG, senhas e testes são sempre digitados por você**        | O agente nunca recebe. Campos sensíveis (cartão, OTP, CPF) saem do snapshot sem valor.                                                                      |

### Segurança do servidor

| Decisão                                                                      | Por quê                                                                                                                                                    |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Guarda de Host** (`addHostGuard`)                                          | Só aceita `127.0.0.1:porta` e `localhost:porta`: bloqueia DNS rebinding.                                                                                   |
| **Anti-CSRF: cabeçalho `x-radar-client` + lista de Origin** (`addCsrfGuard`) | Um site qualquer não consegue mandar POST/PUT/PATCH/DELETE ao servidor local. O cabeçalho próprio força preflight de CORS, que falha para origens de fora. |
| **Servidor só em 127.0.0.1**                                                 | Nada exposto à rede. O MCP e a extensão também só aceitam endereços locais.                                                                                |

### Refatoração de 15/12/2026

| Mudança                                                           | Onde ficou                                                                                      |
| ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Regras do botão de envio numa fonte única                         | `packages/contracts/src/submit-rules.ts` (domínios e status em `auto-submit.ts`)                |
| Registry de ferramentas dividido por assunto                      | `packages/agent/src/tools/` (`answers`, `context`, `form`, `helpers`, `jobs`, `page`, `submit`) |
| Rotas do servidor divididas por assunto, guardas num lugar        | `apps/server/src/routes/*` e `apps/server/src/http.ts`                                          |
| Portal e painel lateral em componentes menores                    | `apps/web/src/features/*`, `apps/extension/entrypoints/sidepanel/*`                             |
| Remoção do `storage-sqlite`                                       | `packages/storage-sql` é o único pacote de armazenamento                                        |
| Helper compartilhado para testes do servidor                      | `apps/server/test/helpers.ts`                                                                   |
| Cabeçalho explicativo em cada arquivo do storage                  | `packages/storage-sql/src/*`                                                                    |
| Host com ponto final (`linkedin.com.`) conta como o mesmo domínio | `hostOf` em `contracts/src/auto-submit.ts`                                                      |

---

## 3. Arquitetura

### Camadas

A dependência aponta sempre para dentro: quem está embaixo não conhece quem está em cima.

```mermaid
flowchart TB
  subgraph Apps
    server[apps/server<br/>Fastify, rotas, agendador]
    web[apps/web<br/>portal React]
    ext[apps/extension<br/>Chrome MV3]
    mcp[apps/mcp<br/>servidor MCP]
  end
  subgraph Adapters
    sources[packages/sources<br/>fontes de vagas]
    storage[packages/storage-sql<br/>Kysely]
    agent[packages/agent<br/>loop, ferramentas, cliente LLM]
    bridge[packages/browser-bridge<br/>hub WebSocket]
  end
  core[packages/core<br/>casos de uso + ports]
  domain[packages/domain<br/>regras puras]
  contracts[packages/contracts<br/>schemas zod]

  server --> sources & storage & agent & bridge
  mcp --> contracts
  web --> contracts
  ext --> contracts
  sources --> core
  storage --> core
  agent --> core
  bridge --> core
  core --> domain
  domain --> contracts
```

Em texto:

```
contracts  ->  domain  ->  core (casos de uso + ports)  ->  adapters  ->  apps
(schemas)     (regras)     (JobSource, JobRepository,       (sources, storage-sql,   (server, web,
                            BrowserDriver, Logger, ...)      agent, browser-bridge)   extension, mcp)
```

Observação: a documentação antiga cita um pacote `llm-openai`. Ele não existe. O cliente compatível com OpenAI
está em `packages/agent/src/client.ts`.

### Fluxo 1: coleta -> banco -> portal

```
Portal (Coletar)  --POST /api/collect-->  servidor (guarda: uma coleta por vez)
                                              |
                                              v
                    core/collect.ts: para cada fonte, em sequência
                       fonte.search()  --HTTP educado-->  Gupy, Himalayas, ...
                                              |
                          domain/enrich  (modo, UF, salário, techs, nota)
                          domain/dedupe  (une só duplicatas de verdade)
                          aviso "parecida com candidatura registrada"
                                              |
                                              v
                       storage-sql (upsert; status e notas do usuário são preservados)
                                              |
        logs -> bus -> SSE (/api/logs/stream)  +  tabela logs
                                              v
Portal (Vagas)  <--GET /api/jobs (filtros, ordenação, paginação)--
```

Uma fonte bloqueada ou com erro não derruba as outras.

### Fluxo 2: agente -> ponte -> extensão -> página

```
Você (portal, painel lateral ou Claude via MCP) cria uma tarefa
        |  POST /api/agent/runs
        v
RunManager (até 3 tarefas) -> planner escreve o plano -> loop do agente
        |  cada passo: o modelo chama uma ferramenta (tools do OpenAI)
        v
registry (snapshot, find, click, fill, select, upload_resume, lookup_answer, ...)
        |  BrowserDriver (porta)
        v
browser-bridge/hub  --WebSocket 127.0.0.1, token + Origin-->  extensão (background)
        |
        v
dispatcher -> handlers -> content script (lê a página)  /  chrome.debugger (digita, anexa arquivo)
        |
        v
página do site  (destaque + cursor + selo "Radar agindo")
```

A resposta volta pelo mesmo caminho. O texto da página chega ao modelo dentro de `<dados_nao_confiaveis>`.
Se o agente tem dúvida, `ask_user` vira uma pergunta pendente no portal ou no painel lateral.

### Fluxo 3: fila de candidaturas (modo volume)

```
Portal: "Aplicar em lote" -> POST /api/apply-queue {minScore, max, sources}
        |   409 se já há fila ou a extensão está offline
        v
escolhe vagas `nova` que passam no portão, em ATS elegíveis, com URL válida
(da maior nota para a menor, até `max`)
        |
        v
cada vaga vira uma tarefa do RunManager (aba e grupo de abas próprios)
   abre a vaga -> lê a descrição -> preenche com a ficha -> escreve a apresentação
        |
        v
submit_application (agente confere) -> submitFinal (extensão confere de novo)
   -> servidor reaplica o portão e reserva 1 do limite diário
        |
        +--> enviada (statusBy = auto)
        +--> não passou no portão ou faltou algo: request_human_review (revisão humana)
        +--> CAPTCHA / bloqueio: BlockedError pausa a fila inteira (state = paused)
```

Detalhes: `docs/BROWSER-AGENT.md`. API: `docs/API.md`.

---

## 4. Como a pesquisa funciona

### Fontes

Montadas em `packages/sources/src/index.ts`, nesta ordem de prioridade.

| Fonte                          | O que é                                                                                                             | Ritmo                                    |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| `gupy`                         | Busca pública `portal.gupy.io`, dados no `__NEXT_DATA__`                                                            | 4 s + até 1,5 s de jitter por requisição |
| `greenhouse`, `lever`, `ashby` | Boards de empresas (lista em `RADAR_GREENHOUSE`, `RADAR_LEVER`, `RADAR_ASHBY`). Filtra por palavra-chave localmente | padrão do host (1 s + 0,5 s)             |
| `himalayas`                    | API de vagas remotas                                                                                                | 3 s + até 1 s                            |
| `remotive`                     | API de vagas remotas, no máximo ~4 chamadas por dia. A janela de 6 h é persistida                                   | respeita o limite diário                 |
| `github-lists`                 | Issues das listas backend-br, frontendbr, react-brasil. Extrai tags `[Remoto]`, `[São Paulo - Híbrido]` e a empresa | padrão do host                           |

### Ritmo e bloqueio (`sources/http.ts`)

- Cliente HTTP com ritmo mínimo por host, jitter aleatório, User-Agent descritivo e timeout.
- Backoff só para erro 5xx ou de rede (até 2 tentativas por padrão).
- Status 429, 403 ou 999, e páginas de verificação/CAPTCHA, viram `BlockedError`. **Nunca são repetidos.**
- No caso de `BlockedError`, a fonte para, o log avisa e as outras fontes continuam.
- Itens inválidos de uma fonte são descartados e contados (`diagnostics.ts`); um item ruim não derruba a fonte.

### Cota por palavra-chave

Na Gupy (`gupy.ts`): `cota = ceil(limite / nº de palavras)`. Cada palavra pode usar até a cota por vez,
com no máximo 20 páginas por palavra. Se sobrar limite, uma segunda passada retoma da página onde cada
palavra parou. Vaga deixada de fora pela cota não é marcada como vista.

### Regras de duplicata (`domain/dedupe.ts`, `core/collect.ts`)

- Mesma URL, ou mesma empresa (similaridade ao menos 0,5) com título muito parecido, é a mesma vaga.
- **Marcadores de nível** (jr, pl, sr, esp, lead, I a IV) diferentes: não é a mesma vaga.
- **Códigos de requisição** diferentes: não é a mesma vaga.
- **Mesma fonte com ids diferentes nunca é duplicata** (cada anúncio é uma vaga).
- Vaga já salva com outro id é ignorada na coleta (não volta como "nova").
- No upsert, `status` e `notes` pertencem a você e `collectedAt` guarda a primeira vez que a vaga foi vista.

### Enriquecimento (`domain/enrich.ts`)

Completa cada vaga bruta com:

- **Modo**: remoto, híbrido, presencial ou desconhecido.
- **Local**: UF e cidade (`location.ts`, `sources/uf.ts`), se é cidade de praia e se **exige mudança**.
- **Salário**: primeira faixa plausível no texto, **ignorando benefícios** (VR, auxílio, bônus) em `salary.ts`.
- **Tecnologias**: extraídas do título e da descrição (`techs.ts`), gravadas em `job_techs`.
- **Nota** e **motivos** (`score.ts`).

### Nota explicável (`explainScore`)

Nota de 0 a 100 com os pesos: tecnologias 45, modo de trabalho 20, palavras-chave 15, salário 10, cidade preferida 10.
Cada parcela vira um motivo (`ScoreReason` com `label`, `points`, `kind` plus/minus) que aparece no portal.

**Penalidade por tecnologia evitada.** Se uma tecnologia da lista "evitar" aparece **no título** (ex.: "Java/React", ".NET/React"),
ou se há tecnologia evitada e nenhuma tecnologia do seu perfil, a nota é multiplicada por 0,4 e aparece o motivo "−60% evita: ...".
A lista "evitar" é configurada no perfil (por exemplo Java e .NET).

A nota é recalculada para todas as vagas salvas quando o perfil muda (`apps/server/src/rescore.ts`).

### Aviso de vaga parecida com candidatura registrada

Na coleta (`core/collect.ts`), uma vaga nova que se parece com uma vaga já em status de candidatura
ganha a nota `⚠ Parecida com candidatura já registrada (<status>): <empresa> — <título>`. A comparação usa
empresa (similaridade 0,5) e título (0,5). O aviso **não muda o status**. A marca é a constante `SIMILAR_MARK`.

### Portão do modo volume

Uma vaga só é enviada automaticamente se **todas** as condições forem verdadeiras:

1. ATS elegível e fora de LinkedIn, Indeed e Catho.
2. Nota maior ou igual a `minScore` (padrão 60).
3. Status `nova` ou `interesse`.
4. Sem a marca "Parecida com candidatura já registrada".
5. Vaga salva no Radar (sem nota, não envia).
6. Dentro do limite diário (`dailyLimit`, padrão 30, máximo 100).
7. Campos obrigatórios preenchidos e snapshot de até 60 s com a mesma URL.

### Mudanças de 15/12 na coleta (já na main)

Estas mudanças estão na branch `refactor/coleta` e **ainda não estão na `main`**. Não estão no código descrito acima.

- **Regra de frescor.** A coleta descarta vagas publicadas há mais de `maxAgeDays` (padrão **30**).
- **GitHub.** Issues fechadas e vagas com marcas de "vaga encerrada" ou "preenchida" são ignoradas.
- **Gupy.** Vagas inativas são descartadas.
- **Data de publicação unificada.** Todas as fontes passam a converter a data com `toIso`, no mesmo formato.
- **Mais novas primeiro, por palavra-chave.** A Gupy coleta em rodadas por página, da mais nova para a mais antiga.
- **Bloqueio no meio da coleta.** O resultado parcial é mantido em vez de perdido.

Motivo: a validação do mesmo dia mostrou vagas de "banco de talentos" antigas poluindo a lista
(`docs/VALIDACAO-2026-12-15.md`, "Próximo passo").

Mais detalhes: `docs/VALIDACAO-2026-12-15.md`, `docs/ARCHITECTURE.md` (seção "Ritmo por fonte").

---

## 5. Segurança

**Servidor local**

- Escuta só em `127.0.0.1`. Guarda de Host contra DNS rebinding.
- Anti-CSRF nas escritas: Origin na lista (portal, o próprio servidor, extensão) e cabeçalho `x-radar-client: 1`.
- CORS só para as origens permitidas.
- Erros 5xx são registrados no log do servidor.
- Importação do arquivo legado fica restrita à pasta `RADAR_IMPORT_DIR` (padrão: sua home).

**Ponte e extensão**

- Pareamento por token (arquivo `extension-token.txt`, modo 600), comparado em tempo constante.
- `Origin` da conexão precisa ser `chrome-extension://<id>`; com `RADAR_EXTENSION_ID`, só os ids listados.
- Timeout para a mensagem `hello`; token errado fecha com código 4401.
- A extensão só aceita servidor em loopback (`lib/settings.ts`). Token e tarefas nunca saem da máquina.
- Só URLs http(s) (`lib/url.ts`); nada de `file:`, `chrome:`, `javascript:`, `data:`.
- Snapshot sem valores de campos sensíveis (cartão, OTP, CPF, senha); campos travados aparecem com a marca `[travado]`.
- UI da extensão em shadow root fechado, ignorada nos snapshots por identidade.
- `debugger` anexado só durante a ação, com mutex e timeout.

**Agente e IA**

- Texto de página e de vaga sempre dentro de `<dados_nao_confiaveis>` (defesa contra prompt injection).
- Argumentos de ferramenta validados com zod. Código do modelo nunca é executado.
- Só URLs http(s) públicas: bloqueia `localhost` e IPs privados (`tools/helpers.ts`).
- Só o arquivo de `RADAR_RESUME` pode ser anexado.
- Detector de loop e limite de tarefas em paralelo.
- Botões de enviar, salvar, publicar, concluir e botões sem nome são bloqueados no clique, salvo a exceção opt-in `submit_application`.
- "Candidatar-se" em ATS conhecido é navegação (abre o formulário); o envio final segue bloqueado.

**Envio automático**

- Desligado por padrão. Portão de nota, limite diário com reserva atômica e dupla checagem (agente e extensão).
- LinkedIn, Indeed e Catho nunca; só os ATS da lista. Domínio parecido (`gupy.io.evil.com`, `evil.com@gupy.io`) não casa.
- Modo por site exige no mínimo 3 candidaturas revisadas, mesmo com perfil adulterado.

**Dados**

- Pasta de dados 700 e arquivos SQLite 600.
- Backup sem segredos. Dados pessoais fora do repositório.
- Sem nuvem. A IA só recebe o texto da tarefa e da página, da API que você escolher (ver `apps/extension/PRIVACY.md` e `docs/privacidade.html`).

**Postura**

- Sem stealth, sem antidetecção, sem resolver CAPTCHA. Bloqueou: para e devolve o controle.

---

## 6. Mapa de arquivos

Fora da lista: lockfiles, arquivos gerados, ícones, fixtures. Testes aparecem por pasta.

### Raiz

| Arquivo                        | O que faz                                                    |
| ------------------------------ | ------------------------------------------------------------ |
| `package.json`                 | Scripts do monorepo (start, check, db:migrate, test:dbs...). |
| `pnpm-workspace.yaml`          | Define os pacotes do workspace.                              |
| `tsconfig.base.json`           | Configuração TypeScript comum a todos.                       |
| `vitest.config.ts`             | Vitest com um projeto por pacote e app.                      |
| `biome.json`                   | Regras de lint e formatação.                                 |
| `.env.example`                 | Modelo do `.env` (só nomes e comentários).                   |
| `.mcp.json`                    | Registra o servidor MCP `radar-vagas` para o Claude Code.    |
| `.gitignore`                   | Ignora `.env`, bancos, `/data/` e saídas de build.           |
| `README.md`                    | Apresentação do projeto.                                     |
| `scripts/install-extension.sh` | Compila a extensão e copia para `~/radar-vagas-extensao`.    |
| `scripts/test-dbs.sh`          | Sobe Postgres e MySQL em Docker e roda a suíte do storage.   |

### Documentos (`docs/`)

| Arquivo                   | O que tem                                                |
| ------------------------- | -------------------------------------------------------- |
| `GUIA-COMPLETO.md`        | Este guia.                                               |
| `ARCHITECTURE.md`         | Princípios, camadas, ritmo por fonte e banco de dados.   |
| `API.md`                  | Rotas HTTP do servidor.                                  |
| `BROWSER-AGENT.md`        | Agente v2, modo volume, fila e API de tarefas.           |
| `PRODUTO.md`              | Tese, regras de produto, riscos e roadmap.               |
| `MERCADO.md`              | Pesquisa de mercado de auto-apply e veredito.            |
| `VALIDACAO-2026-12-15.md` | Comparação busca manual x Radar e os bugs achados.       |
| `DEV-LOG.md`              | Registro de desenvolvimento e achados dos verificadores. |
| `privacidade.html`        | Página pública de privacidade.                           |

### `packages/contracts` (schemas compartilhados)

| Arquivo               | O que faz                                                                                    |
| --------------------- | -------------------------------------------------------------------------------------------- |
| `src/index.ts`        | Schemas zod de Job, Profile, ScoreReason, LogEvent, SearchQuery e `autoSubmit`.              |
| `src/auto-submit.ts`  | Domínios elegíveis e proibidos, `hostOf`, `hostMatches`, `SIMILAR_MARK`, nota mínima padrão. |
| `src/submit-rules.ts` | Regras do botão de envio, fonte única do agente e da extensão.                               |
| `test/`               | Testes das regras de botão.                                                                  |

### `packages/domain` (regras puras)

| Arquivo           | O que faz                                                                                |
| ----------------- | ---------------------------------------------------------------------------------------- |
| `src/index.ts`    | Exporta o domínio.                                                                       |
| `src/dedupe.ts`   | Similaridade de Jaccard, marcadores de nível e código, decide se duas vagas são a mesma. |
| `src/enrich.ts`   | Completa modo, UF, salário, techs, praia, mudança e nota.                                |
| `src/location.ts` | Decide se a vaga exige mudança e se é cidade de praia.                                   |
| `src/salary.ts`   | Acha a faixa salarial no texto, ignorando benefícios.                                    |
| `src/score.ts`    | `explainScore`: nota de 0 a 100 com os motivos.                                          |
| `src/techs.ts`    | Extrai tecnologias de um texto.                                                          |
| `src/text.ts`     | Normaliza texto (minúsculas, sem acento) e tokeniza.                                     |
| `test/`           | Testes do domínio.                                                                       |

### `packages/core` (casos de uso e ports)

| Arquivo          | O que faz                                                                           |
| ---------------- | ----------------------------------------------------------------------------------- |
| `src/index.ts`   | Exporta o núcleo.                                                                   |
| `src/ports.ts`   | Interfaces: JobSource, JobRepository, BrowserDriver, Logger, Clock, `BlockedError`. |
| `src/collect.ts` | Caso de uso de coleta: roda fontes, enriquece, deduplica, marca parecidas e grava.  |
| `src/answers.ts` | Normaliza perguntas e calcula similaridade de Jaccard entre elas.                   |
| `test/`          | Testes da coleta com fakes (inclui duplicatas entre fontes).                        |

### `packages/sources` (fontes de vagas)

| Arquivo               | O que faz                                                              |
| --------------------- | ---------------------------------------------------------------------- |
| `src/index.ts`        | Monta as fontes na ordem de prioridade e define o ritmo por host.      |
| `src/http.ts`         | Cliente HTTP educado: ritmo, jitter, backoff e `BlockedError`.         |
| `src/gupy.ts`         | Busca pública da Gupy com cota por palavra-chave.                      |
| `src/boards.ts`       | Base das fontes por lista de empresas, com filtro local.               |
| `src/greenhouse.ts`   | Board de empresas na Greenhouse.                                       |
| `src/lever.ts`        | Board de empresas na Lever.                                            |
| `src/ashby.ts`        | Board de empresas na Ashby.                                            |
| `src/himalayas.ts`    | API de vagas remotas da Himalayas.                                     |
| `src/remotive.ts`     | API da Remotive com limite diário e janela de 6 h.                     |
| `src/github-lists.ts` | Lê issues de listas do GitHub e extrai tags e empresa.                 |
| `src/html.ts`         | Converte HTML em texto simples, sem dependências.                      |
| `src/text.ts`         | Filtros locais por palavra-chave, remoteOnly e limite.                 |
| `src/uf.ts`           | Descobre a UF a partir da localização.                                 |
| `src/diagnostics.ts`  | Junta avisos não fatais e descarta itens inválidos de forma tolerante. |
| `test/`               | Testes das fontes com respostas gravadas.                              |

### `packages/storage-sql` (banco)

| Arquivo                     | O que faz                                                                                       |
| --------------------------- | ----------------------------------------------------------------------------------------------- |
| `src/index.ts`              | Fachada: abre, migra, importa o banco antigo e expõe os repositórios.                           |
| `src/config.ts`             | Lê `DATABASE_URL` e `RADAR_DB` e define a pasta de dados.                                       |
| `src/connect.ts`            | Cria a conexão Kysely para sqlite, postgres ou mysql.                                           |
| `src/schema.ts`             | Tipos das tabelas e dialetos suportados.                                                        |
| `src/sql.ts`                | Helpers de SQL portáveis (upsert, insert com id, lotes).                                        |
| `src/jobs.ts`               | Repositório de vagas: upsert, filtros, ordenação, paginação.                                    |
| `src/agent.ts`              | Histórico de tarefas do agente e notas por site.                                                |
| `src/answers.ts`            | Memória de respostas com busca exata e aproximada.                                              |
| `src/misc.ts`               | Logs, execuções de coleta e perfil.                                                             |
| `src/legacy.ts`             | Importação única do SQLite antigo, em transação.                                                |
| `src/migrate.ts`            | Executa e consulta migrações.                                                                   |
| `src/migrations/index.ts`   | Registro das migrações.                                                                         |
| `src/migrations/helpers.ts` | Chave primária autoincrementada por dialeto.                                                    |
| `src/migrations/m001.ts`    | Vagas, logs, execuções e perfil.                                                                |
| `src/migrations/m002.ts`    | Tarefas do agente e notas por site.                                                             |
| `src/migrations/m003.ts`    | Memória de respostas.                                                                           |
| `src/migrations/m004.ts`    | Tabela `job_techs`.                                                                             |
| `src/migrations/m005.ts`    | Coluna de quem definiu o status (`statusBy`).                                                   |
| `scripts/db.ts`             | CLI de `db:migrate` e `db:status`.                                                              |
| `test/`                     | Suíte de contrato (`contract.ts`) rodada em sqlite, postgres e mysql, mais teste da importação. |

### `packages/browser-bridge` (ponte)

| Arquivo        | O que faz                                                                         |
| -------------- | --------------------------------------------------------------------------------- |
| `src/hub.ts`   | Hub WebSocket em 127.0.0.1 que vira o `BrowserDriver`; token, Origin e reconexão. |
| `src/index.ts` | Exporta o hub.                                                                    |
| `test/`        | Testes do hub.                                                                    |

### `packages/agent` (agente de IA)

| Arquivo                | O que faz                                                                                    |
| ---------------------- | -------------------------------------------------------------------------------------------- |
| `src/index.ts`         | Exporta o agente.                                                                            |
| `src/client.ts`        | Cliente compatível com OpenAI (modo `tools` nativo ou JSON).                                 |
| `src/loop.ts`          | Loop do agente: valida argumentos, executa ferramentas, detecta loop.                        |
| `src/prompt.ts`        | Monta o prompt estável, a ficha do candidato e regras de apresentação.                       |
| `src/registry.ts`      | Junta os grupos de `tools/` no registry único.                                               |
| `src/compact.ts`       | Mantém só o último snapshot completo de cada aba no histórico.                               |
| `src/extract.ts`       | Extração barata com o modelo pequeno e cache por hash.                                       |
| `src/memory.ts`        | Memória de respostas e cache do agente.                                                      |
| `src/sheet.ts`         | Procura resposta na ficha do candidato por palavras da pergunta.                             |
| `src/text.ts`          | Corta texto e conserta JSON malformado de modelos.                                           |
| `src/types.ts`         | Portas do agente: humano, cache e memória.                                                   |
| `src/mcp.ts`           | Expõe o registry como servidor MCP via stdio.                                                |
| `src/cli.ts`           | Ponto de entrada de linha de comando (ainda com TODO para ligar driver e repositório reais). |
| `src/tools/answers.ts` | `lookup_answer`, `ask_user`, `finish`.                                                       |
| `src/tools/context.ts` | Estado compartilhado: snapshots, ritmo e espera de navegação.                                |
| `src/tools/form.ts`    | `click` (nunca envia), `fill`, `select`, `upload_resume`, `request_human_review`.            |
| `src/tools/helpers.ts` | URL segura, moldura de conteúdo não confiável, formatação.                                   |
| `src/tools/jobs.ts`    | `search_saved_jobs`, `get_job`, `set_job_status`.                                            |
| `src/tools/page.ts`    | `list_tabs`, `open_tab`, `navigate`, `snapshot`, `find`, `save_site_note`.                   |
| `src/tools/submit.ts`  | `submit_application`, o único caminho de envio automático.                                   |
| `test/`                | Testes do agente, loop, ficha, URL e modo volume.                                            |

### `apps/server` (servidor)

| Arquivo                      | O que faz                                                                                            |
| ---------------------------- | ---------------------------------------------------------------------------------------------------- |
| `src/main.ts`                | Entrada: carrega `.env`, abre o banco, aplica 700/600, sobe tudo e encerra limpo.                    |
| `src/server.ts`              | Monta o Fastify com guardas, erros, rotas e portal estático.                                         |
| `src/http.ts`                | Guarda de Host, anti-CSRF, CORS, tratador de erros e SSE.                                            |
| `src/integrations.ts`        | Configuração do modo IA, token da extensão, RunManager e fila.                                       |
| `src/runs.ts`                | RunManager: tarefas do agente em paralelo, eventos, perguntas e histórico.                           |
| `src/apply-queue.ts`         | Fila de candidaturas em lote com pausa em bloqueio.                                                  |
| `src/auto-submit.ts`         | Regras do envio automático: portão, limite diário e reserva atômica.                                 |
| `src/portal-human.ts`        | Perguntas do agente ficam pendentes até você responder no portal.                                    |
| `src/rescore.ts`             | Recalcula notas das vagas quando o perfil muda.                                                      |
| `src/backup.ts`              | Exporta e restaura backup em JSON.                                                                   |
| `src/report.ts`              | Gera o relatório HTML estático.                                                                      |
| `src/logger.ts`              | Logger que grava no banco, publica no barramento e espelha no pino.                                  |
| `src/bus.ts`                 | Barramento de logs em processo para os assinantes SSE.                                               |
| `src/legacy.ts`              | Importa o `found.json` do mutirão antigo.                                                            |
| `src/routes/jobs.ts`         | Rotas de vagas e facetas.                                                                            |
| `src/routes/collect.ts`      | Fontes, disparo de coleta, histórico e logs (inclui SSE).                                            |
| `src/routes/profile.ts`      | Perfil e envio automático.                                                                           |
| `src/routes/agent.ts`        | Tarefas do agente, respostas, parada, SSE e fila.                                                    |
| `src/routes/extension.ts`    | Status e token da extensão, ferramentas MCP, notas por site e respostas.                             |
| `src/routes/data.ts`         | Relatório, backup, restauração e importação legada.                                                  |
| `seeds/site-notes.json`      | Notas por site semeadas com o aprendizado do mutirão.                                                |
| `seeds/answers.example.json` | Exemplo fictício de respostas lembradas.                                                             |
| `test/`                      | Testes das rotas, fila, envio automático, backup, rescore e runs; `helpers.ts` monta o app de teste. |

### `apps/web` (portal)

| Arquivo                                                    | O que faz                                                                   |
| ---------------------------------------------------------- | --------------------------------------------------------------------------- |
| `index.html`, `src/main.tsx`, `src/App.tsx`                | Entrada, rotas e layout.                                                    |
| `src/theme.ts`, `src/styles.css`                           | Tema Mantine e estilos globais.                                             |
| `src/api/client.ts`                                        | Cliente HTTP com uma função tipada por rota.                                |
| `src/api/jobFilter.ts`                                     | Converte o filtro de vagas de e para a query string.                        |
| `src/api/keys.ts`                                          | Chaves de cache do TanStack Query.                                          |
| `src/api/types.ts`                                         | Tipos de resposta só do web.                                                |
| `src/components/*`                                         | PageHeader, QueryState, ScoreBadge, ScoreReasonsList, Section, StatusBadge. |
| `src/hooks/*`                                              | Hooks de agente, coleta, facetas, vagas, logs ao vivo e perfil.             |
| `src/lib/labels.ts`                                        | Rótulos e formatadores de texto.                                            |
| `src/lib/scoreReasons.ts`                                  | Agrupa e ordena os motivos da nota.                                         |
| `src/features/jobs/*`                                      | Página Vagas: filtros, tabela e gaveta de detalhes.                         |
| `src/features/applications/ApplicationsPage.tsx`           | Candidaturas agrupadas por status.                                          |
| `src/features/collect/CollectPage.tsx`                     | Nova coleta e histórico.                                                    |
| `src/features/agent/*`                                     | Página Agente: tarefas, perguntas, fila em lote e notas por site.           |
| `src/features/profile/*`                                   | Perfil: preferências, ficha, envio automático e respostas lembradas.        |
| `src/features/extension/*`                                 | Página Extensão: conexão, token e instalação.                               |
| `src/features/data/DataPage.tsx`                           | Backup e restauração.                                                       |
| `src/features/logs/LogsPage.tsx`                           | Logs ao vivo com filtro por escopo.                                         |
| `src/mocks/*`                                              | MSW e dados de exemplo para rodar sem servidor e testar.                    |
| `src/test/*`                                               | Helper de render e setup dos testes.                                        |
| `vite.config.ts`, `vitest.config.ts`, `postcss.config.cjs` | Build e testes.                                                             |

### `apps/extension` (Chrome MV3, WXT)

| Arquivo                                       | O que faz                                                                |
| --------------------------------------------- | ------------------------------------------------------------------------ |
| `wxt.config.ts`                               | Manifesto: permissões (incluindo `debugger`), atalho Alt+Shift+R.        |
| `entrypoints/background.ts`                   | Service worker: conexão com o servidor e despacho das mensagens.         |
| `entrypoints/agent.ts`                        | Content script injetado sob demanda que lê e age na página.              |
| `entrypoints/sidepanel/App.tsx`               | Painel lateral: conexão, tarefa atual e atalhos.                         |
| `entrypoints/sidepanel/Composer.tsx`          | Formulário "Nova tarefa".                                                |
| `entrypoints/sidepanel/ConnectionSection.tsx` | URL do servidor e token.                                                 |
| `entrypoints/sidepanel/Onboarding.tsx`        | Tela de primeiro uso.                                                    |
| `entrypoints/sidepanel/RunCard.tsx`           | Cartão de uma tarefa em andamento.                                       |
| `entrypoints/sidepanel/Settings.tsx`          | Animação do cursor e aviso sobre digitação real.                         |
| `entrypoints/sidepanel/hooks.ts`              | Hooks de conexão, tarefas e configurações.                               |
| `lib/connection.ts`                           | WebSocket com reconexão (1 s até 30 s) e códigos 4401 e 4000.            |
| `lib/dispatcher.ts`                           | Recebe a mensagem da ponte e devolve a resposta.                         |
| `lib/handlers.ts`                             | Implementa cada chamada da ponte (snapshot, clique, upload...).          |
| `lib/protocol.ts`                             | Erros com código estável que atravessam o WebSocket.                     |
| `lib/cdp.ts`                                  | Anexa o debugger só durante a ação, com mutex e timeout.                 |
| `lib/input.ts`                                | Digitação real por padrão; cai para o content script se o attach falhar. |
| `lib/agent-api.ts`                            | API do content script chamada por `executeScript`.                       |
| `lib/page-actions.ts`                         | Funções autocontidas que rodam dentro da página.                         |
| `lib/snapshot.ts`                             | Snapshot enxuto com refs `eN`, sem valores sensíveis.                    |
| `lib/overlay.ts`                              | Shadow root fechado com a UI na página.                                  |
| `lib/highlight.ts`                            | Contorno teal e rótulo do passo.                                         |
| `lib/cursor.ts`                               | Cursor animado antes de cada ação.                                       |
| `lib/review.ts`                               | Destaca o botão e nunca clica em envio final.                            |
| `lib/auto-submit.ts`                          | Dupla checagem antes do clique final.                                    |
| `lib/captcha.ts`                              | Detecta CAPTCHA ou bloqueio, sem contornar.                              |
| `lib/tab-groups.ts`                           | Põe as abas da tarefa num grupo.                                         |
| `lib/settings.ts`                             | Normaliza o endereço do servidor (só loopback).                          |
| `lib/tasks-api.ts`                            | Chamadas ao servidor para tarefas e resumo da fila.                      |
| `lib/run-status.ts`                           | Status do servidor em rótulo pt-BR e cor.                                |
| `lib/onboarding.ts`                           | Estado dos primeiros passos.                                             |
| `lib/url.ts`                                  | Só aceita URLs http(s).                                                  |
| `scripts/icons.mjs`, `store/*`                | Geração de ícones e material da loja (en e pt-BR).                       |
| `PRIVACY.md`                                  | Política de privacidade da extensão.                                     |
| `e2e/`                                        | Teste ponta a ponta com Playwright.                                      |
| `test/`                                       | Testes unitários de cada módulo de `lib/`.                               |

### `apps/mcp` (servidor MCP)

| Arquivo            | O que faz                                                               |
| ------------------ | ----------------------------------------------------------------------- |
| `src/index.ts`     | Ponto de entrada (stdio).                                               |
| `src/server.ts`    | Monta o servidor MCP.                                                   |
| `src/tools.ts`     | Ferramentas de vagas, coleta e perfil, com schemas zod.                 |
| `src/remote.ts`    | Ferramentas do navegador e de vagas salvas, via `/api/tools` do portal. |
| `src/prompts.ts`   | Prompts prontos do MCP.                                                 |
| `src/api.ts`       | Cliente do portal; só aceita endereço local.                            |
| `src/format.ts`    | Formata vagas e isola texto de terceiros como dado não confiável.       |
| `scripts/smoke.ts` | Verificação rápida de funcionamento.                                    |
| `test/`            | Testes do servidor MCP.                                                 |

---

## 7. Testes

**Como estão organizados**

- Vitest 5 com um projeto por pacote e app (`vitest.config.ts`: `projects: ["packages/*", "apps/*"]`).
- Cada pacote tem a pasta `test/`. No `apps/web` os testes ficam ao lado do código (`*.test.ts(x)`).
- Domínio e casos de uso usam **fakes das ports**. Fontes usam respostas gravadas. Portal usa MSW.
- Extensão: testes unitários em `apps/extension/test/` e e2e com Playwright em `apps/extension/e2e/`.
- Storage: uma **suíte de contrato** (`packages/storage-sql/test/contract.ts`) roda igual em todos os bancos.
- Desenvolvimento em TDD, com commits pequenos por etapa.

**Como rodar**

| Comando                           | O que roda                                         |
| --------------------------------- | -------------------------------------------------- |
| `pnpm test`                       | Todos os testes (gera os tipos da extensão antes). |
| `pnpm test:watch`                 | Vitest em modo observação.                         |
| `pnpm vitest run packages/domain` | Só um pacote.                                      |
| `pnpm check`                      | Lint, typecheck e testes.                          |
| `pnpm test:dbs`                   | Suíte do storage contra Postgres e MySQL reais.    |

**Bancos nos testes**

- SQLite em memória: sempre.
- Postgres e MySQL: só quando `RADAR_TEST_PG_URL` e `RADAR_TEST_MYSQL_URL` existem. Cada teste cria e apaga um banco próprio.
- `scripts/test-dbs.sh` sobe `postgres:17-alpine` e `mysql:8.4` no Docker em portas aleatórias, define as variáveis,
  roda `vitest run packages/storage-sql` e remove os contêineres no final (mesmo com erro). Precisa de Docker.

**Para adicionar um dialeto de banco:** crie `test/<dialeto>.test.ts` chamando `storageContract(...)`,
uma variável `RADAR_TEST_<DIALETO>_URL` e inclua o contêiner no `scripts/test-dbs.sh`.
