// Hooks Hyper calls in the renderer (one per window).

import type {Terminal} from '@xterm/xterm';
import type * as ReactNS from 'react';

import {resolveConfig} from '../shared/config.ts';
import type {ElectronRenderer} from '../shared/electron.ts';
import {resolveLocale, setLocale, t} from '../shared/i18n.ts';
import {CH_COMMAND, COMMANDS, IPC_SESSION_INFO, rpcOff} from '../shared/protocol.ts';
import type {RpcListener, SessionInfo} from '../shared/protocol.ts';

import type {Block} from './blocks.ts';
import {controller} from './controller.ts';
import type {Rpc, TerminalHost} from './controller.ts';
import type {MarkdownActions} from './markdown-view.ts';
import {Overlay} from './panel.ts';
import {h, setReact} from './react.ts';
import {installStyles} from './styles.ts';
import {TermIntegration} from './term-integration.ts';
import type {BlockActions} from './term-integration.ts';

interface HyperRendererRpc extends Rpc {
  id?: string;
  once(channel: string, listener: () => void): void;
}
interface HyperStore {
  getState(): {sessions: {activeUid: string | null}};
}
interface HyperWindowGlobals {
  rpc: HyperRendererRpc;
  focusActiveTerm?: () => void;
}
interface DecorateEnv {
  React: typeof ReactNS;
}
type AnyProps = Record<string, unknown>;

const globals = (): HyperWindowGlobals => window as unknown as HyperWindowGlobals;

const integrations = new Map<string, TermIntegration>();
let store: HyperStore | null = null;
let started = false;

function electron(): ElectronRenderer {
  return (window as unknown as {require: NodeJS.Require}).require('electron') as ElectronRenderer;
}

function copy(text: string): void {
  electron().clipboard.writeText(text);
}

const host: TerminalHost = {
  platform: process.platform,
  active() {
    const uid = store?.getState().sessions.activeUid;
    if (!uid) {
      return null;
    }
    const integration = integrations.get(uid);
    return {uid, cwd: integration?.tracker.cwd ?? '', shell: integration?.shell ?? ''};
  },
  paste(uid, text) {
    integrations.get(uid)?.xterm.paste(text);
    globals().focusActiveTerm?.();
  },
  run(uid, text) {
    this.paste(uid, text);
    globals().rpc.emit('data', {uid, data: '\r'});
  },
  focus() {
    globals().focusActiveTerm?.();
  }
};

const markdownActions: MarkdownActions = {
  openLink: (url) => globals().rpc.emit('open external', {url}),
  copy,
  insert: (text) => {
    const active = host.active();
    if (active) {
      host.paste(active.uid, text);
    }
  },
  run: (text) => {
    const active = host.active();
    if (active) {
      host.run(active.uid, text);
    }
  }
};

const blockActions: BlockActions = {
  explain(integration, block, intent) {
    const failed = block.exitCode !== null && block.exitCode !== 0;
    controller.askAboutBlock(integration.label(block), integration.describe(block), intent, failed);
  },
  attach(integration, block) {
    controller.attach(integration.label(block), integration.describe(block));
  },
  copy,
  finished(integration, block) {
    controller.commandFinished(integration.uid, integration.label(block), integration.describe(block));
    // The command that just ended may have been the install.
    controller.recheck();
  },
  naturalLanguage: (uid, text) => void controller.generateCommand(uid, text),
  enabled: () => controller.getConfig().blockActions,
  maxLines: () => controller.getConfig().maxContextLines
};

function runCommand(command: string): void {
  switch (command) {
    case COMMANDS.togglePanel:
      controller.toggle();
      break;
    case COMMANDS.askCommand:
      controller.setAskOpen(true);
      break;
    case COMMANDS.newChat:
      controller.open();
      controller.newChat();
      break;
    case COMMANDS.providers:
      controller.openProviders();
      break;
    case COMMANDS.explainLast:
      onLastBlock((integration, block) => blockActions.explain(integration, block, 'explain'));
      break;
    case COMMANDS.fixLast:
      onLastBlock((integration, block) => blockActions.explain(integration, block, 'fix'));
      break;
    case COMMANDS.attachLast:
      onLastBlock((integration, block) => blockActions.attach(integration, block));
      break;
    case COMMANDS.copyLastOutput:
      onLastBlock((integration, block) => {
        copy(integration.output(block).text);
        controller.flash(t('code.copied'));
      });
      break;
  }
}

/** Runs a block action on the last finished command of the active terminal. */
function onLastBlock(action: (integration: TermIntegration, block: Block) => void): void {
  const active = host.active();
  const integration = active ? integrations.get(active.uid) : undefined;
  const block = integration?.tracker.lastDone();
  if (integration && block) {
    action(integration, block);
  } else {
    controller.flash(t('err.noBlock'));
  }
}

