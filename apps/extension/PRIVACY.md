# Privacidade e permissões

A extensão só conversa com o servidor local do Radar de Vagas (`127.0.0.1`). Nada é enviado a terceiros.
Ela não esconde que é automação, não resolve CAPTCHA e nunca clica em enviar/candidatar: ao fim do
preenchimento ela só destaca o botão e pede para você revisar e enviar.

| Permissão                | Por quê                                                                             |
| ------------------------ | ----------------------------------------------------------------------------------- |
| `scripting`              | injetar, sob demanda, o leitor que monta o snapshot enxuto da página                |
| `storage`                | guardar o token de pareamento (`local`) e o estado da conexão (`session`)           |
| `alarms`                 | acordar o service worker para reconectar ao servidor local                          |
| `tabGroups`              | agrupar (grupo "ciano") as abas que uma tarefa abre, para você achá-las e fechá-las |
| `sidePanel`              | painel lateral com tarefas, perguntas do agente e botão Parar                       |
| `debugger`               | digitação e cliques reais, formulários que ignoram texto simulado e upload de CV    |
| `host_permissions` todas | o usuário escolhe quais vagas abrir; não sabemos de antemão os domínios dos sites   |

O token é gerado pelo servidor na primeira execução e colado por você no painel lateral (seção Conexão). O servidor só aceita
conexões cuja origem seja `chrome-extension://` e que apresentem o token.

O agrupamento de abas (`tabGroups`) é opcional e best-effort: se a API não existir ou falhar (ex.: janela
sem suporte a grupos), a aba é aberta normalmente, sem grupo, e a tarefa segue. A extensão só aceita
servidor em loopback (`127.0.0.1`, `localhost`, `[::1]`).

## Por que `debugger` é obrigatória

O Chrome não permite que `debugger` seja uma permissão opcional, então ela vem declarada na instalação.
Ela é o que permite ao Radar digitar e clicar como um teclado e um mouse de verdade, funcionar em
formulários que ignoram texto simulado e anexar o currículo. Usamos de forma restrita: o debugger é
anexado apenas à aba da tarefa, somente durante cada ação (clicar, preencher, escolher, anexar), e
desanexado logo em seguida; ao iniciar, qualquer anexo que tenha sobrado é solto. Enquanto está anexado, o
Chrome mostra a faixa "começou a depurar este navegador". Se o anexo falhar (outra ferramenta de depuração,
páginas `chrome://`), o Radar usa o método simples por script de conteúdo, exceto para anexar arquivos.
Nada capturado pelo debugger sai da sua máquina.

## Cursor animado

Antes de cada ação o painel pode mostrar um cursor artificial deslizando até o campo. Ele é desenhado num
shadow root fechado, não intercepta cliques e não entra nos snapshots. Dá para desligar em
Configurações, em "Animação do cursor".
