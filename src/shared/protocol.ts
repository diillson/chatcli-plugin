// Contracts shared by the main process, the renderer and the shell hooks.

/** OSC number of the private sequences the shell hooks emit. */
export const OSC_ID = 7773;

/** rpc channel, renderer to main (Hyper's per-window rpc). */
export const CH_TO_MAIN = 'chatcli:to-main';
/** rpc channel, main to renderer. */
export const CH_TO_RENDERER = 'chatcli:to-renderer';
/** ipc invoke: integration data of one terminal session. */
export const IPC_SESSION_INFO = 'chatcli:session-info';
/** rpc channel carrying a plugin command chosen in the application menu. */
export const CH_COMMAND = 'chatcli:command';

export const COMMANDS = {
  togglePanel: 'chatcli:toggle-panel',
  askCommand: 'chatcli:ask-command',
  explainLast: 'chatcli:explain-last',
  fixLast: 'chatcli:fix-last',
  attachLast: 'chatcli:attach-last',
  copyLastOutput: 'chatcli:copy-last-output',
  newChat: 'chatcli:new-chat',
  providers: 'chatcli:providers'
} as const;

export type ShellKind = 'zsh' | 'bash';

export interface SessionInfo {
  nonce: string;
  shell: ShellKind;
}

export type AgentState = 'stopped' | 'starting' | 'ready' | 'error';

export interface AgentStatus {
  state: AgentState;
  /** Machine-readable reason when state is 'error'. */
  code?: 'not-found' | 'spawn-failed' | 'exited' | 'handshake-failed';
  detail?: string;
  agentName?: string;
  agentVersion?: string;
  cwd?: string;
  /** The variables file this ChatCLI loaded, when it says. */
  dotenv?: ActiveDotenv;
  /** Settings of the terminal that the provider in use has no place for (`model`, `maxTokens`). */
  skipped?: string[];
  /** Why the terminal's settings could not be stored for ChatCLI, when they could not. */
  settingsError?: string;
  /** What this ChatCLI answers beyond the protocol; absent on one that predates them. */
  extensions?: AgentExtensions;
}

/** Extension methods a ChatCLI says it has (`agentCapabilities._meta.chatcli`). */
export interface AgentExtensions {
  /** `_chatcli/complete`: what may follow the line being typed. */
  complete: boolean;
  /** `_chatcli/models`: the providers in use and the models of each. */
  models: boolean;
}

/** The variables file a running ChatCLI loaded (`agentCapabilities._meta.chatcli.dotenv`). */
export interface ActiveDotenv {
  path: string;
  /** How it was found: `CHATCLI_DOTENV`, `workdir` (the folder it was started in), `chatcli-dir`, `home`, `none`. */
  origin: string;
  exists: boolean;
}

/** Reads the variables file out of an `initialize` result; undefined when ChatCLI does not say. */
export function agentDotenv(result: unknown): ActiveDotenv | undefined {
  const raw = (result as {agentCapabilities?: {_meta?: {chatcli?: {dotenv?: Record<string, unknown>}}}} | undefined)?.agentCapabilities?._meta?.chatcli?.dotenv;
  if (typeof raw !== 'object' || raw === null || typeof raw.path !== 'string' || typeof raw.origin !== 'string') {
    return undefined;
  }
  return {path: raw.path, origin: raw.origin, exists: raw.exists === true};
}

/** Reads the extensions out of an `initialize` result. */
export function agentExtensions(result: unknown): AgentExtensions {
  const meta = (result as {agentCapabilities?: {_meta?: {chatcli?: Record<string, unknown>}}} | undefined)?.agentCapabilities?._meta?.chatcli;
  return {complete: meta?.complete === true, models: meta?.models === true};
}

export interface RpcErrorShape {
  code: number;
  message: string;
  /** Machine-readable cause of a failed setup step. */
  reason?: string;
}

/** What the panel's setup asks the main process to do on the machine. */
export type SetupOp =
  | {op: 'info'}
  | {op: 'install'}
  | {op: 'providers'}
  | {op: 'save'; provider: string; values: Record<string, string>; login: boolean; tuning?: Tuning}
  | {op: 'stored'}
  | {op: 'check-update'; current: string; force?: boolean}
  | {op: 'update'};

