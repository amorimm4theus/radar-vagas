# Radar de Vagas

**English summary**
1. Local-first assistant that makes a repetitive job search less tedious.
2. Collects jobs from public ATS/job boards and scores fit against your profile.
3. An AI agent (any OpenAI-compatible API) fills application forms in your own Chrome.
4. The human reviews and clicks Submit; an optional volume mode auto-submits only on allow-listed ATS, with score and daily-limit guards.
5. TypeScript monorepo: Fastify + zod, React/Mantine, WXT (MV3) extension, MCP server, Kysely/SQLite.

> Guia completo: [docs/GUIA-COMPLETO.md](docs/GUIA-COMPLETO.md) · Arquitetura: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)


## O problema

Procurar emprego é repetitivo: abrir dezenas de sites, filtrar vagas que não servem, redigitar os mesmos dados
em cada formulário. O Radar de Vagas é um assistente **local** que:

- **coleta** vagas de ATS e quadros públicos (Gupy, Greenhouse, Lever, Ashby, Himalayas, Remotive e listas do GitHub);
- **pontua** a aderência de cada vaga ao seu perfil (modo, UF, salário, tecnologias, mudança) e deduplica;
- **preenche formulários** com um agente de IA que opera o seu Chrome por uma extensão;
- **deixa o humano revisar**: por padrão quem clica em Enviar é você.

O **modo volume** é opcional: só envia automaticamente em ATS de uma lista permitida, com nota mínima,
limite diário e um mínimo de candidaturas revisadas por você antes de habilitar cada domínio
(`apps/server/src/auto-submit.ts`, `packages/contracts/src/auto-submit.ts`).

## Ética e limites

- Sem stealth nem anti-detecção: nada de fingerprint falso ou disfarce de automação.
- Sem resolver CAPTCHA. Bloqueou (429, CAPTCHA, verificação)? O agente para e devolve o controle a você.
- LinkedIn, Indeed e Catho nunca são enviados automaticamente (lista `NEVER_AUTO_SUBMIT`); no máximo leitura assistida da página que você abriu.
- Dados pessoais ficam locais (SQLite no seu computador, servidor em `127.0.0.1`, sem telemetria).
- Você revisa. CPF, RG, senhas e testes são sempre digitados por você.

## Arquitetura

```mermaid
flowchart LR
  WEB["apps/web<br/>React + Mantine"] -->|HTTP / SSE| SRV
  subgraph Local["Seu computador (127.0.0.1)"]
    SRV["apps/server<br/>Fastify + zod"]
    BRIDGE["packages/browser-bridge<br/>WebSocket"]
    AGENT["packages/agent<br/>planner / executor"]
    MCP["apps/mcp<br/>servidor MCP"]
    SRC["packages/sources<br/>coletores"]
    CORE["packages/core + domain<br/>casos de uso e regras"]
    DB[("packages/storage-sql<br/>Kysely + SQLite")]
  end
  EXT["apps/extension<br/>WXT, Chrome MV3"]
  SRV --> BRIDGE <-->|WebSocket + token| EXT
  SRV --> AGENT -->|API compativel com OpenAI| LLM["LLM (9router, OpenRouter, Ollama...)"]
  MCP -->|HTTP local| SRV
  SRV --> SRC
  SRV --> CORE --> DB
  CONTRACTS["packages/contracts<br/>schemas zod compartilhados"] -.-> SRV
  CONTRACTS -.-> WEB
  CONTRACTS -.-> EXT
```

Workspaces (`pnpm-workspace.yaml`): `apps/{server,web,extension,mcp}` e
`packages/{contracts,domain,core,sources,storage-sql,browser-bridge,agent}`.

## Stack

TypeScript · Node 24 · pnpm workspaces · Fastify · zod · Kysely (SQLite; Postgres/MySQL opcionais) · React · Mantine · Vite · WXT (Chrome MV3) · Model Context Protocol · Vitest · Biome · GitHub Actions.

## Qualidade

