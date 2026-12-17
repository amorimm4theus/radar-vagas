# Validação comparativa — 15/12/2026, 7h

Mesma busca feita de dois jeitos. Palavras: `node`, `laravel`, `full stack`, `react`.

- **(A) Manual (Claude):** busca pública da Gupy, 2 páginas por palavra, triagem pelo critério do mutirão.
  Critério: stack Node/PHP/React/Laravel; remoto ou Curitiba/litoral/perto de SP; sem Java/.NET/Kotlin/React Native puros.
- **(B) Radar:** `POST /api/collect` com as mesmas palavras, depois `GET /api/jobs?sort=score&status=nova`.

## Primeira rodada: dois bugs encontrados

| Métrica                   | Resultado                  |
| ------------------------- | -------------------------- |
| A: vagas únicas           | 53, com 8 chamadas em 39 s |
| A ∩ B                     | **20 de 53**               |
| Top 20 de A ausentes em B | **10**                     |

### Causa 1: deduplicação agressiva

"Full Stack **Pleno**" e "Full Stack **Sênior**" (VERO) eram tratadas como a mesma vaga.
O mesmo valia para os códigos 12888211 e 12888219 (MTP) e para vários Stefanini.
**Correção:**

- Nível diferente (jr/pl/sr/esp/lead/I–IV) não é a mesma vaga.
- Código de requisição diferente não é a mesma vaga.
- Na mesma fonte, ids diferentes nunca são duplicata.

### Causa 2: cota da Gupy

A primeira palavra-chave consumia o limite inteiro.
**Correção:**

- Cota por palavra.
- Segunda passada retomando da página onde parou.
- Vaga deixada de fora pela cota não é marcada como vista.

## Segunda rodada, depois das correções

| Métrica                                | Resultado                       |
| -------------------------------------- | ------------------------------- |
| A ∩ B                                  | **51 de 53**                    |
| Top 20 de A presentes em B             | **20 de 20**                    |
| Tempo da coleta B (só Gupy, limite 80) | 45 s                            |
| Custo de IA da coleta                  | **zero** (a coleta não usa LLM) |

## Qualidade da nota

- **Concordância:** as vagas que eu priorizei tiveram nota 60–79. Ficaram abaixo de 60 as híbridas de SP com stack parcial e as presenciais.
- **Falso positivo:** vagas "Java/React" e ".NET/React" tinham nota 62–65, apesar de "evitar Java/.NET" no perfil.
  - **Correção:** tecnologia evitada **no título** aplica −60%, mesmo havendo afinidade com outras tecnologias.
- **O Radar foi melhor que a busca manual:** ele achou **19 vagas parecidas com candidaturas já enviadas** no mutirão, com nomes diferentes (ex.: "ALLSTRATEGY / Prophix" × "Prophix Latam"). A minha nº 1 manual (Join) **já tinha sido enviada**, e eu não percebi.
  - **Novo:** aviso automático "⚠ Parecida com candidatura já registrada", sem mudar o status.
- **O que só B traz:** vagas de Himalayas e Remotive (internacionais, remotas, em inglês) e de listas do GitHub (backend-br, frontendbr, react-brasil).
- **O que só A traz:** julgamento de contexto. Saber que uma vaga é "banco de talentos de 2025" e que vagas no RJ não servem (preferência do usuário).
  - **Próximo passo:** tirar da lista as vagas de banco de talentos antigas (publicadas há mais de 6 meses) e usar no perfil as cidades que o usuário rejeita.

## Conclusão

Depois das 3 correções desta manhã (TDD, 361 testes), o Radar cobre a busca manual quase toda (51/53), sem custo de IA.
Ele ainda acrescenta duas coisas que a busca manual não tem: fontes extras e a checagem de candidaturas repetidas.
O julgamento humano continua útil para contexto, como vaga antiga ou cidade vetada; esses itens já estão no roadmap.
