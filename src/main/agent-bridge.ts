// One ChatCLI agent process per Hyper window. The bridge owns the process and
// the JSON-RPC framing; the renderer owns the conversation.

import {spawn as nodeSpawn} from 'node:child_process';
import type {ChildProcess, SpawnOptions} from 'node:child_process';
import {homedir} from 'node:os';

import type {PluginConfig} from '../shared/config.ts';
import type {Locale} from '../shared/i18n.ts';
import {agentDotenv, agentExtensions} from '../shared/protocol.ts';
import type {ActiveDotenv, AgentStatus, PermissionOutcome, SetupOp, ToMain, ToRenderer} from '../shared/protocol.ts';

import {AcpClient} from './acp-client.ts';
import type {RpcError} from './acp-client.ts';
import {directoryExists, findBinary, shellEnvironment} from './environment.ts';
import {SetupError, SetupService} from './setup.ts';

export interface BridgeDeps {
  send: (message: ToRenderer) => void;
  getConfig: () => PluginConfig;
  version: string;
  spawn?: (command: string, args: string[], options: SpawnOptions) => ChildProcess;
  /** `fresh` asks for the shell's startup files to be read again. */
  environment?: (fresh?: boolean) => Promise<Record<string, string>>;
  setup?: SetupService;
  /** The language chosen for the panel, when one was chosen rather than taken from the system. */
  language?: () => Locale | null;
  /** The language set in the system, as a BCP 47 tag ("pt-BR"). */
  systemLanguage?: () => string | undefined;
}

/**
 * Whether the environment names a language ChatCLI would follow: it reads
 * LC_ALL, then LANG. Unset, or the "C"/"POSIX" a shell started from the
 * desktop is left with, names none.
 */
export function namesLanguage(env: Record<string, string>): boolean {
  const name = (env.LC_ALL || env.LANG || '').split('.')[0];
  return name !== '' && name !== 'C' && name !== 'POSIX';
}

/**
 * What to type at a prompt to run ChatCLI: its name when the shell finds it,
 * otherwise the path it was found at (a copy installed by the panel is not on
 * the PATH).
 */
