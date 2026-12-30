# Tutorial: o ChatCLI no seu terminal

> In English: [tutorial.md](tutorial.md)

Dez minutos, da instalação do plugin até o agente corrigir um comando que
falhou e alterar código para você. As teclas são as do macOS; no Linux e no
Windows use `Alt` onde está `Cmd`.

- [1. Instalar](#1-instalar)
- [2. Configurar o ChatCLI pelo terminal](#2-configurar-o-chatcli-pelo-terminal)
- [3. Blocos de comando](#3-blocos-de-comando)
- [4. Um comando a partir de uma descrição](#4-um-comando-a-partir-de-uma-descrição)
- [5. Corrigir um comando que falhou](#5-corrigir-um-comando-que-falhou)
- [6. Dar uma tarefa ao agente](#6-dar-uma-tarefa-ao-agente)
- [7. Comandos de barra e modos](#7-comandos-de-barra-e-modos)
- [8. Anexar um comando à próxima mensagem](#8-anexar-um-comando-à-próxima-mensagem)
- [9. Tudo pelo teclado](#9-tudo-pelo-teclado)
- [10. Configuração](#10-configuração)
- [Quando algo não funciona](#quando-algo-não-funciona)

## 1. Instalar

**Usa o [Chatty](https://github.com/diillson/chatty)?** O plugin já vem embutido:
instale o Chatty, abra e vá para o passo 2.

**Usa o Hyper?** Abra a configuração do Hyper (**Hyper → Preferences**, ou `Cmd+,`) e
acrescente o plugin a `plugins`:

```json
"plugins": ["chatcli-plugin"]
```

Salve e reinicie o Hyper.

Nos dois casos, aparece um botão `chatcli` no canto da janela e
um menu **ChatCLI** na barra de menus.

## 2. Configurar o ChatCLI pelo painel

O plugin é a janela; o [ChatCLI](https://github.com/diillson/chatcli) é o
agente por trás dela. Se ele já está instalado e configurado, pule para o
próximo passo.

Se não está, abra o painel (`Cmd+Shift+L` ou o botão `chatcli`):

![O roteiro de instalação no painel](img/pt/setup.png)

**Instalar.** Clique em **Instalar o ChatCLI**. O painel baixa a última
release para o seu sistema, confere com o SHA-256 publicado, coloca em
`~/.chatcli/bin` e conecta. Prefere o Homebrew ou o Go? Os comandos estão logo
abaixo, cada um com um botão **Executar** que roda no terminal à esquerda; o
painel conecta sozinho quando a instalação termina.

**Escolher um provedor.** O ChatCLI precisa de um provedor de modelo para
responder. Quando não há nenhum configurado, o painel pergunta:

![A escolha do provedor de modelo no painel](img/pt/providers.png)

Escolha um dos quinze provedores. Para Anthropic, OpenAI e GitHub Copilot dá
para **entrar com a sua conta**: o cartão traz os dois comandos, cada um com
um botão **Executar**. Para os demais, cole a chave de API. **Salvar e
conectar** guarda a escolha em `~/.chatcli/.env`, legível só por você (ou no
arquivo que `$CHATCLI_DOTENV` indicar), e reinicia o agente com ela.

O botão ⚙ no topo do painel, ou **ChatCLI → Provedor de Modelo…** no menu,
abre o mesmo cartão depois, para trocar de provedor. Ele abre com o que está
guardado e em uso, e também define o modelo do provedor e o máximo de tokens
por resposta; uma chave já guardada é mantida quando o campo fica vazio:

![O cartão aberto com o que está guardado](img/pt/model.png)

**Atualizações.** Cada vez que o painel conecta, ele verifica se saiu um
ChatCLI mais novo e roda o atualizador do próprio ChatCLI (`chatcli update`),
que atualiza pelo mesmo canal da instalação: Homebrew, `go install` ou o
binário da release. Uma conversa em andamento não é interrompida; a próxima
usa a versão nova. Quando o atualizador não consegue sozinho, o painel avisa
e oferece o comando. Com `"autoUpdate": false` o painel só avisa da versão
nova.

## 3. Blocos de comando

Use o terminal como sempre. Cada comando executado vira um bloco: uma barra à
esquerda, verde ou vermelha, e uma etiqueta à direita com o código de saída e
quanto tempo levou.

Passe o mouse sobre a etiqueta e as ações aparecem:

![Blocos com as ações de um comando que falhou](img/pt/blocks.png)

| Ação | O que faz |
| --- | --- |
| **Explicar** | Envia o comando e a saída ao agente e pergunta o que aconteceu |
| **Corrigir** | Só em comandos que falharam: pede o comando corrigido |
| **Anexar** | Pendura o comando e a saída na sua próxima mensagem, sem enviar nada ainda |
| **Copiar saída** | Copia o que o comando imprimiu |

Os blocos precisam de zsh ou bash. Nada é escrito no seu `.zshrc` ou
`.bashrc`.

## 4. Um comando a partir de uma descrição

No prompt, digite `# ` seguido do que você quer, com as suas palavras:

![Uma descrição digitada no prompt](img/pt/describe.png)

Aperte Enter. A linha não é executada. Um instante depois o comando aparece
digitado no prompt:

![O comando gerado esperando no prompt](img/pt/command.png)

Leia, altere se quiser e aperte Enter para executar — ou `Ctrl+U` para
descartar. Nada roda sem você.

O pedido faz parte da mesma conversa do painel. Se você passou um dado ao
agente lá (uma porta, um nome de arquivo, um token), os pedidos com `# ` podem
se referir a ele; o pedido e o comando aparecem no painel; e, depois que o
comando roda, o resultado fica lá como anexo, então basta perguntar por que
falhou.

Em um shell sem esse recurso (PowerShell, fish), ou quando preferir uma caixa,
aperte `Cmd+Shift+K`:

![A caixa de descrição](img/pt/ask.png)

## 5. Corrigir um comando que falhou

O `./deploy.sh staging` falhou ali em cima. Passe o mouse na etiqueta dele e
clique em **Corrigir** (ou aperte `Cmd+Shift+X` para o último comando). O
painel abre com o comando anexado e a resposta:

![O agente explica a falha e propõe a correção](img/pt/fix.png)

Os blocos de código de uma resposta têm três botões:

- **Copiar** copia o código.
- **Inserir** digita no prompt, para você revisar.
- **Executar** roda no terminal.

## 6. Dar uma tarefa ao agente

O painel é o agente completo do ChatCLI, trabalhando no diretório do seu
terminal. Peça algo que leve vários passos:

![O agente trabalha e pede permissão](img/pt/permission.png)

Você acompanha o que ele faz na hora: o que está pensando, os arquivos que lê
e edita, e o plano. Quando quer fazer algo sensível, como executar um comando,
ele para e pergunta. **Permitir uma vez** libera só esta, **Permitir sempre**
deixa de perguntar para esse tipo de ação, **Recusar** nega.

Quando termina, ele conta o que mudou:

![O resultado da tarefa](img/pt/result.png)

`Esc` para um pedido em andamento. O `+` no topo começa uma conversa nova no
diretório atual do terminal.

## 7. Comandos de barra e modos

Digite `/` no painel para ver os comandos do ChatCLI; continue digitando para
filtrar e aperte `Tab` ou `Enter` para completar:

![Comandos de barra no painel](img/pt/slash.png)

São os mesmos comandos do próprio ChatCLI: `/switch` e `/model` para trocar de
provedor e modelo, `/session` para salvar e carregar conversas, `/cost`,
`/compact` e os demais.

Continue digitando depois de um comando e o painel acompanha: os subcomandos,
cada um com o que faz, depois as flags e os valores. `Tab` completa a sugestão
destacada.

![Os subcomandos de /session](img/pt/subcommands.png)

![As flags de /switch](img/pt/flags.png)

Os comandos com `@` completam em qualquer ponto da mensagem; o `@file` segue
pelos arquivos do diretório em que o agente trabalha:

![@file completando os arquivos de uma pasta](img/pt/at-file.png)

`@command <comando>` executa um comando de shell no diretório do agente. O
painel pergunta antes, e a saída fica na conversa para as perguntas seguintes:

![O @command pergunta antes de executar](img/pt/at-command-permission.png)

![A saída do comando na conversa](img/pt/at-command.png)

Completar além do nome do comando e o `@command` precisam de um ChatCLI mais
novo que o 1.248.1.

O seletor no topo do painel troca o modo:

- **Coder** é o ciclo autônomo de engenharia: lê, edita e executa.
- **Chat** é uma conversa, sem ferramentas.
- **Agent** vai passo a passo.

## 8. Anexar um comando à próxima mensagem

Para fazer a sua própria pergunta sobre um comando, anexe-o antes: **Anexar**
na etiqueta, ou `Cmd+Shift+A` para o último. Ele aparece acima da caixa de
mensagem:

![Um comando anexado à próxima mensagem](img/pt/attach.png)

Escreva a pergunta e envie. O comando e a saída vão junto. O `×` remove um
anexo.

## 9. Tudo pelo teclado

| Ação | macOS | Linux e Windows |
| --- | --- | --- |
| Abrir ou fechar o painel | `Cmd+Shift+L` | `Alt+Shift+L` |
| Comando a partir de uma descrição | `Cmd+Shift+K` | `Alt+Shift+K` |
| Explicar o último comando | `Cmd+Shift+E` | `Alt+Shift+E` |
| Corrigir o último comando | `Cmd+Shift+X` | `Alt+Shift+X` |
| Anexar o último comando | `Cmd+Shift+A` | `Alt+Shift+A` |

No painel: `Enter` envia, `Shift+Enter` quebra a linha, `Esc` para ou fecha.
As mesmas ações, mais **Copiar Saída do Último Comando** e **Nova Conversa**,
estão no menu **ChatCLI**.

Para trocar uma tecla, acrescente-a a `keymaps` no arquivo de configuração do terminal (`chatty.json` no Chatty, `hyper.json` no Hyper):

```json
"keymaps": {
  "chatcli:toggle-panel": "ctrl+alt+c"
}
```

## 10. Configuração

Em `config.chatcli` no mesmo arquivo. Tudo opcional:

```json
"config": {
  "chatcli": {
    "defaultMode": "chat",
    "nlPrefix": "# ",
    "panelWidth": 480,
    "locale": "pt"
  }
}
```

Sem `locale`, o painel segue o idioma escolhido no menu **Idioma** do
Chatty, ou o do sistema. O [README](../README_PT.md#configuração) tem a lista completa. A largura do
painel também muda arrastando a borda esquerda.

## Quando algo não funciona

- **O painel mostra o roteiro de instalação, mas o ChatCLI está instalado.**
  Ele não está no `PATH` do seu shell de login. Informe o caminho completo em
  `chatcli.binary`.
- **O agente responde com erro de autenticação.** O ChatCLI não tem provedor
  configurado: rode `chatcli` no terminal e entre.
- **Não aparecem barras nem etiquetas nos comandos.** Os blocos precisam de
  zsh ou bash, iniciados sem `shellArgs` personalizados. Dentro de `ssh` ou
  `tmux` eles não são rastreados.
- **O `# ` não faz nada no bash.** Precisa de bash 4 ou mais novo; o macOS
  traz o 3.2. Use `Cmd+Shift+K`.
- **Uma alteração que fiz no plugin não aparece.** Reinicie o terminal.
