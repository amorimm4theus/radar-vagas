# Arquitetura

> Guia completo (decisões, arquitetura, pesquisa e mapa de arquivos): [GUIA-COMPLETO.md](GUIA-COMPLETO.md)

Decisões tomadas a partir de pesquisa (dez/2026) e dos dados de um mutirão real de 224 vagas.

## Princípios

1. **Respeitar os sites.** Nada de stealth, fingerprint falso, resolução de CAPTCHA ou varredura em massa.
   Bloqueou (429, 999, CAPTCHA, tela de verificação) → para, avisa e devolve o controle ao humano.
2. **Humano no envio.** O agente preenche; quem clica "Enviar" é a pessoa. A ação de submit nunca é exposta ao LLM.
3. **Fontes oficiais primeiro.** APIs públicas e páginas públicas; sessão logada só no ritmo humano.
4. **Local-first.** Tudo roda em `127.0.0.1`, dados em SQLite local por padrão (Postgres e MySQL opcionais, ver "Banco de dados").

## Por que a Gupy vem primeiro

No mutirão: 46 candidaturas pela Gupy geraram 8 dos 11 avanços (~17%).
LinkedIn: 37 envios, 1 avanço (~3%). A Gupy expõe a busca pública em
`portal.gupy.io/job-search/term=<termo>` com os dados em `__NEXT_DATA__`.

## Camadas (ports & adapters)

```
packages/
  contracts/        schemas zod compartilhados (servidor, extensão, portal)
  domain/           regras puras: classificar, deduplicar, pontuar (sem I/O)
  core/             casos de uso + PORTS (JobSource, JobRepository, BrowserDriver, LlmProvider, Logger)
  sources/          adapters de fontes (gupy, greenhouse, lever, ashby, himalayas, remotive, github-lists)
  storage-sql/      adapter de repositório (Kysely: SQLite, Postgres, MySQL)
  llm-openai/       adapter para qualquer API compatível com OpenAI (9router, OpenRouter, Ollama, LM Studio)
apps/
  server/           composition root (DI manual), Fastify, SSE de logs, WebSocket da extensão, agendador
  web/              portal (Vite + React + Mantine): vagas, filtros, kanban de candidaturas, logs
  extension/        Chrome MV3 (WXT): lê a página aberta, preenche formulários, pede revisão humana
```

A dependência aponta para dentro: `domain ← core ← adapters ← apps`.

## Controle do navegador

- **Padrão:** extensão MV3 ligada ao servidor por WebSocket em `127.0.0.1` com token e checagem de `Origin`.
  Keepalive a cada 20 s (Chrome 116+), estado em `chrome.storage.session`, reconexão automática.
- **Leitura:** content script gera um snapshot enxuto (só elementos interativos, refs curtos `e12`).
- **Preenchimento/upload:** `chrome.debugger` anexado só durante a ação e desanexado em seguida
  (eventos confiáveis, `DOM.setFileInputFiles`).
- **Alternativa:** Playwright `connectOverCDP` num perfil dedicado (Chrome 136+ não aceita o perfil padrão).

## Modo IA

- Registry único de ferramentas → exposto como `tools` do Chat Completions (principal) e, depois, como servidor MCP.
- `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL_SMALL`, `LLM_MODEL_LARGE`.
- Economia de tokens: snapshot de acessibilidade em vez de screenshot, refs curtos, poda e truncamento,
  só o último snapshot completo no histórico, modelo pequeno para extrair e grande para decidir,
  cache por URL e por pergunta já respondida, prefixo de prompt estável.

## Ritmo por fonte

| Fonte                                          | Limite                                                                     |
| ---------------------------------------------- | -------------------------------------------------------------------------- |
| APIs documentadas                              | o documentado (Remotive: ~4/dia; Himalayas: 60/min com chave)              |
| Gupy busca pública                             | 1 req a cada 3–5 s com jitter, backoff exponencial em erro                 |
| Páginas abertas pelo usuário (LinkedIn/Indeed) | leitura de 1 página por vez, 10–20 s, máx. 50/sessão, nunca lista em massa |

## Qualidade

TDD com Vitest (domínio e casos de uso com fakes das ports, adapters com fixtures gravadas),
Playwright para e2e do portal e da extensão, Biome para lint/format, TypeScript estrito.
Commits pequenos por etapa para permitir rollback.

