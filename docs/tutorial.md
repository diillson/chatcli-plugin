# Tutorial: ChatCLI in your terminal

> Em português: [tutorial.pt.md](tutorial.pt.md)

Ten minutes, from installing the plugin to having the agent fix a failed
command and change code for you. Keys are shown for macOS; on Linux and
Windows use `Alt` where it says `Cmd`.

- [1. Install](#1-install)
- [2. Set up ChatCLI from the terminal](#2-set-up-chatcli-from-the-terminal)
- [3. Command blocks](#3-command-blocks)
- [4. A command from a description](#4-a-command-from-a-description)
- [5. Fix a command that failed](#5-fix-a-command-that-failed)
- [6. Give the agent a task](#6-give-the-agent-a-task)
- [7. Slash commands and modes](#7-slash-commands-and-modes)
- [8. Attach a command to your next message](#8-attach-a-command-to-your-next-message)
- [9. Everything from the keyboard](#9-everything-from-the-keyboard)
- [10. Settings](#10-settings)
- [When something does not work](#when-something-does-not-work)

## 1. Install

**Using [Chatty](https://github.com/diillson/chatty)?** The plugin is built in:
install Chatty, open it and go to step 2.

**Using Hyper?** Open Hyper's config (**Hyper → Preferences**, or `Cmd+,`) and add the plugin
to `plugins`:

```json
"plugins": ["chatcli-plugin"]
```

Save and restart Hyper.

Either way, a `chatcli` button appears in the corner of the
window, and a **ChatCLI** menu in the menu bar.

## 2. Set up ChatCLI from the panel

The plugin is the window; [ChatCLI](https://github.com/diillson/chatcli) is
the agent behind it. If it is already installed and configured, skip to the
next step.

If it is not, open the panel (`Cmd+Shift+L` or the `chatcli` button):

![The setup guide in the panel](img/en/setup.png)

**Install.** Press **Install ChatCLI**. The panel downloads the latest release
for your system, checks it against the published SHA-256, puts it in
`~/.chatcli/bin` and connects. Prefer Homebrew or Go? The commands are right
below, each with a **Run** button that executes it in the terminal on the
left; the panel connects on its own when the install finishes.

**Choose a provider.** ChatCLI needs one model provider to answer. When none
is configured, the panel asks for it:

![Choosing the model provider in the panel](img/en/providers.png)

Pick one of the fifteen providers. For Anthropic, OpenAI and GitHub Copilot
you can **sign in with your account**: the card gives the two commands, each
with a **Run** button. For the others, paste the API key. **Save and connect**
stores the choice in `~/.chatcli/.env`, readable only by you (or in the file
`$CHATCLI_DOTENV` names), and restarts the agent on it.

The ⚙ button at the top of the panel, or **ChatCLI → Model Provider…** in the
menu, opens the same card later to change provider. It opens on what is stored
and in use, and also sets the model of the provider and the most tokens of an
answer; a key that is already stored is kept when its field is left empty:

![The card opened on what is stored](img/en/model.png)

**Updates.** Each time the panel connects, it checks whether a newer ChatCLI
was released and runs ChatCLI's own updater (`chatcli update`), which updates
through the channel it was installed by: Homebrew, `go install` or the
release binary. A conversation under way is not interrupted; the next one
uses the new version. When the updater cannot do it alone, the panel says so
and offers the command. With `"autoUpdate": false` the panel only tells you
about the new version.

## 3. Command blocks

Use the terminal as always. Every command you run becomes a block: a bar on
the left, green or red, and a label on the right with the exit code and how
long it took.

Move the mouse over the label and the actions appear:

![Blocks with the actions of a failed command](img/en/blocks.png)

| Action | What it does |
| --- | --- |
| **Explain** | Sends the command and its output to the agent and asks what happened |
| **Fix** | Only on failed commands: asks for the corrected command |
| **Attach** | Hangs the command and its output on your next message, without sending anything yet |
| **Copy output** | Copies what the command printed |

Blocks need zsh or bash. Nothing is written to your `.zshrc` or `.bashrc`.

## 4. A command from a description

At the prompt, type `# ` followed by what you want, in your own words:

![A description typed at the prompt](img/en/describe.png)

Press Enter. The line is not executed. A moment later the command is typed at
the prompt for you:

![The generated command waiting at the prompt](img/en/command.png)

Read it, change it if you want, and press Enter to run it — or `Ctrl+U` to
throw it away. Nothing runs without you.

The request belongs to the same conversation as the panel. If you gave the
agent a value there (a port, a file name, a token), `# ` requests can refer to
it; the request and the command show up in the panel; and once the command has
run, its result waits there as an attachment, so you can just ask why it
failed.

In a shell without this (PowerShell, fish), or when you prefer a box, press
`Cmd+Shift+K`:

![The description box](img/en/ask.png)

## 5. Fix a command that failed

`./deploy.sh staging` failed above. Move the mouse over its label and click
**Fix** (or press `Cmd+Shift+X` for the last command). The panel opens with
the command attached and the answer:

![The agent explains the failure and proposes the fix](img/en/fix.png)

Code blocks in an answer have three buttons:

- **Copy** copies the code.
- **Insert** types it at the prompt, for you to review.
- **Run** executes it in the terminal.

## 6. Give the agent a task

The panel is the full ChatCLI agent, working in the directory of your
terminal. Ask for something that takes several steps:

![The agent works and asks for permission](img/en/permission.png)

You follow what it does as it happens: what it is thinking, the files it reads
and edits, and the plan. When it wants to do something sensitive, such as
running a command, it stops and asks. **Allow once** lets this one through,
**Always allow** stops asking for this kind of action, **Reject** refuses it.

When it finishes, it reports what changed:

![The result of the task](img/en/result.png)

`Esc` stops a request that is running. The `+` at the top starts a new
conversation in the current directory of the terminal.

## 7. Slash commands and modes

Type `/` in the panel to see ChatCLI's commands; keep typing to filter, and
press `Tab` or `Enter` to complete:

![Slash commands in the panel](img/en/slash.png)

They are the same commands as in ChatCLI itself: `/switch` and `/model` to
change provider and model, `/session` to save and load conversations, `/cost`,
`/compact`, and the rest.

Keep typing after a command and the panel follows you: its subcommands, each
with what it does, then its flags and values. `Tab` completes the highlighted
suggestion.

![The subcommands of /session](img/en/subcommands.png)

![The flags of /switch](img/en/flags.png)

The `@` commands complete anywhere in a message; `@file` goes on to the files
of the directory the agent works in:

![@file completing the files of a folder](img/en/at-file.png)

`@command <command>` runs a shell command in the agent's directory. The panel
asks first, and the output stays in the conversation for the questions that
follow:

![@command asks before it runs](img/en/at-command-permission.png)

![The output of the command in the conversation](img/en/at-command.png)

Completing past the command name and `@command` need a ChatCLI newer than
1.248.1.

The selector at the top of the panel changes the mode:

- **Coder** is the autonomous engineering loop: it reads, edits and runs.
- **Chat** is a conversation, with no tools.
- **Agent** goes step by step.

## 8. Attach a command to your next message

To ask your own question about a command, attach it first: **Attach** on its
label, or `Cmd+Shift+A` for the last one. It shows up above the message box:

![A command attached to the next message](img/en/attach.png)

Write the question and send. The command and its output go along. The `×`
removes an attachment.

## 9. Everything from the keyboard

| Action | macOS | Linux and Windows |
| --- | --- | --- |
| Open or close the panel | `Cmd+Shift+L` | `Alt+Shift+L` |
| Command from a description | `Cmd+Shift+K` | `Alt+Shift+K` |
| Explain the last command | `Cmd+Shift+E` | `Alt+Shift+E` |
| Fix the last command | `Cmd+Shift+X` | `Alt+Shift+X` |
| Attach the last command | `Cmd+Shift+A` | `Alt+Shift+A` |

In the panel: `Enter` sends, `Shift+Enter` breaks the line, `Esc` stops or
closes. The same actions, plus **Copy Output of Last Command** and **New
Conversation**, are in the **ChatCLI** menu.

To change a key, add it to `keymaps` in the terminal's config file (`chatty.json` in Chatty, `hyper.json` in Hyper):

```json
"keymaps": {
  "chatcli:toggle-panel": "ctrl+alt+c"
}
```

## 10. Settings

Under `config.chatcli` in the same file. All optional:

```json
"config": {
  "chatcli": {
    "defaultMode": "chat",
    "nlPrefix": "# ",
    "panelWidth": 480,
    "locale": "en"
  }
}
```

Without `locale`, the panel follows the language chosen in Chatty's
**Language** menu, or the system's. The [README](../README.md#settings) has the full list. The panel's width can
also be changed by dragging its left edge.

## When something does not work

- **The panel shows the setup guide but ChatCLI is installed.** It is not on
  the `PATH` of your login shell. Set its full path in `chatcli.binary`.
- **The agent answers with an authentication error.** ChatCLI has no provider
  configured: run `chatcli` in the terminal and sign in.
- **No bars or labels on commands.** Blocks need zsh or bash, started without
  custom `shellArgs`. Inside `ssh` or `tmux` they are not tracked.
- **`# ` does nothing in bash.** It needs bash 4 or newer; macOS ships 3.2.
  Use `Cmd+Shift+K`.
- **A change I made to the plugin does not show up.** Restart the terminal.
