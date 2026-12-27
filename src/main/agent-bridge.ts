// One ChatCLI agent process per Hyper window. The bridge owns the process and
// the JSON-RPC framing; the renderer owns the conversation.

import {spawn as nodeSpawn} from 'node:child_process';
import type {ChildProcess, SpawnOptions} from 'node:child_process';
import {homedir} from 'node:os';

import type {PluginConfig} from '../shared/config.ts';
import type {AgentStatus, PermissionOutcome, ToMain, ToRenderer} from '../shared/protocol.ts';

import {AcpClient} from './acp-client.ts';
import type {RpcError} from './acp-client.ts';
import {directoryExists, findBinary, shellEnvironment} from './environment.ts';

export interface BridgeDeps {
  send: (message: ToRenderer) => void;
  getConfig: () => PluginConfig;
  version: string;
  spawn?: (command: string, args: string[], options: SpawnOptions) => ChildProcess;
  environment?: () => Promise<Record<string, string>>;
}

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
        void this.start(message.cwd);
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

  private start(cwd: string | undefined): Promise<void> {
    if (this.status.state === 'ready' || this.starting) {
      this.deps.send({t: 'status', status: this.status});
      return this.starting ?? Promise.resolve();
    }
    const generation = ++this.generation;
    this.setStatus({state: 'starting'});
    this.starting = this.launch(generation, cwd).finally(() => {
      if (this.generation === generation) {
        this.starting = null;
      }
    });
    return this.starting;
  }

  private async launch(generation: number, cwd: string | undefined): Promise<void> {
    const config = this.deps.getConfig();
    const env = {...(await (this.deps.environment ?? shellEnvironment)()), ...config.env};
    if (this.generation !== generation) {
      return;
    }
    const binary = findBinary(config.binary, {env});
    if (!binary) {
      this.setStatus({state: 'error', code: 'not-found', detail: config.binary});
      return;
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
      this.setStatus({
        state: 'ready',
        agentName: result?.agentInfo?.name ?? 'chatcli',
        agentVersion: result?.agentInfo?.version ?? '',
        cwd: workdir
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