## Banco de dados

`@radar/storage-sql` implementa todas as portas de persistência com [Kysely](https://kysely.dev) e escolhe o dialeto pelo esquema de `DATABASE_URL`:

| Esquema                     | Driver         | Exemplo                                                                      |
| --------------------------- | -------------- | ---------------------------------------------------------------------------- |
| `sqlite:` (padrão)          | better-sqlite3 | `sqlite:///home/eu/.local/share/radar-vagas/radar-sql.db`, `sqlite::memory:` |
| `postgres:` / `postgresql:` | pg             | `postgres://usuario:senha@localhost:5432/radar`                              |
| `mysql:`                    | mysql2         | `mysql://usuario:senha@localhost:3306/radar`                                 |

Sem `DATABASE_URL`, o servidor usa SQLite em `<pasta de RADAR_DB>/radar-sql.db`. O banco precisa existir (Postgres/MySQL); as tabelas são criadas sozinhas. O `chmod 600/700` só vale para arquivos SQLite.

**Esquema portável.** Só o schema builder do Kysely, com tipos que existem nos três bancos (`varchar(n)` nas colunas indexadas, `text`/`longtext` nas demais, `integer`, `double precision`; booleanos são `integer` 0/1). JSON fica em colunas de texto e nunca é consultado: tudo o que filtra ou ordena é coluna real (`mode`, `uf`, `status`, `source`, `salary_max`, `score`, `relocation`, `beach_city`, `collected_at`, `company`, `title`, `published_at`, `description`). Tecnologias ficam na tabela filha `job_techs(job_id, tech)` (minúsculas). Busca de texto usa `lower(col) like lower(?) escape '!'`; no SQLite, `lower()` só ignora caixa de caracteres ASCII (acentuados precisam bater).

**Upsert.** `src/sql.ts` esconde a diferença: `onConflict(...).doUpdateSet` (SQLite/Postgres) ou `onDuplicateKeyUpdate` (MySQL). `status`/`notes` pertencem ao usuário e `collectedAt` guarda a primeira vez que a vaga foi vista, então o reimport não sobrescreve esses campos.

**Migrações.** Versionadas em módulos TS (`packages/storage-sql/src/migrations/`, registradas em `index.ts`, sem pasta de arquivos: empacotam limpo): `001_inicial`, `002_agente`, `003_respostas`, `004_job_techs`. Rodam sozinhas na subida (`Migrator` do Kysely, com a tabela `kysely_migration`). Manualmente: `pnpm db:migrate` e `pnpm db:status`. Nunca edite uma migração já publicada; crie a próxima.

**Importação do SQLite antigo.** Na subida, se o banco novo está vazio e o arquivo antigo (`RADAR_DB`, padrão `~/.local/share/radar-vagas/radar.db`) existe com `user_version >= 1`, tudo é copiado numa transação e as contagens vão para o log. O arquivo antigo é aberto só para leitura e nunca é alterado. Por isso o padrão novo é um arquivo vizinho (`radar-sql.db`): apontar `DATABASE_URL` para o próprio arquivo antigo é recusado com erro.

**Como adicionar um dialeto.**

1. Inclua o esquema em `Dialect` (`schema.ts`) e em `parseDatabaseUrl`/`connect` (`connect.ts`), com o `Dialect` do Kysely e o driver (carregado sob demanda).
2. Trate as diferenças em `sql.ts` (`upsert`, `insertIgnore`, `insertReturningId`, `longText`) e em `migrations/helpers.ts` (`autoId`).
3. Adicione `test/<dialeto>.test.ts` chamando `storageContract(...)` (a mesma suíte roda em todos) e uma variável `RADAR_TEST_<DIALETO>_URL`; inclua o contêiner em `scripts/test-dbs.sh`.

**Testes.** A suíte de contrato roda sempre em SQLite em memória; em Postgres e MySQL quando `RADAR_TEST_PG_URL` / `RADAR_TEST_MYSQL_URL` estão definidas (cada teste cria e apaga um banco próprio). `scripts/test-dbs.sh` sobe `postgres:17-alpine` e `mysql:8.4` via Docker em portas aleatórias, roda a suíte e remove os contêineres (`pnpm test:dbs`).
