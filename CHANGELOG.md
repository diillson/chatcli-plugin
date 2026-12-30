# Changelog

## [0.5.1](https://github.com/diillson/chatcli-plugin/compare/v0.5.0...v0.5.1) (2026-12-30)


### Bug Fixes

* **agent:** follow the system language when the shell names none ([#14](https://github.com/diillson/chatcli-plugin/issues/14)) ([1931693](https://github.com/diillson/chatcli-plugin/commit/1931693c4b0733d9cea76e320616c6a276a06686))

## [0.5.0](https://github.com/diillson/chatcli-plugin/compare/v0.4.0...v0.5.0) (2026-12-30)


### Features

* **panel:** complete whole lines and set the model from the provider card ([#11](https://github.com/diillson/chatcli-plugin/issues/11)) ([ab6855f](https://github.com/diillson/chatcli-plugin/commit/ab6855fc10e0ea92d47c178b27fee98c3a164aaa))


### Bug Fixes

* **panel:** send [@command](https://github.com/command) first so that ChatCLI runs it ([#13](https://github.com/diillson/chatcli-plugin/issues/13)) ([9cbd2d5](https://github.com/diillson/chatcli-plugin/commit/9cbd2d5990ed3f277048ca7a649882f3fe786669))

## [0.4.0](https://github.com/diillson/chatcli-plugin/compare/v0.3.2...v0.4.0) (2026-12-28)


### Features

* **i18n:** follow the language the terminal was set to ([#9](https://github.com/diillson/chatcli-plugin/issues/9)) ([1fc0433](https://github.com/diillson/chatcli-plugin/commit/1fc0433de41dd771e1806ae8a9aee8c8a5136284))


### Bug Fixes

* **panel:** keep the terminal's notices clear of the panel and the button ([#8](https://github.com/diillson/chatcli-plugin/issues/8)) ([49b2367](https://github.com/diillson/chatcli-plugin/commit/49b236747d1856ad63f5be84b7dbcd303921a5e6))

## [0.3.2](https://github.com/diillson/chatcli-plugin/compare/v0.3.1...v0.3.2) (2026-12-28)


### Bug Fixes

* **command:** write described commands inside the panel conversation ([#6](https://github.com/diillson/chatcli-plugin/issues/6)) ([1c8c34f](https://github.com/diillson/chatcli-plugin/commit/1c8c34f680b36797599dbc85a8ea8301eda83df7))

## [0.3.1](https://github.com/diillson/chatcli-plugin/compare/v0.3.0...v0.3.1) (2026-12-27)


### Bug Fixes

* **release:** accept the changelog heading the release tool writes ([e47d64f](https://github.com/diillson/chatcli-plugin/commit/e47d64f033184d2c5d504bc45406e29f6bf49b0b))

## [0.3.0](https://github.com/diillson/chatcli-plugin/compare/v0.2.0...v0.3.0) (2026-12-27)


### Features

* **setup:** install ChatCLI, choose the model provider and keep it updated from the panel ([911ae04](https://github.com/diillson/chatcli-plugin/commit/911ae04d38bb0976867fd77b43d09265a9c36c45))

## 0.2.0

- New look, following ChatCLI's logo: its teal-to-blue prompt is the brand
  mark (button, panel header) in place of the orange diamond, on a matching
  dark palette.
- [Chatty](https://github.com/diillson/chatty), the terminal made for ChatCLI,
  ships with this plugin; the docs and the tutorial screenshots now show it.
- The "ChatCLI was not found" message no longer names one terminal.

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
