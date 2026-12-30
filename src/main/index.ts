// Hooks Hyper calls in the Electron main process.

import {randomBytes} from 'node:crypto';
import {join} from 'node:path';

import {resolveConfig} from '../shared/config.ts';
import type {PluginConfig} from '../shared/config.ts';
import type {ElectronMain} from '../shared/electron.ts';
import {chosenLocale, resolveLocale, setLocale, t} from '../shared/i18n.ts';
import {CH_COMMAND, CH_TO_MAIN, CH_TO_RENDERER, COMMANDS, IPC_SESSION_INFO, rpcOff} from '../shared/protocol.ts';
import type {RpcListener, RpcLike, SessionInfo, ToMain, ToRenderer} from '../shared/protocol.ts';
import {version} from '../version.ts';

import {AgentBridge} from './agent-bridge.ts';
import {integrationEnv, planIntegration} from './shell-integration.ts';
import type {IntegrationPlan} from './shell-integration.ts';

// The slice of Hyper's main-process objects this plugin relies on.
interface HyperRpc extends RpcLike {
  emit(channel: string, data: unknown): void;
}
interface HyperWindow {
  rpc: HyperRpc;
  isDestroyed(): boolean;
  on(event: 'closed', listener: () => void): void;
  webContents: {id: number};
}
interface HyperApp {
  config: {getConfig(): Record<string, unknown>};
  getWindows(): Set<HyperWindow>;
  getLocale(): string;
  getPreferredSystemLanguages?(): string[];
  on(event: 'before-quit', listener: () => void): void;
  removeListener(event: 'before-quit', listener: () => void): void;
}
interface SessionOptions {
  uid: string;
  shell?: string;
  shellArgs?: string[];
  [key: string]: unknown;
}
type SessionClass = new (...args: never[]) => {init(options: SessionOptions): unknown};

// The bundle lives in dist/, next to shell/.
const shellDir = join(typeof __dirname === 'string' ? __dirname : '.', '..', 'shell');

let app: HyperApp | null = null;
const bridges = new Map<HyperWindow, {bridge: AgentBridge; listener: RpcListener}>();
const sessions = new Map<string, SessionInfo>();
/** Set while a session is being initialized, for decorateEnv to pick up. */
let pending: {plan: IntegrationPlan; nonce: string} | null = null;

function config(): PluginConfig {
  try {
    return resolveConfig(app?.config.getConfig().chatcli);
  } catch {
    return resolveConfig(undefined);
  }
}

/** The language the terminal itself was set to, where it has such a setting. */
function terminalLanguage(): unknown {
  try {
    return app?.config.getConfig().language;
  } catch {
    return undefined;
  }
}

/** The language set in the system: the first of the user's preferences, else the one the app runs in. */
function systemLanguage(): string | undefined {
  try {
    const preferred = app?.getPreferredSystemLanguages?.()[0];
    if (preferred) {
      return preferred;
    }
  } catch {
    // An Electron without the list: the app's own locale below.
  }
  try {
    return app?.getLocale() || undefined;
  } catch {
    return undefined;
  }
}

function applyLocale(): void {
  setLocale(resolveLocale(config().locale, systemLanguage(), terminalLanguage()));
}

function stopAll(): void {
  for (const {bridge} of bridges.values()) {
    bridge.stop();
  }
}

function electron(): ElectronMain {
  return require('electron') as ElectronMain;
}

export function onApp(app_: HyperApp): void {
  app = app_;
  applyLocale();
  app.removeListener('before-quit', stopAll);
  app.on('before-quit', stopAll);
  const {ipcMain} = electron();
  ipcMain.removeHandler(IPC_SESSION_INFO);
  ipcMain.handle(IPC_SESSION_INFO, (_event, uid: unknown) =>
    typeof uid === 'string' ? (sessions.get(uid) ?? null) : null
  );
}