const onMenuCommand = ((command: string) => runCommand(command)) as RpcListener;

function start(): void {
  if (started) {
    return;
  }
  started = true;
  installStyles(document);
  const rpc = globals().rpc;
  const go = () => {
    controller.connect(rpc, host, window.localStorage);
    rpc.on(CH_COMMAND, onMenuCommand);
  };
  if (rpc.id) {
    go();
  } else {
    rpc.once('ready', go);
  }
}

function register(uid: string, xterm: Terminal): void {
  const existing = integrations.get(uid);
  if (existing?.xterm === xterm) {
    return;
  }
  existing?.dispose();
  const integration = new TermIntegration(uid, xterm, blockActions);
  integrations.set(uid, integration);
  electron()
    .ipcRenderer.invoke(IPC_SESSION_INFO, uid)
    .then(
      (info) => integration.tracker.setNonce((info as SessionInfo | null)?.nonce ?? null),
      () => integration.tracker.setNonce(null)
    );
}

// ---- Hyper hooks -------------------------------------------------------------

export function decorateTerm(Term: ReactNS.ComponentType<AnyProps>, env: DecorateEnv): ReactNS.ComponentType<AnyProps> {
  setReact(env.React);
  start();
  return class extends env.React.Component<AnyProps> {
    onDecorated = (term: {term?: Terminal} | null) => {
      if (term?.term && typeof this.props.uid === 'string') {
        register(this.props.uid, term.term);
      }
      (this.props.onDecorated as ((t: unknown) => void) | undefined)?.(term);
    };
    render() {
      return env.React.createElement(Term, {...this.props, onDecorated: this.onDecorated});
    }
  };
}

export function decorateTerms(Terms: ReactNS.ComponentType<AnyProps>, env: DecorateEnv): ReactNS.ComponentType<AnyProps> {
  setReact(env.React);
  start();
  return class extends env.React.Component<AnyProps> {
    onDecorated = (terms: {registerCommands?: (commands: Record<string, (event: Event) => void>) => void} | null) => {
      const handler = (command: string) => (event: Event) => {
        event?.preventDefault?.();
        runCommand(command);
      };
      terms?.registerCommands?.({
        [COMMANDS.togglePanel]: handler(COMMANDS.togglePanel),
        [COMMANDS.askCommand]: handler(COMMANDS.askCommand),
        [COMMANDS.explainLast]: handler(COMMANDS.explainLast),
        [COMMANDS.fixLast]: handler(COMMANDS.fixLast),
        [COMMANDS.attachLast]: handler(COMMANDS.attachLast),
        [COMMANDS.copyLastOutput]: handler(COMMANDS.copyLastOutput),
        [COMMANDS.newChat]: handler(COMMANDS.newChat),
        [COMMANDS.providers]: handler(COMMANDS.providers)
      });
      (this.props.onDecorated as ((t: unknown) => void) | undefined)?.(terms);
    };
    render() {
      return env.React.createElement(Terms, {...this.props, onDecorated: this.onDecorated});
    }
  };
}

export function decorateHyper(Hyper: ReactNS.ComponentType<AnyProps>, env: DecorateEnv): ReactNS.ComponentType<AnyProps> {
  setReact(env.React);
  start();
  // Hyper only accepts class components from a decorator.
  return class extends env.React.Component<AnyProps> {
    render() {
      const children = h(
        env.React.Fragment as never,
        null,
        this.props.customChildren as ReactNS.ReactNode,
        h(Overlay as never, {actions: markdownActions})
      );
      return env.React.createElement(Hyper, {...this.props, customChildren: children});
    }
  };
}

interface HyperAction {
  type: string;
  config?: {chatcli?: unknown; language?: unknown};
  uid?: string;
}

export const middleware = (store_: HyperStore) => (next: (action: HyperAction) => unknown) => (action: HyperAction) => {
  store = store_;
  switch (action.type) {
    case 'CONFIG_LOAD':
    case 'CONFIG_RELOAD': {
      const config = resolveConfig(action.config?.chatcli);
      setLocale(resolveLocale(config.locale, navigator.language, action.config?.language));
      controller.setConfig(config);
      break;
    }
    case 'SESSION_PTY_EXIT':
    case 'SESSION_USER_EXIT':
      if (action.uid) {
        integrations.get(action.uid)?.dispose();
        integrations.delete(action.uid);
      }
      break;
  }
  return next(action);
};

export function onRendererUnload(): void {
  for (const integration of integrations.values()) {
    integration.dispose();
  }
  integrations.clear();
  if (started) {
    rpcOff(globals().rpc, CH_COMMAND, onMenuCommand);
    controller.disconnect();
    started = false;
  }
}
