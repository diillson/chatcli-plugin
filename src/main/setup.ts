// What the panel's setup does on the machine: install ChatCLI from its
// release, verified against the published checksum; store the provider the
// user picked where ChatCLI reads it; ask which providers are usable; and
// keep ChatCLI up to date with its own updater.

import {execFile as nodeExecFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {request as httpsRequest} from 'node:https';
import {homedir} from 'node:os';
import {dirname, join} from 'node:path';

import {updateDotenv} from '../shared/dotenv.ts';
import {findProvider, parseProviderList, providerChoice} from '../shared/providers.ts';
import type {ProviderStatus, UpdateInfo, UpdateResult} from '../shared/protocol.ts';
import {CHATCLI_RELEASES, checksumFor, isNewer, releaseAsset, tagFromLocation} from '../shared/release.ts';

export interface HttpResponse {
  status: number;
  location?: string;
  body: Buffer;
}

export type HttpGet = (url: string, options: {method?: 'GET' | 'HEAD'; onProgress?: (received: number, total: number) => void}) => Promise<HttpResponse>;

export interface ExecResult {
  code: number;
  stdout: string;
  stderr: string;
}

export type Exec = (file: string, args: string[], options: {env: Record<string, string>; timeoutMs: number; cwd?: string}) => Promise<ExecResult>;

export interface SetupDeps {
  home?: string;
  platform?: string;
  arch?: string;
  http?: HttpGet;
  exec?: Exec;
  now?: () => number;
}

/** A failure the panel can explain; `code` selects the message. */
export class SetupError extends Error {
  readonly code: string;
  constructor(code: string, detail = '') {
    super(detail || code);
    this.code = code;
  }
}

const maxDownload = 400 * 1024 * 1024;
const requestTimeoutMs = 30000;

/** One HTTPS request; redirects are left to the caller. */
export const httpGet: HttpGet = (url, options) =>
  new Promise((resolve, reject) => {
    const req = httpsRequest(url, {method: options.method ?? 'GET', headers: {'User-Agent': 'chatcli-plugin', Accept: '*/*'}}, (res) => {
      const chunks: Buffer[] = [];
      let received = 0;
      const total = Number(res.headers['content-length'] ?? 0);
      res.on('data', (chunk: Buffer) => {
        received += chunk.length;
        if (received > maxDownload) {
          req.destroy(new Error('response too large'));
          return;
        }
        chunks.push(chunk);
        options.onProgress?.(received, total);
      });
      res.on('end', () => {
        const location = res.headers.location;
        resolve({status: res.statusCode ?? 0, location: typeof location === 'string' ? location : undefined, body: Buffer.concat(chunks)});
      });
      res.on('error', reject);
    });
    req.setTimeout(requestTimeoutMs, () => req.destroy(new Error('timed out')));
    req.on('error', reject);
    req.end();
  });

export const execFile: Exec = (file, args, options) =>
  new Promise((resolve) => {
    const child = nodeExecFile(
      file,
      args,
      {env: options.env, cwd: options.cwd, timeout: options.timeoutMs, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8', windowsHide: true},
      (error, stdout, stderr) => {
        const code = error ? (typeof (error as {code?: unknown}).code === 'number' ? ((error as {code: number}).code as number) : 1) : 0;
        resolve({code, stdout: String(stdout), stderr: String(stderr) || (error && code === 1 ? error.message : '')});
      }
    );
    child.stdin?.end();
  });

/** Downloads only from GitHub and the hosts its release links redirect to. */
function allowedHost(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && (u.hostname === 'github.com' || u.hostname.endsWith('.githubusercontent.com'));
  } catch {
    return false;
  }
}


const versionCheckEveryMs = 6 * 60 * 60 * 1000;

export class SetupService {
  private readonly home: string;
  private readonly platform: string;
  private readonly arch: string;
  private readonly http: HttpGet;
  private readonly exec: Exec;
  private readonly now: () => number;
  private latest: {tag: string; at: number} | null = null;
  private installing: Promise<string> | null = null;
  private updating: Promise<UpdateResult> | null = null;

  constructor(deps: SetupDeps = {}) {
    this.home = deps.home ?? homedir();
    this.platform = deps.platform ?? process.platform;
    this.arch = deps.arch ?? process.arch;
    this.http = deps.http ?? httpGet;
    this.exec = deps.exec ?? execFile;
    this.now = deps.now ?? Date.now;
  }

  /** Where the panel installs ChatCLI; the agent is also looked for here. */
  installDir(): string {
    return join(this.home, '.chatcli', 'bin');
  }

  installPath(): string {
    return join(this.installDir(), this.platform === 'win32' ? 'chatcli.exe' : 'chatcli');
  }

  /** True when a release binary exists for this machine. */
  canInstall(): boolean {
    return releaseAsset(this.platform, this.arch) !== null;
  }

  private async fetch(url: string, onProgress?: (received: number, total: number) => void): Promise<Buffer> {
    let current = url;
    for (let hop = 0; hop < 6; hop++) {
      if (!allowedHost(current)) {
        throw new SetupError('download', `unexpected address ${current}`);
      }
      const res = await this.http(current, {onProgress});
      if (res.status >= 300 && res.status < 400 && res.location) {
        current = new URL(res.location, current).toString();
        continue;
      }
      if (res.status !== 200) {
        throw new SetupError('download', `HTTP ${res.status}`);
      }
      return res.body;
    }
    throw new SetupError('download', 'too many redirects');
  }

  /**
   * Downloads the latest ChatCLI for this machine, checks it against the
   * release's checksums.txt and puts it in the install directory. Nothing is
   * left behind when the check fails.
   */
  install(onProgress: (percent: number) => void): Promise<string> {
    if (this.installing) {
      return this.installing;
    }
    this.installing = this.doInstall(onProgress).finally(() => {
      this.installing = null;
    });
    return this.installing;
  }

  private async doInstall(onProgress: (percent: number) => void): Promise<string> {
    const asset = releaseAsset(this.platform, this.arch);
    if (!asset) {
      throw new SetupError('unsupported', `${this.platform}/${this.arch}`);
    }
    const base = `${CHATCLI_RELEASES}/latest/download`;
    let checksums: Buffer;
    let binary: Buffer;
    try {
      checksums = await this.fetch(`${base}/checksums.txt`);
      binary = await this.fetch(`${base}/${asset}`, (received, total) => {
        if (total > 0) {
          onProgress(Math.min(99, Math.floor((received / total) * 100)));
        }
      });
    } catch (err) {
      throw err instanceof SetupError ? err : new SetupError('download', (err as Error).message);
    }
    const expected = checksumFor(checksums.toString('utf8'), asset);
    const actual = createHash('sha256').update(binary).digest('hex');
    if (!expected || expected !== actual) {
      throw new SetupError('checksum', asset);
    }
    const target = this.installPath();
    const staged = `${target}.download`;
    try {
      mkdirSync(dirname(target), {recursive: true});
      writeFileSync(staged, binary, {mode: 0o755});
      if (this.platform !== 'win32') {
        chmodSync(staged, 0o755);
      } else if (existsSync(target)) {
        // Windows cannot replace a file in place; a running copy moves aside.
        rmSync(`${target}.old`, {force: true});
        renameSync(target, `${target}.old`);
      }
      renameSync(staged, target);
    } catch (err) {
      rmSync(staged, {force: true});
      throw new SetupError('write', (err as Error).message);
    }
    onProgress(100);
    return target;
  }

  /** The file ChatCLI reads its variables from: $CHATCLI_DOTENV, or ~/.chatcli/.env. */
  dotenvPath(env: Record<string, string>): string {
    const custom = (env.CHATCLI_DOTENV ?? '').trim();
    if (custom !== '') {
      return custom === '~' || custom.startsWith('~/') ? join(this.home, custom.slice(1)) : custom;
    }
    return join(this.home, '.chatcli', '.env');
  }

  /** Stores the provider choice; returns the file written. */
  saveProvider(id: string, input: Record<string, string>, login: boolean, env: Record<string, string>): string {
    const spec = findProvider(id);
    if (!spec) {
      throw new SetupError('provider', id);
    }
    const choice = providerChoice(spec, input, login);
    if (!choice.ok) {
      throw new SetupError('fields', [...choice.missing, ...choice.invalid].join(', '));
    }
    const file = this.dotenvPath(env);
    try {
      mkdirSync(dirname(file), {recursive: true, mode: 0o700});
      const before = existsSync(file) ? readFileSync(file, 'utf8') : '';
      const staged = `${file}.tmp`;
      writeFileSync(staged, updateDotenv(before, choice.values), {mode: 0o600});
      if (this.platform !== 'win32') {
        chmodSync(staged, 0o600);
      }
      renameSync(staged, file);
    } catch (err) {
      throw new SetupError('write', (err as Error).message);
    }
    return file;
  }

  /** The providers ChatCLI can use right now, asked of ChatCLI itself. */
  async providers(binary: string, env: Record<string, string>): Promise<ProviderStatus> {
    const result = await this.exec(binary, ['-p', '/provider'], {
      env: {...env, CHATCLI_LANG: 'en', NO_COLOR: '1'},
      timeoutMs: 30000,
      cwd: this.home
    });
    if (result.code !== 0) {
      throw new SetupError('status', (result.stderr || result.stdout).trim().split(/\r?\n/).slice(-3).join('\n'));
    }
    const list = parseProviderList(result.stdout);
    if (!list) {
      throw new SetupError('status', 'unexpected answer');
    }
    return list;
  }

  /** The latest released version, asked at most every six hours. */
  async latestVersion(force = false): Promise<string> {
    if (!force && this.latest && this.now() - this.latest.at < versionCheckEveryMs) {
      return this.latest.tag;
    }
    let res: HttpResponse;
    try {
      res = await this.http(`${CHATCLI_RELEASES}/latest`, {method: 'HEAD'});
    } catch (err) {
      throw new SetupError('download', (err as Error).message);
    }
    const tag = res.location ? tagFromLocation(res.location) : null;
    if (!tag) {
      throw new SetupError('download', `HTTP ${res.status}`);
    }
    this.latest = {tag, at: this.now()};
    return tag;
  }

  async checkUpdate(current: string, force = false): Promise<UpdateInfo> {
    const latest = await this.latestVersion(force);
    return {current, latest, newer: isNewer(latest, current)};
  }

  /**
   * Runs ChatCLI's own updater, which knows how it was installed (Homebrew,
   * go install, a release binary) and updates through the same channel.
   */
  update(binary: string, env: Record<string, string>): Promise<UpdateResult> {
    if (this.updating) {
      return this.updating;
    }
    this.updating = this.doUpdate(binary, env).finally(() => {
      this.updating = null;
    });
    return this.updating;
  }

  private async doUpdate(binary: string, env: Record<string, string>): Promise<UpdateResult> {
    const quiet = {...env, NO_COLOR: '1'};
    const run = await this.exec(binary, ['update'], {env: quiet, timeoutMs: 15 * 60 * 1000, cwd: this.home});
    const output = (run.stdout + '\n' + run.stderr)
      .replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
      .split(/\r?\n/)
      .map((line) => line.trimEnd())
      .filter((line) => line.trim() !== '')
      .slice(-8)
      .join('\n');
    const report = await this.exec(binary, ['--version'], {env: quiet, timeoutMs: 30000, cwd: this.home});
    const version = /v?(\d+\.\d+\.\d+)/.exec(report.stdout.replace(/\x1b\[[0-9;]*[A-Za-z]/g, ''))?.[1] ?? '';
    return {ok: run.code === 0, version, output};
  }
}