export function onWindow(win: HyperWindow): void {
  if (bridges.has(win)) {
    return;
  }
  const send = (message: ToRenderer) => {
    if (!win.isDestroyed()) {
      win.rpc.emit(CH_TO_RENDERER, message);
    }
  };
  const bridge = new AgentBridge({
    send,
    getConfig: config,
    version,
    language: () => chosenLocale(config().locale, terminalLanguage()),
    systemLanguage
  });
  const listener = ((message: ToMain) => bridge.handle(message)) as RpcListener;
  win.rpc.on(CH_TO_MAIN, listener);
  bridges.set(win, {bridge, listener});
  // After a plugin reload the window's renderer is still the old one, and it
  // may be waiting for an agent that the previous bridge took down with it.
  send({t: 'attached'});
  win.on('closed', () => {
    bridge.stop();
    bridges.delete(win);
  });
}

export function onUnload(): void {
  for (const [win, {bridge, listener}] of bridges) {
    bridge.stop();
    if (!win.isDestroyed()) {
      rpcOff(win.rpc, CH_TO_MAIN, listener);
    }
  }
  bridges.clear();
  app?.removeListener('before-quit', stopAll);
  try {
    electron().ipcMain.removeHandler(IPC_SESSION_INFO);
  } catch {
    // not in the main process
  }
}

export function decorateSessionClass(Session: SessionClass): SessionClass {
  return class extends Session {
    init(options: SessionOptions): unknown {
      const cfg = config();
      const shell = options.shell || process.env.SHELL || (process.platform === 'darwin' ? '/bin/zsh' : '/bin/bash');
      const plan = cfg.shellIntegration ? planIntegration(shell, options.shellArgs, process.platform, shellDir) : null;
      if (!plan) {
        sessions.delete(options.uid);
        return super.init(options);
      }
      const nonce = randomBytes(16).toString('hex');
      sessions.set(options.uid, {nonce, shell: plan.kind});
      pending = {plan, nonce};
      try {
        return super.init(plan.shellArgs ? {...options, shellArgs: plan.shellArgs} : options);
      } finally {
        pending = null;
      }
    }
  };
}

export function decorateEnv(env: Record<string, string>): Record<string, string> {
  if (!pending) {
    return env;
  }
  return {
    ...env,
    ...integrationEnv(pending.plan, env, {shellDir, nonce: pending.nonce, nlPrefix: config().nlPrefix})
  };
}

const defaultKeys: Record<string, [mac: string, other: string]> = {
  // ctrl+shift+k and ctrl+shift+e are taken by Hyper itself outside macOS.
  [COMMANDS.togglePanel]: ['command+shift+l', 'alt+shift+l'],
  [COMMANDS.askCommand]: ['command+shift+k', 'alt+shift+k'],
  [COMMANDS.explainLast]: ['command+shift+e', 'alt+shift+e'],
  [COMMANDS.fixLast]: ['command+shift+x', 'alt+shift+x'],
  [COMMANDS.attachLast]: ['command+shift+a', 'alt+shift+a']
};

export function decorateKeymaps(keymaps: Record<string, string | string[]>): Record<string, string | string[]> {
  const out = {...keymaps};
  for (const [command, [mac, other]] of Object.entries(defaultKeys)) {
    if (out[command] === undefined) {
      out[command] = process.platform === 'darwin' ? mac : other;
    }
  }
  return out;
}

interface MenuItem {
  label?: string;
  submenu?: MenuItem[];
  click?: (item: unknown, window: unknown) => void;
  [key: string]: unknown;
}

export function decorateMenu(template: MenuItem[]): MenuItem[] {
  applyLocale();
  const item = (label: string, command: string): MenuItem => ({
    label,
    click: (_item, window) => {
      const target = [...(app?.getWindows() ?? [])].find((w) => w === window);
      target?.rpc.emit(CH_COMMAND, command);
    }
  });
  const menu: MenuItem = {
    label: 'ChatCLI',
    submenu: [
      item(t('menu.toggle'), COMMANDS.togglePanel),
      item(t('menu.ask'), COMMANDS.askCommand),
      item(t('menu.explain'), COMMANDS.explainLast),
      item(t('menu.fix'), COMMANDS.fixLast),
      item(t('menu.attach'), COMMANDS.attachLast),
      item(t('menu.copyOutput'), COMMANDS.copyLastOutput),
      item(t('menu.new'), COMMANDS.newChat),
      item(t('menu.providers'), COMMANDS.providers)
    ]
  };
  // Before the last two entries (Window, Help), where application menus go.
  const index = Math.max(0, template.length - 2);
  return [...template.slice(0, index), menu, ...template.slice(index)];
}
