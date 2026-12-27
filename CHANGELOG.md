# Changelog

## 0.1.1

- bash: prompt hooks added by other startup scripts (systemd's shell
  integration on Linux, for one) are no longer taken for commands.
- Windows: ChatCLI is found through `Path` in any case and in Go's bin
  directory.
- Published to npm: `"plugins": ["chatcli-plugin"]` installs it.

## 0.1.0

First release.

- Command blocks for zsh and bash, with status, exit code and duration.
- Commands from a description, at the prompt (`# `) or from a box.
- Explain, fix, attach and copy the output of any finished command.
- Agent panel over ChatCLI's ACP server: modes, slash commands, tool calls,
  plan, permission prompts, cancel.
- Setup guide in the panel when ChatCLI is not installed.
- English and Portuguese.
