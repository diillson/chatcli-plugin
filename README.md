# chatcli-plugin

[ChatCLI](https://github.com/diillson/chatcli) inside your terminal: built into
[Chatty](https://github.com/diillson/chatty), and installable in [Hyper](https://github.com/quine-global/hyper).

> Leia em português: [README_PT.md](README_PT.md)

The plugin connects the terminal to a ChatCLI agent running beside it, so the
agent can see what you ran and you can act on what it answers without leaving
the window.

## What it does

- **Command blocks.** Every command run at the prompt becomes a block: a side
  bar and a chip show whether it succeeded, its exit code and how long it took.
- **Commands from a description.** Type `# ` followed by what you want
  (`# find files larger than 100 MB here`) and press Enter. The line is not
  executed; the generated command comes back typed at the prompt for you to
  review, edit and run. The request is a turn of the panel's conversation: the
  agent uses what you already told it there (`# call the endpoint with that
  token`), and the request and the command stay in the panel for the questions
  that follow.
- **Explain and fix.** Hover a block and choose *Explain* or *Fix*: the command,
  its exit code, directory and output go to the agent.
- **Agent panel.** A side panel with the full ChatCLI agent (coder, chat and
  agent modes): streamed answers, tool calls, the plan, permission prompts for
  sensitive actions, cancel, and every slash command ChatCLI exposes
  (`/switch`, `/model`, `/session`, …). The message box completes as you type:
  the command, then its subcommands, flags and values, and the `@` commands
  (`@file` with its paths, `@command`) anywhere in a message.
- **Setup guide.** On a machine without ChatCLI the panel shows how to install
  and configure it, with the commands one click away from the terminal.
- **Code you can run.** Shell code blocks in an answer have *Copy*, *Insert*
  (types it at the prompt) and *Run*.

Interface in English and Brazilian Portuguese, following the system language.

## Requirements

- [Chatty](https://github.com/diillson/chatty), which ships with the plugin, or
  Hyper 4 (the [quine-global fork](https://github.com/quine-global/hyper) is the
  maintained one), on macOS, Linux or Windows
- ChatCLI 1.247 or newer. If it is not installed, the panel installs it for
  you (the latest release, checked against its published SHA-256) and asks
  which model provider to use
- zsh or bash for command blocks and `# ` requests (the panel and
  `Cmd+Shift+K` work with any shell, PowerShell and fish included). On Windows
  command blocks are not available yet; the panel and `Alt+Shift+K` are

## Install

### Chatty

Nothing to install: [Chatty](https://github.com/diillson/chatty/releases/latest)
is the terminal made for ChatCLI and has this plugin built in. Its config file
is `chatty.json` (Chatty → Preferences), where the settings below go.

### Hyper

Add the plugin to `plugins` in Hyper's `hyper.json` (Hyper → Preferences) and
restart Hyper:

```json
"plugins": ["chatcli-plugin"]
```

Hyper downloads it from npm and keeps it up to date. From a terminal,
`hyper i chatcli-plugin` does the same.

To install a release straight from GitHub instead:

```json
"plugins": ["chatcli-plugin#https://github.com/diillson/chatcli-plugin/releases/latest/download/chatcli-plugin.tgz"]
```

New here? The [tutorial](docs/tutorial.md) walks through everything with
screenshots.

## Install from a checkout

Node.js 22.18 or newer is needed to build.

```sh
npm install
npm run build
npm run link      # registers the checkout in Hyper's config
```

Restart Hyper. `npm run unlink` removes it. After rebuilding, restart Hyper to
load the new build.

`npm run link` adds `chatcli-plugin` to `localPlugins` in Hyper's `hyper.json`
and links the checkout under `plugins/local`. Hyper must have been opened once
so that its config exists.

## ChatCLI: install, provider and updates

The panel takes care of the agent it talks to:

- **Install.** Without ChatCLI on the machine, the panel offers **Install
  ChatCLI**: it downloads the latest release for the system, checks it against
  the published SHA-256 and puts it in `~/.chatcli/bin`. The Homebrew and Go
  commands are offered too, with a **Run** button.
- **Provider.** With no model provider configured, the panel asks for one of
  the fifteen ChatCLI supports: an account sign-in (Anthropic, OpenAI, GitHub
  Copilot) or an API key, stored in ChatCLI's own `.env` with access for you
  only. The ⚙ button and **ChatCLI → Model Provider…** change it later.
- **Model and limits.** The same card sets the model of the provider (with the
  list ChatCLI knows for it) and the most tokens of an answer. It opens on what
  is already stored: the provider and model in use, and a key that is already
  there is kept when its field is left empty.
- **One place for it all.** What the card saves goes to the `.env` file ChatCLI
  reads, the same one `chatcli` uses in the terminal, changing only the lines
  it sets and leaving every other line as it is. The file is found the way
  ChatCLI finds it: the one `CHATCLI_DOTENV` names, else `.env` in ChatCLI's
  directory (`~/.chatcli`, or the one `CHATCLI_STATE_DIR` names), else
  `~/.env`. API keys are never written to the terminal's config file.
- **Variables exported by your shell.** The agent starts with what your
  shell's startup files export (`.zshrc`, `.zprofile`, `.bashrc`, …), so a key
  or a model exported there works with nothing stored: the card shows the key
  as present and does not ask for it. For ChatCLI an exported variable wins
  over the `.env` file, and the card says so when what you are saving would be
  overridden. A new conversation (＋) reads those files again. A variable
  exported by hand in one terminal tab belongs to that tab only: `chatcli` run
  there sees it, the panel does not.
- **Updates.** When a newer ChatCLI is released, the panel runs ChatCLI's own
  updater (`chatcli update`), through the channel it was installed by. A
  conversation under way keeps its agent. `"autoUpdate": false` turns this
  into a notice.

## Keys

| Action | macOS | Linux and Windows |
| --- | --- | --- |
| Toggle the panel | `Cmd+Shift+L` | `Alt+Shift+L` |
| Command from a description (any shell) | `Cmd+Shift+K` | `Alt+Shift+K` |
| Explain the last command | `Cmd+Shift+E` | `Alt+Shift+E` |
| Fix the last command | `Cmd+Shift+X` | `Alt+Shift+X` |
| Attach the last command and its output to the next message | `Cmd+Shift+A` | `Alt+Shift+A` |
| Copy the output of the last command | menu only | menu only |

The same actions are in the **ChatCLI** menu. To change a key, set it under
`keymaps` in the terminal's config file (`chatty.json` or `hyper.json`), for example `"chatcli:toggle-panel": "ctrl+alt+c"`.
The commands are `chatcli:toggle-panel`, `chatcli:ask-command`,
`chatcli:explain-last`, `chatcli:fix-last`, `chatcli:attach-last`,
`chatcli:copy-last-output` and `chatcli:new-chat`.

In the panel: Enter sends, Shift+Enter breaks the line, Esc stops a running
request or closes the panel, `/` lists commands. While suggestions show, Tab
completes the highlighted one and the arrows move through them.

## Settings

Under `config.chatcli` in `chatty.json` or `hyper.json`. Every key is optional.

| Key | Default | Meaning |
| --- | --- | --- |
| `binary` | `"chatcli"` | ChatCLI executable: a name looked up in `PATH`, or an absolute path |
| `env` | `{}` | Extra environment variables for the ChatCLI process |
| `shellIntegration` | `true` | Load the shell hooks that mark command boundaries |
| `nlPrefix` | `"# "` | Prefix of a described request at the prompt; `""` turns it off |
| `defaultMode` | `"coder"` | Mode of a new conversation: `coder`, `chat` or `agent` |
| `panelWidth` | `420` | Initial panel width in pixels (drag its edge to resize) |
| `blockActions` | `true` | Draw the bar and chip on finished commands |
| `maxContextLines` | `300` | Most output lines of a command sent to the agent (the end is kept) |
| `autoUpdate` | `true` | Update ChatCLI with its own updater when a newer release exists; `false` only tells you about it |
| `provider` | `""` | Model provider ChatCLI answers with (`OPENAI`, `CLAUDEAI`, `GOOGLEAI`, …); empty leaves the choice to the panel's card |
| `model` | `""` | Model of that provider; empty leaves the choice to the card |
| `maxTokens` | `0` | Most tokens of an answer; `0` leaves the choice to the card |
| `locale` | `"auto"` | Language of the panel and its menu: `en`, `pt`, or `auto` to follow the terminal's language (Chatty's **Language** menu) and, without one, the system |

`provider`, `model` and `maxTokens` are written to ChatCLI's `.env` each time
the agent starts, so the terminal's config file, the panel and `chatcli` in the
terminal agree; the card then shows them as fixed. Leave them out to choose in
the card. A language chosen for the panel (`locale`, or Chatty's **Language**
menu) is also the agent's, unless `CHATCLI_LANG` is set for ChatCLI. With none
chosen, the agent follows the `LANG`/`LC_ALL` your shell exports and, when the
shell names no language (a terminal opened from the desktop), the system's.

## How it works

**Agent.** Each window starts `chatcli acp` on first use and talks to it over
the Agent Client Protocol (JSON-RPC on stdin/stdout). The process runs with the
environment of your login shell, so it sees the same `PATH` and API keys as a
terminal session even when the terminal was opened from the Dock. It starts in the
directory of the active terminal; *New conversation* restarts it in the current
one.

**Shell hooks.** Command boundaries come from hooks loaded into zsh and bash
without editing your startup files: zsh is pointed at the plugin's `ZDOTDIR`,
which loads your own files and then restores the variable; bash gets an
`--init-file` that first loads your profile. The hooks emit private `OSC 7773`
sequences. Each session has a random nonce that the sequences must carry, so a
program that prints arbitrary bytes (a `cat` of an untrusted file, a remote
host) cannot forge a block or a request.

**What the agent receives.** Only what you send: your message, the platform,
shell and directory of the active terminal, and the blocks you attach. Terminal
output is not sent on its own. When a command written from a description
finishes, its result is placed in the panel as an attachment, in sight and
removable, and goes with your next message; that is how "why did it fail?"
gets answered without a click.

**Running things.** A generated command is only typed at the prompt. *Run* on a
code block executes it because you clicked it. Actions the agent takes on its
own go through ChatCLI's permission rules and show a prompt in the panel.

## Known limits

- fish and other shells have no command blocks or `# ` requests yet; use
  `Cmd+Shift+K` and the panel.
- `# ` requests in bash need bash 4 or newer (macOS ships 3.2).
- Blocks are not tracked inside `ssh`, `tmux` or other nested shells.
- A bash session started with custom `shellArgs` is left without hooks.
- ChatCLI keeps a rolling saved copy of each ACP session (`mcp-…`); the
  panel's conversation, described requests included, is one of them.

## Development

```sh
npm run check     # types, unit tests, build
npm run e2e       # drives a real Hyper with a throwaway config and a scripted agent
```

`npm run e2e` opens a Hyper window for about half a minute and writes
screenshots to `.e2e/shots`. `TERMINAL_APP` (Chatty's or Hyper's executable), `E2E_BUILTIN`, `E2E_SHELL`, `E2E_REAL_HOME` and
`E2E_BINARY` are described at the top of `scripts/e2e.mjs`.

## License

Apache-2.0
