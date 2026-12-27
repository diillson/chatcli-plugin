# Security

## Reporting

Please report vulnerabilities privately through
[GitHub security advisories](https://github.com/diillson/chatcli-plugin/security/advisories/new),
not in public issues. You will get an answer within a few days.

## What the plugin does with your data

- It starts the `chatcli` executable from your machine and talks to it over
  stdin/stdout. It opens no network connection of its own.
- The agent receives what you send: your message, the platform, shell and
  directory of the active terminal, and the commands you attach. Terminal
  output is never sent on its own.
- Commands generated from a description are typed at the prompt, not run.
  Actions the agent takes by itself go through ChatCLI's permission rules.
- The shell hooks are loaded without editing your startup files. Their
  sequences carry a per-session random nonce, so a program that prints
  arbitrary bytes cannot forge a command block or a request.

## Supported versions

The latest release.
