# chatcli-plugin

O [ChatCLI](https://github.com/diillson/chatcli) dentro do seu terminal: embutido no
[Chatty](https://github.com/diillson/chatty) e instalável no [Hyper](https://github.com/quine-global/hyper).

> Read in English: [README.md](README.md)

O plugin liga o terminal a um agente do ChatCLI rodando ao lado, de modo que o
agente enxerga o que você executou e você age sobre o que ele responde sem sair
da janela.

## O que ele faz

- **Blocos de comando.** Cada comando executado no prompt vira um bloco: uma
  barra lateral e uma etiqueta mostram se deu certo, o código de saída e quanto
  tempo levou.
- **Comandos a partir de uma descrição.** Digite `# ` seguido do que você quer
  (`# achar arquivos maiores que 100 MB aqui`) e aperte Enter. A linha não é
  executada; o comando gerado volta digitado no prompt para você revisar,
  editar e executar. O pedido é um turno da conversa do painel: o agente usa o
  que você já disse lá (`# chamar o endpoint com aquele token`), e o pedido e
  o comando ficam no painel para as perguntas seguintes.
- **Explicar e corrigir.** Passe o mouse em um bloco e escolha *Explicar* ou
  *Corrigir*: o comando, o código de saída, o diretório e a saída vão para o
  agente.
- **Painel do agente.** Um painel lateral com o agente completo do ChatCLI
  (modos coder, chat e agent): respostas em streaming, chamadas de ferramenta,
  o plano, pedidos de permissão para ações sensíveis, cancelamento e todos os
  comandos de barra que o ChatCLI expõe (`/switch`, `/model`, `/session`, …).
  A caixa de mensagem completa enquanto você digita: o comando, depois os
  subcomandos, flags e valores dele, e os comandos com `@` (`@file` com os
  caminhos, `@command`) em qualquer ponto da mensagem.
- **Roteiro de instalação.** Em uma máquina sem o ChatCLI, o painel mostra como
  instalar e configurar, com os comandos a um clique do terminal.
- **Código executável.** Blocos de código shell nas respostas têm *Copiar*,
  *Inserir* (digita no prompt) e *Executar*.

Interface em inglês e português do Brasil, seguindo o idioma do sistema.

## Requisitos

- [Chatty](https://github.com/diillson/chatty), que já vem com o plugin, ou
  Hyper 4 (o [fork quine-global](https://github.com/quine-global/hyper) é o
  mantido), no macOS, Linux ou Windows
- ChatCLI 1.247 ou mais novo. Se não estiver instalado, o painel instala para
  você (a última release, conferida com o SHA-256 publicado) e pergunta qual
  provedor de modelo usar
- zsh ou bash para os blocos de comando e os pedidos com `# ` (o painel e o
  `Cmd+Shift+K` funcionam com qualquer shell, inclusive PowerShell e fish). No
  Windows os blocos de comando ainda não estão disponíveis; o painel e o
  `Alt+Shift+K` estão

## Instalar

### Chatty

Nada a instalar: o [Chatty](https://github.com/diillson/chatty/releases/latest)
é o terminal feito para o ChatCLI e traz este plugin embutido. O arquivo de
configuração dele é o `chatty.json` (Chatty → Preferences), onde entram as
opções abaixo.

### Hyper

Acrescente o plugin a `plugins` no `hyper.json` do Hyper (Hyper → Preferences)
e reinicie o Hyper:

```json
"plugins": ["chatcli-plugin"]
```

O Hyper baixa do npm e mantém atualizado. Pelo terminal,
`hyper i chatcli-plugin` faz o mesmo.

Para instalar uma release direto do GitHub:

```json
"plugins": ["chatcli-plugin#https://github.com/diillson/chatcli-plugin/releases/latest/download/chatcli-plugin.tgz"]
```

Primeira vez? O [tutorial](docs/tutorial.pt.md) mostra tudo com capturas de
tela.

## Instalar a partir do repositório

É preciso Node.js 22.18 ou mais novo para compilar.

```sh
npm install
npm run build
npm run link      # registra o repositório na configuração do Hyper
```

Reinicie o Hyper. `npm run unlink` remove. Depois de recompilar, reinicie o
Hyper para carregar a nova versão.

`npm run link` acrescenta `chatcli-plugin` a `localPlugins` no `hyper.json` do
Hyper e cria o link do repositório em `plugins/local`. O Hyper precisa ter sido
aberto uma vez para que a configuração exista.

## ChatCLI: instalação, provedor e atualizações

O painel cuida do agente com que conversa:

- **Instalação.** Sem o ChatCLI na máquina, o painel oferece **Instalar o
  ChatCLI**: baixa a última release para o sistema, confere com o SHA-256
  publicado e coloca em `~/.chatcli/bin`. Os comandos do Homebrew e do Go
  também são oferecidos, com um botão **Executar**.
- **Provedor.** Sem provedor de modelo configurado, o painel pede um dos
  quinze que o ChatCLI suporta: entrada pela conta (Anthropic, OpenAI, GitHub
  Copilot) ou chave de API, guardada no `.env` do próprio ChatCLI com acesso
  só para você. O botão ⚙ e **ChatCLI → Provedor de Modelo…** trocam depois.
- **Modelo e limites.** O mesmo cartão define o modelo do provedor (com a
  lista que o ChatCLI conhece para ele) e o máximo de tokens por resposta. Ele
  abre com o que já está guardado: o provedor e o modelo em uso, e uma chave
  que já existe é mantida quando o campo fica vazio.
- **Um lugar só para tudo.** O que o cartão salva vai para o arquivo `.env`
  que o ChatCLI lê, o mesmo que o `chatcli` usa no terminal, alterando só as
  linhas que ele define e deixando todas as outras como estão. O arquivo é
  encontrado do jeito que o ChatCLI encontra: o que `CHATCLI_DOTENV` aponta,
  senão o `.env` do diretório do ChatCLI (`~/.chatcli`, ou o que
  `CHATCLI_STATE_DIR` aponta), senão `~/.env`. Chaves de API nunca são
  escritas no arquivo de configuração do terminal.
- **Variáveis exportadas pelo seu shell.** O agente inicia com o que os
  arquivos de inicialização do shell exportam (`.zshrc`, `.zprofile`,
  `.bashrc`, …), então uma chave ou um modelo exportado ali funciona sem nada
  guardado: o cartão mostra a chave como presente e não a pede. Para o ChatCLI
  uma variável exportada prevalece sobre o arquivo `.env`, e o cartão avisa
  quando o que você está salvando seria sobreposto. Uma conversa nova (＋) lê
  esses arquivos de novo. Uma variável exportada à mão em uma aba do terminal
  pertence só àquela aba: o `chatcli` executado ali a enxerga, o painel não.
- **Atualizações.** Quando sai um ChatCLI mais novo, o painel roda o
  atualizador do próprio ChatCLI (`chatcli update`), pelo mesmo canal da
  instalação. Uma conversa em andamento mantém o agente. `"autoUpdate": false`
  transforma isso em um aviso.

## Teclas

| Ação | macOS | Linux e Windows |
| --- | --- | --- |
| Abrir ou fechar o painel | `Cmd+Shift+L` | `Alt+Shift+L` |
| Comando a partir de uma descrição (qualquer shell) | `Cmd+Shift+K` | `Alt+Shift+K` |
| Explicar o último comando | `Cmd+Shift+E` | `Alt+Shift+E` |
| Corrigir o último comando | `Cmd+Shift+X` | `Alt+Shift+X` |
| Anexar o último comando e a saída à próxima mensagem | `Cmd+Shift+A` | `Alt+Shift+A` |
| Copiar a saída do último comando | só pelo menu | só pelo menu |

As mesmas ações estão no menu **ChatCLI**. Para trocar uma tecla, defina-a em
`keymaps` no arquivo de configuração do terminal (`chatty.json` ou `hyper.json`), por exemplo `"chatcli:toggle-panel": "ctrl+alt+c"`.
Os comandos são `chatcli:toggle-panel`, `chatcli:ask-command`,
`chatcli:explain-last`, `chatcli:fix-last`, `chatcli:attach-last`,
`chatcli:copy-last-output` e `chatcli:new-chat`.

No painel: Enter envia, Shift+Enter quebra a linha, Esc para um pedido em
andamento ou fecha o painel, `/` lista os comandos. Com sugestões na tela, Tab
completa a que está destacada e as setas percorrem a lista.

## Configuração

Em `config.chatcli` no `chatty.json` ou no `hyper.json`. Todas as chaves são opcionais.

| Chave | Padrão | Significado |
| --- | --- | --- |
| `binary` | `"chatcli"` | Executável do ChatCLI: um nome procurado no `PATH` ou um caminho absoluto |
| `env` | `{}` | Variáveis de ambiente extras para o processo do ChatCLI |
| `shellIntegration` | `true` | Carrega os ganchos de shell que marcam os limites dos comandos |
| `nlPrefix` | `"# "` | Prefixo de um pedido descrito no prompt; `""` desliga |
| `defaultMode` | `"coder"` | Modo de uma conversa nova: `coder`, `chat` ou `agent` |
| `panelWidth` | `420` | Largura inicial do painel em pixels (arraste a borda para redimensionar) |
| `blockActions` | `true` | Desenha a barra e a etiqueta nos comandos concluídos |
| `maxContextLines` | `300` | Máximo de linhas da saída de um comando enviadas ao agente (o final é mantido) |
| `autoUpdate` | `true` | Atualiza o ChatCLI com o atualizador dele quando sai uma release mais nova; `false` só avisa |
| `provider` | `""` | Provedor de modelo com que o ChatCLI responde (`OPENAI`, `CLAUDEAI`, `GOOGLEAI`, …); vazio deixa a escolha para o cartão do painel |
| `model` | `""` | Modelo desse provedor; vazio deixa a escolha para o cartão |
| `maxTokens` | `0` | Máximo de tokens por resposta; `0` deixa a escolha para o cartão |
| `locale` | `"auto"` | Idioma do painel e do menu dele: `en`, `pt`, ou `auto` para seguir o idioma do terminal (menu **Idioma** do Chatty) e, sem ele, o do sistema |

`provider`, `model` e `maxTokens` são escritos no `.env` do ChatCLI toda vez
que o agente inicia, para que o arquivo de configuração do terminal, o painel e
o `chatcli` no terminal concordem; o cartão passa a mostrá-los como fixos.
Deixe-os de fora para escolher no cartão. Um idioma escolhido para o painel
(`locale`, ou o menu **Idioma** do Chatty) também é o do agente, a menos que
`CHATCLI_LANG` esteja definido para o ChatCLI. Sem idioma escolhido, o agente
segue o `LANG`/`LC_ALL` que o seu shell exporta e, quando o shell não indica
idioma (terminal aberto pela área de trabalho), o do sistema.

## Como funciona

**Agente.** Cada janela inicia `chatcli acp` no primeiro uso e conversa com ele
pelo Agent Client Protocol (JSON-RPC em stdin/stdout). O processo roda com o
ambiente do seu shell de login, então enxerga o mesmo `PATH` e as mesmas chaves
de API de uma sessão de terminal, mesmo quando o Hyper foi aberto pelo Dock.
Ele começa no diretório do terminal ativo; *Nova conversa* o reinicia no
diretório atual.

**Ganchos de shell.** Os limites dos comandos vêm de ganchos carregados no zsh
e no bash sem editar seus arquivos de inicialização: o zsh é apontado para o
`ZDOTDIR` do plugin, que carrega os seus arquivos e depois restaura a variável;
o bash recebe um `--init-file` que primeiro carrega o seu profile. Os ganchos
emitem sequências privadas `OSC 7773`. Cada sessão tem um nonce aleatório que
as sequências precisam carregar, então um programa que imprime bytes
arbitrários (um `cat` de arquivo não confiável, um host remoto) não consegue
forjar um bloco nem um pedido.

**O que o agente recebe.** Só o que você envia: sua mensagem, a plataforma, o
shell e o diretório do terminal ativo, e os blocos que você anexar. A saída do
terminal não é enviada por conta própria. Quando um comando escrito a partir
de uma descrição termina, o resultado dele entra no painel como anexo, à vista
e removível, e segue com a sua próxima mensagem; é assim que "por que
falhou?" é respondido sem nenhum clique.

**Execução.** Um comando gerado é apenas digitado no prompt. *Executar* em um
bloco de código roda porque você clicou. Ações que o agente toma por conta
própria passam pelas regras de permissão do ChatCLI e mostram um pedido no
painel.

## Limites conhecidos

- fish e outros shells ainda não têm blocos de comando nem pedidos com `# `;
  use `Cmd+Shift+K` e o painel.
- Pedidos com `# ` no bash exigem bash 4 ou mais novo (o macOS traz o 3.2).
- Blocos não são rastreados dentro de `ssh`, `tmux` ou outros shells aninhados.
- Uma sessão de bash iniciada com `shellArgs` personalizados fica sem ganchos.
- O ChatCLI mantém uma cópia salva rotativa de cada sessão ACP (`mcp-…`); a
  conversa do painel, com os pedidos descritos, é uma delas.

## Desenvolvimento

```sh
npm run check     # tipos, testes unitários, build
npm run e2e       # dirige um Hyper real com configuração descartável e um agente roteirizado
```

`npm run e2e` abre uma janela do Hyper por cerca de meio minuto e grava
capturas em `.e2e/shots`. `HYPER_APP`, `E2E_SHELL`, `E2E_REAL_HOME` e
`E2E_BINARY` estão descritos no topo de `scripts/e2e.mjs`.

## Licença

Apache-2.0
