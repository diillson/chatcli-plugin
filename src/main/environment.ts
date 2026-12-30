// Finding the ChatCLI executable and the environment to run it in.
//
// A terminal opened from the Dock or Finder inherits a bare environment:
// neither the PATH nor the API keys the user exports in their shell startup
// files. The agent must run with the same environment a shell session has, so
// it is read once from an interactive login shell.

import {execFile} from 'node:child_process';
import {existsSync, statSync} from 'node:fs';
import {homedir} from 'node:os';
import {posix, win32} from 'node:path';

const marker = '__CHATCLI_HYPER_ENV__';

export function parseEnvDump(stdout: string): Record<string, string> | null {
  const start = stdout.lastIndexOf(marker);
  if (start < 0) {
    return null;
  }
  const body = stdout.slice(start + marker.length);
  const env: Record<string, string> = {};
  for (const entry of body.split('\0')) {
    const text = entry.replace(/^\n/, '');
    const eq = text.indexOf('=');
    if (eq > 0 && /^[A-Za-z_][A-Za-z0-9_]*$/.test(text.slice(0, eq))) {
      env[text.slice(0, eq)] = text.slice(eq + 1);
    }
  }
  return Object.keys(env).length > 0 ? env : null;
}

/** Variables that describe the shell that produced the dump, not the user. */
function withoutShellNoise(env: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (key.startsWith('CHATCLI_HYPER_') || key === '_' || key === 'SHLVL' || key === 'PWD' || key === 'OLDPWD') {
      continue;
    }
    out[key] = value;
  }
  return out;
}

let cached: Promise<Record<string, string>> | null = null;

function processEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === 'string') {
      env[key] = value;
    }
  }
  return env;
}

/**
 * The user's shell environment, as a new terminal would have it (what the
 * shell's startup files export); falls back to this process's own. It is read
 * once and kept; `fresh` reads it again, for what was edited in those files
 * since.
 */
export function shellEnvironment(fresh = false): Promise<Record<string, string>> {
  if (cached && !fresh) {
    return cached;
  }
  cached = new Promise((resolve) => {
    const fallback = processEnv();
    if (process.platform === 'win32') {
      resolve(fallback);
      return;
    }
    const shell = process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/sh');
    const child = execFile(
      shell,
      ['-ilc', `printf '%s' '${marker}'; command env -0`],
      {timeout: 8000, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8', env: withoutShellNoise(fallback)},
      (error, stdout) => {
        const parsed = error ? null : parseEnvDump(stdout);
        resolve(parsed ? withoutShellNoise(parsed) : fallback);
      }
    );
    child.stdin?.end();
  });
  return cached;
}

function isExecutableFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

export interface FindOptions {
  env: Record<string, string>;
  home?: string;
  platform?: NodeJS.Platform;
  exists?: (path: string) => boolean;
  /** Look only where the shell would: the PATH, without the usual install locations. */
  pathOnly?: boolean;
}

/**
 * Resolves the configured executable to a path, or null when it is nowhere to
 * be found. A value with a path separator is taken as a path; a bare name is
 * searched in PATH and in the usual install locations.
 */
export function findBinary(binary: string, options: FindOptions): string | null {
  const home = options.home ?? homedir();
  const platform = options.platform ?? process.platform;
  const exists = options.exists ?? isExecutableFile;
  const windows = platform === 'win32';
  // Paths follow the rules of the platform asked about, not of this process.
  const path = windows ? win32 : posix;
  const names = windows && !/\.(exe|cmd|bat)$/i.test(binary) ? [binary + '.exe', binary] : [binary];
  const expandHome = (value: string) =>
    value === '~' || value.startsWith('~/') || (windows && value.startsWith('~\\')) ? path.join(home, value.slice(1)) : value;

  if (binary.includes('/') || (windows && binary.includes('\\')) || binary.startsWith('~')) {
    if (!path.isAbsolute(expandHome(binary))) {
      return null;
    }
    return names.map(expandHome).find((p) => exists(p)) ?? null;
  }

  // Windows spells the variable "Path", and its names are case-insensitive.
  const pathKey = windows ? Object.keys(options.env).find((k) => k.toUpperCase() === 'PATH') : 'PATH';
  const dirs = ((pathKey && options.env[pathKey]) || '').split(path.delimiter).filter((d) => d !== '');
  // Where the installers put it, for a PATH that predates the install.
  if (options.pathOnly) {
    // Nothing more: the answer is what typing the name at a prompt would find.
  } else if (windows) {
    dirs.push(path.join(home, 'go', 'bin'));
  } else {
    dirs.push('/opt/homebrew/bin', '/usr/local/bin', path.join(home, 'go', 'bin'), path.join(home, '.local', 'bin'), path.join(home, 'bin'));
  }
  if (!options.pathOnly) {
    // Where the panel's setup installs it; a copy the user installed wins.
    dirs.push(path.join(home, '.chatcli', 'bin'));
  }
  for (const dir of dirs) {
    for (const name of names) {
      const candidate = path.join(dir, name);
      if (exists(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}

export function directoryExists(path: string | undefined): path is string {
  return typeof path === 'string' && path !== '' && existsSync(path) && statSync(path).isDirectory();
}
