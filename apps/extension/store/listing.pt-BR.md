# Radar de Vagas: ficha da Chrome Web Store (pt-BR)

## Nome

Radar de Vagas

## Descrição curta (até 132 caracteres)

Ponte local entre o Radar de Vagas e o seu Chrome: o agente lê e preenche formulários de vagas. Por padrão não envia candidaturas; o envio automático (modo volume) é opt-in no Radar.

## Descrição longa

O Radar de Vagas é um portal local que organiza as vagas que você acompanha. Esta extensão é a ponte entre ele e o seu Chrome: o agente do Radar abre as vagas que você escolheu, lê a página, preenche o formulário com os dados do seu perfil e para antes do envio.

O que ela faz

- Painel lateral com as tarefas do agente em tempo real, perguntas quando ele precisa de você e botão Parar.
- Lê a vaga aberta e monta um resumo enxuto da página para o agente.
- Preenche campos e seleciona opções; destaca na página o que está fazendo.
- Agrupa as abas que uma tarefa abriu, para você achá-las e fechá-las.
- Onboarding em quatro passos: servidor local, pareamento, IA e perfil.
- Atalho de teclado Alt+Shift+R para abrir o painel.

O que ela nunca faz

- Nunca clica em enviar, candidatar ou publicar: no fim do preenchimento ela só destaca o botão e pede para você revisar e enviar.
- Não resolve CAPTCHA e não esconde que é automação.
- Não envia dados a terceiros. Ela só conversa com o servidor local do Radar (127.0.0.1) e só aceita servidor em loopback.

Digitação real
A extensão digita e clica como um teclado e um mouse de verdade (permissão "debugger"), funciona em formulários que ignoram texto simulado e anexa o currículo. O Chrome mostra a faixa "começou a depurar este navegador" durante cada ação. Um cursor animado mostra o que o agente está fazendo e pode ser desligado nas configurações.

Requer o Radar de Vagas rodando na sua máquina.

## Finalidade única

Conectar o Radar de Vagas local ao Chrome para que o agente leia e preencha formulários de vagas escolhidas pelo usuário, sempre deixando o envio final para ele.

## Justificativa das permissões

- scripting: injeta, sob demanda, o leitor que monta o resumo da página e executa o preenchimento na aba que a tarefa abriu.
- storage: guarda o token de pareamento e a URL do servidor local (local) e o estado da conexão (session).
- alarms: acorda o service worker periodicamente para reconectar ao servidor local caso o socket tenha caído.
- tabGroups: agrupa as abas abertas por uma tarefa, para o usuário localizá-las e fechá-las. Opcional: se falhar, a aba abre sem grupo.
- sidePanel: exibe o painel com tarefas, perguntas do agente, botão Parar, onboarding e configurações.
- Acesso a todos os sites (host permissions): o usuário escolhe quais vagas abrir e não há como saber de antemão os domínios dos sites de emprego. A extensão só age na aba da tarefa em andamento.
- debugger (obrigatória: o Chrome não permite que seja opcional): permite digitação e cliques com eventos reais de teclado e mouse, funciona em formulários que ignoram texto simulado e habilita o upload do currículo. É anexado apenas à aba da tarefa, só durante cada ação, e desanexado logo em seguida. Se o anexo falhar (outra ferramenta de depuração, páginas chrome://), o fallback por script de conteúdo é usado, exceto no upload.

## Uso de dados

Nenhum dado é coletado, vendido ou enviado a terceiros. Toda comunicação é com o servidor local em 127.0.0.1. Veja PRIVACY.md e a política completa em docs/privacidade.html.
