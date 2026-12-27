// Decides how a terminal session gets the shell hooks, without editing any of
// the user's startup files: zsh is redirected through ZDOTDIR, bash through
// --init-file.

// Plans exist only for Unix shells, so paths are always POSIX ones.
import {posix} from 'node:path';

const {basename, join} = posix;

import type {ShellKind} from '../shared/protocol.ts';

export interface IntegrationPlan {
  kind: ShellKind;
  /** Replacement arguments for the shell; undefined keeps the session's own. */
  shellArgs?: string[];
  /** bash only: the session was a login shell, so the profile files are loaded by the init file. */
  login?: boolean;
}

const bashArgsAllowed = new Set(['--login', '-l', '-i']);

export function planIntegration(
  shell: string,
  shellArgs: readonly string[] | undefined,
  platform: NodeJS.Platform,
  shellDir: string
): IntegrationPlan | null {
  if (platform === 'win32') {
    return null;
  }
  const name = basename(shell).toLowerCase();
  const args = shellArgs ?? ['--login'];
  if (name === 'zsh') {
    // With startup files disabled there is nothing to hook into.
    if (args.some((a) => a === '-f' || a === '--no-rcs' || a === '-d' || a === '--no-globalrcs')) {
      return null;
    }
    return {kind: 'zsh'};
  }
  if (name === 'bash') {
    // --init-file replaces the startup sequence, so it is only used when the
    // arguments are the plain ones whose behavior the init file reproduces.
    if (!args.every((a) => bashArgsAllowed.has(a))) {
      return null;
    }
    const login = args.includes('--login') || args.includes('-l');
    return {kind: 'bash', login, shellArgs: ['--init-file', join(shellDir, 'integration.bash'), '-i']};
  }
  return null;
}

export interface EnvOptions {
  shellDir: string;
  nonce: string;
  nlPrefix: string;
}

/** Environment additions for a session that follows the given plan. */
export function integrationEnv(
  plan: IntegrationPlan,
  baseEnv: Record<string, string | undefined>,
  options: EnvOptions
): Record<string, string> {
  const env: Record<string, string> = {
    CHATCLI_HYPER_NONCE: options.nonce,
    CHATCLI_HYPER_NL_PREFIX: options.nlPrefix
  };
  if (plan.kind === 'zsh') {
    const ours = join(options.shellDir, 'zsh');
    const userDir = baseEnv.ZDOTDIR;
    // A nested terminal already points at our directory: keep the user's value.
    if (userDir && userDir !== ours) {
      env.CHATCLI_HYPER_USER_ZDOTDIR = userDir;
      env.CHATCLI_HYPER_ZDOTDIR_WAS_SET = '1';
    }
    env.ZDOTDIR = ours;
  } else if (plan.login) {
    env.CHATCLI_HYPER_LOGIN = '1';
  }
  return env;
}
