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
  | {op: 'save'; provider: string; values: Record<string, string>; login: boolean}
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