export function terminalCommand(binary: string, env: Record<string, string>, platform: NodeJS.Platform = process.platform): string {
  const command = findBinary(binary, {env, platform, pathOnly: true}) ? binary : (findBinary(binary, {env, platform}) ?? binary);
  if (/^[A-Za-z0-9_./:\\~+-]+$/.test(command)) {
    return command;
  }
  return platform === 'win32' ? `"${command}"` : `'${command.replace(/'/g, `'\\''`)}'`;
}

/** One for the whole app: windows share its download and its version check. */
const sharedSetup = new SetupService();

const handshakeTimeoutMs = 30000;

export class AgentBridge {
  private readonly deps: BridgeDeps;
  private client: AcpClient | null = null;
  private status: AgentStatus = {state: 'stopped'};
  private starting: Promise<void> | null = null;
  /** Bumped on every start/stop so that a superseded start cannot report. */
  private generation = 0;
  private nextPermission = 1;
  private readonly permissions = new Map<string, unknown>();
  /** The variables file the running agent said it loaded. */
  private dotenv: ActiveDotenv | undefined;

  constructor(deps: BridgeDeps) {
    this.deps = deps;
  }

  handle(message: ToMain): void {
    switch (message.t) {
      case 'hello':
        // A freshly loaded renderer has no memory of the running agent's
        // sessions: start clean. It assumes "stopped", so nothing is reported.
        this.stop(true);
        break;
      case 'start':
        if (message.restart) {
          this.stop(true);
        }
        void this.start(message.cwd, message.restart === true);
        break;
      case 'stop':
        this.stop();
        break;
      case 'request':
        this.forwardRequest(message.id, message.method, message.params);
        break;
      case 'notify':
        this.client?.notify(message.method, message.params);
        break;
      case 'setup':
        void this.runSetup(message.id, message.request);
        break;
      case 'permission-reply':
        this.answerPermission(message.key, message.outcome);
        break;
    }
  }

  /** Ends the agent process. A silent stop reports no status change. */
  stop(silent = false): void {
    this.generation++;
    this.starting = null;
    const client = this.client;
    this.client = null;
    this.dotenv = undefined;
    this.permissions.clear();
    client?.removeAllListeners();
    client?.close();
    if (silent) {
      this.status = {state: 'stopped'};
    } else {
      this.setStatus({state: 'stopped'});
    }
  }

  private setStatus(status: AgentStatus): void {
    this.status = status;
    this.deps.send({t: 'status', status});
  }

  private start(cwd: string | undefined, fresh = false): Promise<void> {
    if (this.status.state === 'ready' || this.starting) {
      this.deps.send({t: 'status', status: this.status});
      return this.starting ?? Promise.resolve();
    }
    const generation = ++this.generation;
    this.setStatus({state: 'starting'});
    this.starting = this.launch(generation, cwd, fresh).finally(() => {
      if (this.generation === generation) {
        this.starting = null;
      }
    });
    return this.starting;
  }

  private async launch(generation: number, cwd: string | undefined, fresh = false): Promise<void> {
    const config = this.deps.getConfig();
    // An agent started anew sees what the shell's startup files export now.
    const env = {...(await (this.deps.environment ?? shellEnvironment)(fresh)), ...config.env};
    if (this.generation !== generation) {
      return;
    }
    const binary = findBinary(config.binary, {env});
    if (!binary) {
      this.setStatus({state: 'error', code: 'not-found', detail: config.binary});
      return;
    }
    // The provider, model and token limit named in the terminal's settings go
    // to the file ChatCLI reads, the one place every ChatCLI gets them from.
    const setup = this.deps.setup ?? sharedSetup;
    let skipped: string[] = [];
    let settingsError: string | undefined;
    try {
      const applied = setup.applyTuning({provider: config.provider, model: config.model, maxTokens: config.maxTokens}, env);
      skipped = applied.skipped;
      // The shell may export the same variables, and for ChatCLI what is
      // exported wins over the file: the settings are given to this agent
      // both ways, so that they hold here whatever the shell says.
      Object.assign(env, applied.values);
    } catch (err) {
      settingsError = (err as Error).message;
    }
    // A language chosen for the panel is the agent's too, unless ChatCLI was given its own.
    // With none chosen, the agent follows the system like the panel does: a
    // terminal opened from the desktop gets no language from the shell's
    // startup files, and ChatCLI would fall back to English.
    if (!env.CHATCLI_LANG && !setup.fileSets(env, 'CHATCLI_LANG')) {
      const language = this.deps.language?.();
      const system = language || namesLanguage(env) ? undefined : this.deps.systemLanguage?.();
      if (language) {
        env.CHATCLI_LANG = language === 'pt' ? 'pt-BR' : 'en';
      } else if (system && /^[A-Za-z]{2,3}([-_][A-Za-z0-9]{2,8})*$/.test(system)) {
        env.CHATCLI_LANG = system;
      }
    }
    const workdir = directoryExists(cwd) ? cwd : homedir();
    let child: ChildProcess;
    try {
      child = (this.deps.spawn ?? nodeSpawn)(binary, ['acp'], {
        cwd: workdir,
        env,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true
      });
    } catch (err) {
      this.setStatus({state: 'error', code: 'spawn-failed', detail: (err as Error).message});
      return;
    }
    const client = new AcpClient(child);
    this.client = client;

    client.on('exit', (code: number | null, signal: string | null, tail: string) => {
      if (this.client !== client) {
        return;
      }
      this.client = null;
      this.permissions.clear();
      const reason = tail || (signal ? `signal ${signal}` : `exit code ${code}`);
      const code_ = this.status.state === 'starting' ? 'spawn-failed' : 'exited';
      this.setStatus({state: 'error', code: code_, detail: reason});
    });
    client.on('notification', (method: string, params: unknown) => {
      if (method === 'session/update') {
        this.deps.send({t: 'update', params});
      }
    });
    client.on('request', (id: unknown, method: string, params: unknown) => {
      if (method === 'session/request_permission') {
        const key = String(this.nextPermission++);
        this.permissions.set(key, id);
        this.deps.send({t: 'permission', key, params});
        return;
      }
      client.respondError(id, {code: -32601, message: `method ${method} is not supported by this client`});
    });

    let timer: NodeJS.Timeout | undefined;
    try {
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject({code: -32000, message: 'timed out'} satisfies RpcError), handshakeTimeoutMs);
      });
      const result = (await Promise.race([
        client.request('initialize', {
          protocolVersion: 1,
          clientCapabilities: {fs: {readTextFile: false, writeTextFile: false}, terminal: false},
          clientInfo: {name: 'chatcli-plugin', version: this.deps.version}
        }),
        timeout
      ])) as {agentInfo?: {name?: string; version?: string}} | undefined;
      if (this.client !== client) {
        return;
      }
      this.dotenv = agentDotenv(result);
      this.setStatus({
        state: 'ready',
        agentName: result?.agentInfo?.name ?? 'chatcli',
        agentVersion: result?.agentInfo?.version ?? '',
        cwd: workdir,
        extensions: agentExtensions(result),
        ...(this.dotenv ? {dotenv: this.dotenv} : {}),
        ...(skipped.length > 0 ? {skipped} : {}),
        ...(settingsError ? {settingsError} : {})
      });
    } catch (err) {
      if (this.client !== client) {
        // The exit handler already reported, or the start was superseded.
        return;
      }
      this.client = null;
      client.removeAllListeners();
      client.close();
      this.setStatus({state: 'error', code: 'handshake-failed', detail: (err as RpcError).message});
    } finally {
      clearTimeout(timer);
    }
  }

  private async runSetup(id: number, request: SetupOp): Promise<void> {
    const setup = this.deps.setup ?? sharedSetup;
    try {
      const config = this.deps.getConfig();
      const env = {...(await (this.deps.environment ?? shellEnvironment)()), ...config.env};
      // What is stored goes to the file the running ChatCLI loaded, wherever
      // its own settings put it. A project's file is the exception: it is
      // reported, never written.
      const active = this.dotenv;
      const stored = active && active.path !== '' && active.origin !== 'workdir' ? {...env, CHATCLI_DOTENV: active.path} : env;
      const binary = () => {
        const found = findBinary(config.binary, {env});
        if (!found) {
          throw new SetupError('not-found', config.binary);
        }
        return found;
      };
      let result: unknown;
      switch (request.op) {
        case 'info':
          result = {
            canInstall: setup.canInstall(),
            installPath: setup.installPath(),
            dotenvPath: setup.dotenvPath(stored),
            command: terminalCommand(config.binary, env)
          };
          break;
        case 'install':
          result = {path: await setup.install((percent) => this.deps.send({t: 'setup-progress', percent}))};
          break;
        case 'providers':
          result = await setup.providers(binary(), env);
          break;
        case 'save':
          result = {file: setup.saveProvider(request.provider, request.values, request.login, stored, request.tuning)};
          break;
        case 'stored':
          result = {...setup.stored(stored), ...(active && active.origin === 'workdir' && active.exists ? {projectFile: active.path} : {})};
          break;
        case 'check-update':
          result = await setup.checkUpdate(request.current, request.force === true);
          break;
        case 'update':
          result = await setup.update(binary(), env);
          break;
      }
      this.deps.send({t: 'response', id, result});
    } catch (err) {
      const reason = err instanceof SetupError ? err.code : 'failed';
      this.deps.send({t: 'response', id, error: {code: -32050, message: (err as Error).message, reason}});
    }
  }

  private forwardRequest(id: number, method: string, params: unknown): void {
    const client = this.client;
    if (!client || this.status.state !== 'ready') {
      this.deps.send({t: 'response', id, error: {code: -32000, message: 'agent is not running'}});
      return;
    }
    // Relayed from the parse loop itself: responses and the notifications
    // around them reach the renderer in the order the agent wrote them.
    client.call(method, params, (error, result) => {
      if (error) {
        this.deps.send({t: 'response', id, error: {code: error.code, message: error.message}});
      } else {
        this.deps.send({t: 'response', id, result});
      }
    });
  }

  private answerPermission(key: string, outcome: PermissionOutcome): void {
    const id = this.permissions.get(key);
    if (id === undefined) {
      return;
    }
    this.permissions.delete(key);
    this.client?.respond(id, {outcome});
  }
}