- **552 testes passando** (46 ignorados, 58 arquivos de teste) com Vitest.
- Lint com Biome sem erros (8 avisos de estilo).
- Portas e adaptadores: `domain` e `core` sem I/O. O CI roda lint e testes a cada push/PR.

## Como rodar

Requisitos: Node 24+, pnpm, Chrome 120+.

```bash
pnpm install
cp .env.example .env      # ajuste se for usar o modo IA
pnpm start                # compila o portal e sobe o servidor em http://127.0.0.1:4319
pnpm check                # lint + tipos + testes
```

1. Abra o portal, página **Perfil**: preencha cidade, tecnologias e pretensão.
2. **Coletar**: palavras-chave (ex.: `node`, `laravel`) e iniciar a coleta.
3. **Vagas**: filtre, abra a vaga e atualize o status conforme avança.

## Autor

Matheus Amorim · https://amorim-co.de · https://www.linkedin.com/in/matheus-amorim-44420a203

Licença: [MIT](LICENSE)

---

## Ficha do candidato e respostas lembradas

Na página **Perfil** você preenche a "Ficha do candidato" (pretensão por tipo de vaga, inglês/espanhol,
mudança, resumo). O agente a usa nos formulários sem perguntar e chama `lookup_answer` (memória, depois ficha)
antes de `ask_user`. CPF, RG, senhas e testes são sempre digitados por você. Respostas marcadas com "lembrar"
ficam na tabela `answers` (rotas `GET/PUT /api/answers`, `DELETE /api/answers/:id`).

Semente opcional: se a tabela estiver vazia e existir `~/.local/share/radar-vagas/answers.json`
(fora do repositório, formato de `apps/server/seeds/answers.example.json`), ele é carregado na subida.

## Extensão Chrome

```bash
pnpm install:extension   # compila e copia para ~/radar-vagas-extensao
```

Uma vez só: `chrome://extensions` → **Modo do desenvolvedor** → **Carregar sem compactação** → `~/radar-vagas-extensao`.
No portal, página **Extensão**, copie o token e cole no popup da extensão → Conectar.
Para atualizar depois: rode o comando de novo e clique em **Recarregar** no card da extensão.

## Modo IA

No `.env`:

```
LLM_BASE_URL=http://localhost:20128/v1
LLM_API_KEY=sua-chave
LLM_MODEL_LARGE=modelo-para-decidir
LLM_MODEL_SMALL=modelo-barato-para-extrair
RADAR_RESUME=/caminho/para/seu-cv.pdf
```

`POST /api/agent/run {"task": "..."}` inicia o agente (um por vez); acompanhe em **Logs**.
Modelos sem suporte a `tools`: `LLM_TOOL_MODE=json`.
Economia: `LLM_MODEL_PLANNER` (forte, 1 chamada por tarefa), `LLM_MODEL_LARGE` (executor), `LLM_MODEL_SMALL` (extração).
O agente v2 lê só o que mudou na página, busca sem reler (`find`), executa várias ações por rodada e guarda notas por site.

## Privacidade e dados

Tudo fica no seu computador, sem telemetria. Veja a [política de privacidade](docs/privacidade.html). Em **Dados** no portal você baixa e restaura um backup em JSON (`GET /api/backup`, `POST /api/restore`).

## Servidor MCP

`.mcp.json` registra o `radar-vagas` (stdio) e roda com o diretório do projeto como cwd. Para usar em qualquer pasta (escopo de usuário), com o caminho absoluto:

```bash
claude mcp add --scope user radar-vagas -- pnpm --silent --dir /caminho/para/radar-vagas --filter @radar/mcp start
```

`RADAR_URL` (padrão `http://127.0.0.1:4319`) só aceita endereços locais (127.0.0.1, localhost, ::1).

## Desenvolvimento

```bash
pnpm check     # lint (Biome) + tipos + testes (Vitest)
pnpm --filter @radar/extension e2e   # e2e da extensão num Chromium real
```

Arquitetura: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · API: [docs/API.md](docs/API.md) ·
Histórico de verificação: [docs/DEV-LOG.md](docs/DEV-LOG.md)