export interface SetupInfo {
  /** A release binary exists for this machine. */
  canInstall: boolean;
  installPath: string;
  dotenvPath: string;
  /** How to call ChatCLI from the terminal: its name, or its path when it is not on the PATH. */
  command: string;
}

/** The model and the token limit chosen with a provider. */
export interface Tuning {
  /** '' goes back to the provider's default model; absent leaves the model as it is. */
  model?: string;
  /** 0 goes back to the model's default limit; absent leaves the limit as it is. */
  maxTokens?: number;
}

/**
 * What the file ChatCLI reads its variables from holds, as far as the panel
 * may know: a secret is reported as present, never by its value.
 */
export interface StoredSettings {
  file: string;
  /** LLM_PROVIDER, '' when the file does not choose. */
  provider: string;
  /** Names of the variables that have a value. */
  set: string[];
  /** Values of the variables that are not secrets. */
  values: Record<string, string>;
  /** Names of the variables the shell exports (its startup files, or the plugin's `env` setting). */
  exported: string[];
  /** Exported values of the variables that are not secrets. */
  exportedValues: Record<string, string>;
  /** Variables both define, with different values: the exported one wins over the file. */
  shadowed: string[];
  /** The .env of the folder the agent was started in, when that is the file it loaded in place of this one. */
  projectFile?: string;
}

export interface ProviderStatus {
  active: string;
  available: string[];
}

export interface UpdateInfo {
  current: string;
  latest: string;
  newer: boolean;
}

export interface UpdateResult {
  /** The version ChatCLI reports after its updater ran. */
  version: string;
  /** Last lines the updater printed. */
  output: string;
  ok: boolean;
}

export type ToMain =
  | {t: 'hello'}
  | {t: 'start'; cwd?: string; restart?: boolean}
  | {t: 'stop'}
  | {t: 'request'; id: number; method: string; params: unknown}
  | {t: 'notify'; method: string; params: unknown}
  | {t: 'setup'; id: number; request: SetupOp}
  | {t: 'permission-reply'; key: string; outcome: PermissionOutcome};

export type ToRenderer =
  /** A bridge took over this window (first load or a plugin reload): any agent the renderer knew is gone. */
  | {t: 'attached'}
  | {t: 'status'; status: AgentStatus}
  | {t: 'response'; id: number; result?: unknown; error?: RpcErrorShape}
  | {t: 'update'; params: unknown}
  | {t: 'setup-progress'; percent: number}
  | {t: 'permission'; key: string; params: unknown};

export type PermissionOutcome = {outcome: 'cancelled'} | {outcome: 'selected'; optionId: string};

/** Reverses the escaping the shell hooks apply to free text. */
export function unescapeShellText(text: string): string {
  return text.replace(/\\([\\enra])/g, (_m, c: string) => {
    switch (c) {
      case 'e':
        return '\x1b';
      case 'n':
        return '\n';
      case 'r':
        return '\r';
      case 'a':
        return '\x07';
      default:
        return '\\';
    }
  });
}

export interface ShellMessage {
  kind: string;
  nonce: string;
  payload: string;
}

/** Splits an OSC payload `kind;nonce;payload`; the payload may contain `;`. */
export function parseShellMessage(data: string): ShellMessage | null {
  const first = data.indexOf(';');
  if (first <= 0) {
    return null;
  }
  const second = data.indexOf(';', first + 1);
  const kind = data.slice(0, first);
  if (second < 0) {
    return {kind, nonce: data.slice(first + 1), payload: ''};
  }
  return {kind, nonce: data.slice(first + 1, second), payload: data.slice(second + 1)};
}

/**
 * Hyper's rpc objects (one per window, in each process) wrap an EventEmitter
 * and expose `on` but, depending on the side and the version, not always
 * `removeListener`.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type RpcListener = (...args: any[]) => void;

export interface RpcLike {
  on(channel: string, listener: RpcListener): unknown;
  removeListener?: (channel: string, listener: RpcListener) => unknown;
  emitter?: {removeListener(channel: string, listener: RpcListener): unknown};
}

export function rpcOff(rpc: RpcLike, channel: string, listener: RpcListener): void {
  if (typeof rpc.removeListener === 'function') {
    rpc.removeListener(channel, listener);
  } else {
    rpc.emitter?.removeListener(channel, listener);
  }
}
