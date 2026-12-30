// State and behavior of the plugin in one renderer (one Hyper window): the
// agent connection, the panel conversation, the commands it writes from a
// description, and permission prompts.

import {defaultConfig} from '../shared/config.ts';
import type {PluginConfig} from '../shared/config.ts';
import {t} from '../shared/i18n.ts';
import type {MessageKey} from '../shared/i18n.ts';
import {CH_TO_MAIN, CH_TO_RENDERER, rpcOff} from '../shared/protocol.ts';
import type {
  RpcListener,
  AgentStatus,
  ProviderStatus,
  RpcErrorShape,
  RpcLike,
  SetupInfo,
  StoredSettings,
  SetupOp,
  ToMain,
  ToRenderer,
  Tuning,
  UpdateInfo,
  UpdateResult
} from '../shared/protocol.ts';
import {findProvider} from '../shared/providers.ts';
import {isNewer} from '../shared/release.ts';

import {parseModelCatalog} from '../shared/providers.ts';
import type {ModelCatalog} from '../shared/providers.ts';
import {leadsWithCommand, noCompletion, parseCompletion} from './completion.ts';
import type {Completion} from './completion.ts';
import {addItem, applyModes, applyUpdate, emptyConversation, extractCommand} from './conversation.ts';
import type {Conversation} from './conversation.ts';

export interface Rpc extends RpcLike {
  emit(channel: string, data: unknown): void;
}

export interface ActiveTerminal {
  uid: string;
  cwd: string;
  shell: string;
}

export interface TerminalHost {
  active(): ActiveTerminal | null;
  /** Types text at the prompt without running it. */
  paste(uid: string, text: string): void;
  /** Types text at the prompt and presses Enter. */
  run(uid: string, text: string): void;
  focus(): void;
  platform: string;
}

export interface Attachment {
  id: number;
  label: string;
  text: string;
}

export interface PermissionOption {
  optionId: string;
  name: string;
  kind: string;
}

export interface PermissionPrompt {
  key: string;
  title: string;
  detail: string;
  options: PermissionOption[];
}

export interface Toast {
  uid: string;
  text: string;
  tone: 'progress' | 'error';
}

/** The panel's setup: installing ChatCLI and choosing a provider. */
export interface SetupState {
  /** The provider card is showing. */
  providersOpen: boolean;
  info: SetupInfo | null;
  install: 'idle' | 'running' | 'failed';
  percent: number;
  /** Reason code of the step that failed last, '' when none did. */
  error: string;
  errorDetail: string;
  /** Null until ChatCLI answered which providers it can use. */
  providers: ProviderStatus | null;
  /** Null until the variables file was read: what is already stored for each provider. */
  stored: StoredSettings | null;
  /** Null until ChatCLI said which models each provider has; stays null with a ChatCLI that does not say. */
  models: ModelCatalog | null;
  saving: boolean;
}

export interface UpdateState {
  state: 'none' | 'available' | 'updating';
  latest: string;
  /** What the updater printed when it could not update by itself. */
  detail: string;
}

const noSetup: SetupState = {
  providersOpen: false,
  info: null,
  install: 'idle',
  percent: 0,
  error: '',
  errorDetail: '',
  providers: null,
  stored: null,
  models: null,
  saving: false
};

const noUpdate: UpdateState = {state: 'none', latest: '', detail: ''};

/** What ChatCLI answers a prompt with when no provider is configured. */
const noProviderReply = 'no LLM provider is configured';

export interface State {
  open: boolean;
  width: number;
  status: AgentStatus;
  conversation: Conversation;
  hasSession: boolean;
  busy: boolean;
  permission: PermissionPrompt | null;
  attachments: Attachment[];
  toast: Toast | null;
  askOpen: boolean;
  /** Bumped to ask the panel to focus its input. */
  focusToken: number;
  setup: SetupState;
  update: UpdateState;
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: RpcErrorShape) => void;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The message for a failed setup step. */
export function setupErrorText(reason: string, detail: string): string {
  const keys: Record<string, MessageKey> = {
    download: 'setup.err.download',
    checksum: 'setup.err.checksum',
    unsupported: 'setup.err.unsupported',
    write: 'setup.err.write',
    fields: 'setup.err.fields',
    status: 'setup.err.status',
    'not-found': 'setup.err.notFound'
  };
  return t(keys[reason] ?? 'setup.err.failed', detail);
}

function errorMessage(err: unknown): string {
  if (isRecord(err) && typeof err.message === 'string') {
    return err.message;
  }
  return String(err);
}

export function statusText(status: AgentStatus): string {
  switch (status.state) {
    case 'starting':
      return t('status.starting');
    case 'ready':
      return t('status.ready', status.agentName ?? 'chatcli', status.agentVersion ?? '').trim();
    case 'error': {
      const keys: Record<NonNullable<AgentStatus['code']>, MessageKey> = {
        'not-found': 'status.notFound',
        'spawn-failed': 'status.spawnFailed',
        exited: 'status.exited',
        'handshake-failed': 'status.handshake'
      };
      return t(keys[status.code ?? 'exited'], status.detail ?? '');
    }
    default:
      return t('status.stopped');
  }
}

const widthKey = 'chatcli:panel-width';
const openKey = 'chatcli:panel-open';

export class Controller {
  private rpc: Rpc | null = null;
  private host: TerminalHost | null = null;
  private config: PluginConfig = defaultConfig;
  private storage: Pick<Storage, 'getItem' | 'setItem'> | null = null;
  private readonly listeners = new Set<() => void>();
  private state: State = {
    open: false,
    width: defaultConfig.panelWidth,
    status: {state: 'stopped'},
    conversation: emptyConversation(),
    hasSession: false,
    busy: false,
    permission: null,
    attachments: [],
    toast: null,
    askOpen: false,
    focusToken: 0,
    setup: noSetup,
    update: noUpdate
  };

  private nextRequest = 1;
  private readonly pending = new Map<number, Pending>();
  /** Setup steps run in the main process and outlive an agent restart. */
  private readonly setupPending = new Map<number, Pending>();
  /** Counts agent starts, so that each one is looked over once. */
  private readyCount = 0;
  private checkedReady = 0;
  /** The release an automatic update was already tried for. */
  private autoTried = '';
  private readyWaiters: Array<{resolve: () => void; reject: (e: RpcErrorShape) => void}> = [];
  private sessionId: string | null = null;
  private sessionPromise: Promise<string> | null = null;
  /** A command is being written: a turn of the conversation, in chat mode. */
  private commandTurn = false;
  private commandReply = '';
  /** Terminals holding a written command that has not run yet. */
  private readonly awaitingRun = new Set<string>();
  /** The attachment that carries the outcome of the last written command. */
  private outcomeId = 0;
  /** Terminal context last sent to the agent, to avoid repeating it. */
  private contextSent = '';
  private nextAttachment = 1;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly onMessage = ((message: ToRenderer) => this.receive(message)) as RpcListener;

  // ---- wiring -------------------------------------------------------------

  connect(rpc: Rpc, host: TerminalHost, storage?: Pick<Storage, 'getItem' | 'setItem'>): void {
    this.disconnect();
    this.rpc = rpc;
    this.host = host;
    this.storage = storage ?? null;
    rpc.on(CH_TO_RENDERER, this.onMessage);
    const width = Number(storage?.getItem(widthKey));
    this.patch({
      width: Number.isFinite(width) && width >= 280 ? width : this.config.panelWidth,
      open: storage?.getItem(openKey) === '1'
    });
    this.post({t: 'hello'});
  }

  disconnect(): void {
    if (this.rpc) {
      rpcOff(this.rpc, CH_TO_RENDERER, this.onMessage);
    }
    this.rpc = null;
  }

  setConfig(config: PluginConfig): void {
    const first = this.config === defaultConfig;
    this.config = config;
    if (first && !this.storage?.getItem(widthKey)) {
      this.patch({width: config.panelWidth});
    }
  }

  getConfig(): PluginConfig {
    return this.config;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getState = (): State => this.state;

  private patch(partial: Partial<State>): void {
    this.state = {...this.state, ...partial};
    for (const listener of this.listeners) {
      listener();
    }
  }

  private post(message: ToMain): void {
    this.rpc?.emit(CH_TO_MAIN, message);
  }

  // ---- messages from the main process --------------------------------------

  private receive(message: ToRenderer): void {
    switch (message.t) {
      case 'attached':
        this.onAttached();
        break;
      case 'status':
        this.onStatus(message.status);
        break;
      case 'response': {
        const waiter = this.pending.get(message.id) ?? this.setupPending.get(message.id);
        if (waiter) {
          this.pending.delete(message.id);
          this.setupPending.delete(message.id);
          if (message.error) {
            waiter.reject(message.error);
          } else {
            waiter.resolve(message.result);
          }
        }
        break;
      }
      case 'update':
        this.onUpdate(message.params);
        break;
      case 'setup-progress':
        this.patchSetup({percent: message.percent});
        break;
      case 'permission':
        this.onPermission(message.key, message.params);
        break;
    }
  }

  private onStatus(status: AgentStatus): void {
    const was = this.state.status.state;
    if (status.state === 'ready') {
      const waiters = this.readyWaiters;
      this.readyWaiters = [];
      this.readyCount++;
      this.patch({status});
      waiters.forEach((w) => w.resolve());
      if (status.settingsError) {
        this.notice(t('settings.notStored', status.settingsError), 'error');
      } else if (status.skipped && status.skipped.length > 0) {
        this.notice(t('settings.skipped', status.skipped.join(', ')), 'error');
      }
      this.prepare();
      return;
    }
    if (status.state === 'starting') {
      this.patch({status});
      return;
    }
    let conversation = this.state.conversation;
    // A missing ChatCLI is not an incident: the panel shows the setup guide.
    if (status.state === 'error' && status.code !== 'not-found' && (was === 'ready' || was === 'starting')) {
      conversation = addItem(conversation, {kind: 'notice', tone: 'error', text: statusText(status)});
    }
    this.teardown(status, {conversation});
    if (this.needsSetup()) {
      void this.loadSetupInfo();
    }
  }

  /**
   * The main-process side was replaced (Hyper reloaded its plugins). The agent
   * it ran is gone without a word, so whoever is waiting for one asks again.
   */
  private onAttached(): void {
    const waiting = this.readyWaiters;
    this.readyWaiters = [];
    if (this.state.status.state !== 'stopped' || this.pending.size > 0) {
      this.teardown({state: 'stopped'});
    }
    this.readyWaiters = waiting;
    if (waiting.length > 0) {
      this.post({t: 'start', cwd: this.host?.active()?.cwd || undefined});
    } else if (this.state.open) {
      this.ensureAgent().catch(() => {});
    }
  }

  /** Forgets everything that referred to the agent process that just ended. */
  private teardown(status: AgentStatus, extra: Partial<State> = {}): void {
    const failure: RpcErrorShape = {code: -32000, message: statusText(status)};
    const waiters = this.readyWaiters;
    this.readyWaiters = [];
    const pending = [...this.pending.values()];
    this.pending.clear();
    this.sessionId = null;
    this.sessionPromise = null;
    this.awaitingRun.clear();
    this.contextSent = '';
    this.patch({status, hasSession: false, permission: null, ...extra});
    waiters.forEach((w) => w.reject(failure));
    pending.forEach((p) => p.reject(failure));
  }

  private onUpdate(params: unknown): void {
    if (!isRecord(params)) {
      return;
    }
    if (params.sessionId === this.sessionId && this.sessionId !== null) {
      const update = params.update;
      if (this.commandTurn && isRecord(update)) {
        if (update.sessionUpdate === 'current_mode_update') {
          // The turn borrows chat mode; the conversation keeps the user's.
          return;
        }
        if (update.sessionUpdate === 'agent_message_chunk' && isRecord(update.content)) {
          this.commandReply += typeof update.content.text === 'string' ? update.content.text : '';
        }
      }
      this.patch({conversation: applyUpdate(this.state.conversation, params.update)});
    }
  }

  private onPermission(key: string, params: unknown): void {
    const record = isRecord(params) ? params : {};
    if (record.sessionId !== this.sessionId || this.sessionId === null || this.commandTurn) {
      // Writing a command runs nothing; anything else is not ours.
      this.post({t: 'permission-reply', key, outcome: {outcome: 'cancelled'}});
      return;
    }
    const toolCall = isRecord(record.toolCall) ? record.toolCall : {};
    const rawInput = isRecord(toolCall.rawInput) ? toolCall.rawInput : {};
    const options = Array.isArray(record.options)
      ? record.options.filter(isRecord).map((o) => ({
          optionId: String(o.optionId ?? ''),
          name: String(o.name ?? o.optionId ?? ''),
          kind: String(o.kind ?? '')
        }))
      : [];
    if (this.state.permission) {
      this.post({t: 'permission-reply', key: this.state.permission.key, outcome: {outcome: 'cancelled'}});
    }
    this.patch({
      open: true,
      permission: {
        key,
        title: String(toolCall.title ?? ''),
        detail: typeof rawInput.args === 'string' ? rawInput.args : '',
        options: options.filter((o) => o.optionId !== '')
      }
    });
  }

  // ---- agent and sessions --------------------------------------------------

  private request(method: string, params: unknown): Promise<unknown> {
    const id = this.nextRequest++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, {resolve, reject});
      this.post({t: 'request', id, method, params});
    });
  }

  private ensureAgent(): Promise<void> {
    if (this.state.status.state === 'ready') {
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      this.readyWaiters.push({resolve, reject});
      if (this.state.status.state !== 'starting') {
        this.post({t: 'start', cwd: this.host?.active()?.cwd || undefined});
      }
    });
  }

  private async newSession(): Promise<{id: string; modes: unknown}> {
    await this.ensureAgent();
    const cwd = this.state.status.cwd ?? '';
    const result = await this.request('session/new', {cwd, mcpServers: []});
    if (!isRecord(result) || typeof result.sessionId !== 'string') {
      throw {code: -32603, message: 'session/new returned no session id'} satisfies RpcErrorShape;
    }
    return {id: result.sessionId, modes: result.modes};
  }

  private ensureSession(): Promise<string> {
    if (this.sessionId) {
      return Promise.resolve(this.sessionId);
    }
    if (!this.sessionPromise) {
      const promise = (async () => {
        const {id, modes} = await this.newSession();
        // Updates for this session may arrive before the next await returns.
        this.sessionId = id;
        let conversation = applyModes(this.state.conversation, modes);
        const wanted = this.config.defaultMode;
        if (conversation.mode !== wanted && conversation.modes.some((m) => m.id === wanted)) {
          await this.request('session/set_mode', {sessionId: id, modeId: wanted});
          conversation = {...applyModes(this.state.conversation, modes), mode: wanted};
        } else {
          conversation = applyModes(this.state.conversation, modes);
        }
        this.patch({conversation, hasSession: true});
        return id;
      })();
      this.sessionPromise = promise;
      promise.then(
        () => {
          if (this.sessionPromise === promise) {
            this.sessionPromise = null;
          }
        },
        () => {
          if (this.sessionPromise === promise) {
            this.sessionPromise = null;
          }
        }
      );
    }
    return this.sessionPromise;
  }

  /**
   * What may follow the line being typed, asked of ChatCLI. Empty when this
   * ChatCLI does not complete, or has nothing to offer.
   */
  async complete(line: string): Promise<Completion> {
    if (this.state.status.state !== 'ready' || this.state.status.extensions?.complete !== true || !this.sessionId) {
      return noCompletion;
    }
    try {
      return parseCompletion(await this.request('_chatcli/complete', {sessionId: this.sessionId, line}));
    } catch {
      return noCompletion;
    }
  }

  // ---- panel ---------------------------------------------------------------

  open(): void {
    this.storage?.setItem(openKey, '1');
    this.patch({open: true, focusToken: this.state.focusToken + 1});
    if (this.state.status.state === 'stopped') {
      this.ensureAgent().catch(() => {});
    }
    this.prepare();
  }

  /**
   * Opens the conversation's session as soon as there is a panel to show it
   * in: the modes and the slash commands come with the session, and the panel
   * offers both before the first message.
   */
  private prepare(): void {
    if (this.state.open && this.state.status.state === 'ready') {
      this.ensureSession().catch(() => {});
      if (this.checkedReady !== this.readyCount) {
        this.checkedReady = this.readyCount;
        void this.lookOver();
      }
    }
  }

  // ---- setup: install, providers, updates ----------------------------------

  private setupRequest<T>(request: SetupOp): Promise<T> {
    const id = this.nextRequest++;
    return new Promise<T>((resolve, reject) => {
      this.setupPending.set(id, {resolve: resolve as (value: unknown) => void, reject});
      this.post({t: 'setup', id, request});
    });
  }

  private patchSetup(partial: Partial<SetupState>): void {
    this.patch({setup: {...this.state.setup, ...partial}});
  }

  private setupFailed(err: unknown, extra: Partial<SetupState> = {}): void {
    const reason = isRecord(err) && typeof err.reason === 'string' ? err.reason : 'failed';
    this.patchSetup({...extra, error: reason, errorDetail: errorMessage(err)});
  }

  private async loadSetupInfo(): Promise<void> {
    if (this.state.setup.info) {
      return;
    }
    try {
      this.patchSetup({info: await this.setupRequest<SetupInfo>({op: 'info'})});
    } catch {
      // The card works without it: it only loses the paths it would show.
    }
  }

  /** What a freshly started agent is checked for: a usable provider, a newer release. */
  private async lookOver(): Promise<void> {
    const providers = await this.refreshProviders();
    if (providers && providers.available.length === 0) {
      this.openProviders(false);
    }
    await this.checkUpdate(false);
  }

  /** Downloads and installs ChatCLI, then connects to it. */
  async installChatcli(): Promise<void> {
    if (this.state.setup.install === 'running') {
      return;
    }
    this.patchSetup({install: 'running', percent: 0, error: '', errorDetail: ''});
    try {
      await this.setupRequest<{path: string}>({op: 'install'});
      this.patchSetup({install: 'idle', percent: 100, info: null});
      this.recheck();
    } catch (err) {
      this.setupFailed(err, {install: 'failed'});
    }
  }

  async refreshProviders(): Promise<ProviderStatus | null> {
    try {
      const providers = await this.setupRequest<ProviderStatus>({op: 'providers'});
      this.patchSetup({providers});
      return providers;
    } catch {
      return null;
    }
  }

  /** Shows the provider card. */
  openProviders(refresh = true): void {
    this.patchSetup({providersOpen: true, error: '', errorDetail: ''});
    if (!this.state.open) {
      this.open();
    }
    void this.loadSetupInfo();
    void this.refreshStored();
    void this.refreshModels();
    if (refresh) {
      void this.refreshProviders();
    }
  }

  /** Reads what is stored for the providers, so that the card starts from it. */
  async refreshStored(): Promise<void> {
    try {
      this.patchSetup({stored: await this.setupRequest<StoredSettings>({op: 'stored'})});
    } catch {
      // The card works without it: every field starts empty.
    }
  }

  /** Asks ChatCLI which provider and model are in use and which models each provider has. */
  async refreshModels(): Promise<void> {
    if (this.state.status.state !== 'ready' || this.state.status.extensions?.models !== true) {
      return;
    }
    try {
      const params = this.sessionId ? {sessionId: this.sessionId} : {};
      this.patchSetup({models: parseModelCatalog(await this.request('_chatcli/models', params))});
    } catch {
      // The model is then typed by hand.
    }
  }

  /** The provider, model and token limit the terminal's settings fix, which the card shows but does not change. */
  pinned(): {provider: string; model: string; maxTokens: number} {
    return {provider: this.config.provider, model: this.config.model, maxTokens: this.config.maxTokens};
  }

  closeProviders(): void {
    this.patchSetup({providersOpen: false, error: '', errorDetail: ''});
  }

  /** Stores the chosen provider where ChatCLI reads it and restarts the agent on it. */
  async saveProvider(provider: string, values: Record<string, string>, login: boolean, tuning?: Tuning): Promise<void> {
    if (this.state.setup.saving) {
      return;
    }
    this.patchSetup({saving: true, error: '', errorDetail: ''});
    try {
      const {file} = await this.setupRequest<{file: string}>({op: 'save', provider, values, login, tuning});
      this.patchSetup({saving: false, providersOpen: false, providers: null, stored: null, models: null});
      this.newChat();
      this.notice(t('providers.saved', findProvider(provider)?.label ?? provider, file), 'info');
    } catch (err) {
      this.setupFailed(err, {saving: false});
    }
  }

  /** Asks whether a newer ChatCLI exists; updates it when the setting allows. */
  async checkUpdate(force: boolean): Promise<void> {
    const current = this.state.status.agentVersion ?? '';
    if (current === '' || this.state.update.state === 'updating') {
      return;
    }
    let info: UpdateInfo;
    try {
      info = await this.setupRequest<UpdateInfo>({op: 'check-update', current, force});
    } catch {
      return;
    }
    if (!info.newer) {
      if (this.state.update.state !== 'none') {
        this.patch({update: noUpdate});
      }
      return;
    }
    if (this.config.autoUpdate && this.autoTried !== info.latest) {
      this.autoTried = info.latest;
      await this.updateChatcli(info.latest);
    } else if (this.state.update.latest !== info.latest) {
      this.patch({update: {state: 'available', latest: info.latest, detail: ''}});
    }
  }

  /** Runs ChatCLI's updater and moves the panel to the new version. */
  async updateChatcli(latest: string = this.state.update.latest): Promise<void> {
    if (this.state.update.state === 'updating' || latest === '') {
      return;
    }
    this.patch({update: {state: 'updating', latest, detail: ''}});
    let result: UpdateResult;
    try {
      result = await this.setupRequest<UpdateResult>({op: 'update'});
    } catch (err) {
      this.patch({update: {state: 'available', latest, detail: errorMessage(err)}});
      return;
    }
    if (result.version === '' || isNewer(latest, result.version)) {
      // The updater could not do it alone (a manual channel, no rights).
      this.patch({update: {state: 'available', latest, detail: result.output}});
      return;
    }
    this.patch({update: noUpdate});
    // A conversation under way keeps its agent; the next one starts on the new version.
    const idle = !this.state.busy && this.state.conversation.items.every((i) => i.kind === 'notice');
    if (idle) {
      this.newChat();
      this.notice(t('update.done', result.version), 'info');
    } else {
      this.notice(t('update.doneLater', result.version), 'info');
    }
  }

  platform(): string {
    return this.host?.platform ?? '';
  }

  /** True when ChatCLI is not installed: the panel offers the setup guide. */
  needsSetup(): boolean {
    return this.state.status.state === 'error' && this.state.status.code === 'not-found';
  }

  /** Looks for ChatCLI again, after the user had a chance to install it. */
  recheck(): void {
    if (this.needsSetup()) {
      this.ensureAgent().catch(() => {});
    }
  }

  close(): void {
    this.storage?.setItem(openKey, '0');
    this.patch({open: false});
    this.host?.focus();
  }

  toggle(): void {
    if (this.state.open) {
      this.close();
    } else {
      this.open();
    }
  }

  /** Called once the panel is on screen after a reload that left it open. */
  resume(): void {
    if (this.state.open && this.state.status.state === 'stopped') {
      this.ensureAgent().catch(() => {});
    }
  }

  setWidth(width: number, persist: boolean): void {
    const clamped = Math.round(Math.min(1200, Math.max(280, width)));
    if (persist) {
      this.storage?.setItem(widthKey, String(clamped));
    }
    if (clamped !== this.state.width) {
      this.patch({width: clamped});
    }
  }

  private notice(text: string, tone: 'info' | 'error'): void {
    this.patch({conversation: addItem(this.state.conversation, {kind: 'notice', tone, text})});
  }

  private terminalContext(): string {
    const active = this.host?.active();
    if (!active) {
      return '';
    }
    const lines = [`Platform: ${this.host?.platform ?? ''}`];
    if (active.shell) {
      lines.push(`Shell: ${active.shell}`);
    }
    if (active.cwd) {
      lines.push(`Current directory of the user's terminal: ${active.cwd}`);
      const agentCwd = this.state.status.cwd;
      if (agentCwd && agentCwd !== active.cwd) {
        lines.push(`Your own working directory is ${agentCwd}: use absolute paths under the terminal's directory.`);
      }
    }
    return lines.join('\n');
  }

  async send(text: string): Promise<void> {
    const trimmed = text.trim();
    if (trimmed === '') {
      return;
    }
    if (this.state.busy) {
      this.notice(t('err.busy'), 'info');
      return;
    }
    const attachments = this.state.attachments;
    this.patch({
      busy: true,
      attachments: [],
      conversation: addItem(this.state.conversation, {
        kind: 'user',
        text: trimmed,
        attachments: attachments.map((a) => a.label)
      })
    });
    try {
      const sessionId = await this.ensureSession();
      const prompt: unknown[] = [];
      // A command must be the first thing the agent reads: nothing goes before it.
      const isCommand = leadsWithCommand(trimmed);
      const context = this.terminalContext();
      if (!isCommand && context !== '' && context !== this.contextSent) {
        this.contextSent = context;
        prompt.push({type: 'resource', resource: {uri: 'terminal://context', mimeType: 'text/plain', text: context}});
      }
      if (!isCommand) {
        for (const attachment of attachments) {
          prompt.push({
            type: 'resource',
            resource: {uri: `terminal://${attachment.label}`, mimeType: 'text/plain', text: attachment.text}
          });
        }
      }
      prompt.push({type: 'text', text: trimmed});
      const result = await this.request('session/prompt', {sessionId, prompt});
      if (isRecord(result) && result.stopReason === 'cancelled') {
        this.notice(t('panel.cancelled'), 'info');
      }
      if (isRecord(result) && result.stopReason === 'refusal') {
        const last = [...this.state.conversation.items].reverse().find((i) => i.kind === 'agent');
        if (last && last.kind === 'agent' && last.text.includes(noProviderReply)) {
          this.openProviders();
        }
      }
    } catch (err) {
      // A dead agent already reported itself through the status notice.
      if (this.state.status.state === 'ready') {
        this.notice(errorMessage(err), 'error');
      }
    } finally {
      this.patch({busy: false, permission: null});
    }
  }

  cancel(): void {
    if (this.state.permission) {
      this.replyPermission(null);
    }
    if (this.state.busy && this.sessionId) {
      this.post({t: 'notify', method: 'session/cancel', params: {sessionId: this.sessionId}});
    }
  }

  /** Starts over: a fresh agent process in the active terminal's directory. */
  newChat(): void {
    this.teardown(
      {state: 'starting'},
      {conversation: emptyConversation(), attachments: [], focusToken: this.state.focusToken + 1}
    );
    this.readyWaiters.push({resolve: () => {}, reject: () => {}});
    this.post({t: 'start', cwd: this.host?.active()?.cwd || undefined, restart: true});
  }

  async setMode(modeId: string): Promise<void> {
    if (modeId === this.state.conversation.mode || this.state.busy) {
      return;
    }
    try {
      const sessionId = await this.ensureSession();
      await this.request('session/set_mode', {sessionId, modeId});
      this.patch({conversation: {...this.state.conversation, mode: modeId}});
    } catch (err) {
      if (this.state.status.state === 'ready') {
        this.notice(errorMessage(err), 'error');
      }
    }
  }

  replyPermission(optionId: string | null): void {
    const prompt = this.state.permission;
    if (!prompt) {
      return;
    }
    this.post({
      t: 'permission-reply',
      key: prompt.key,
      outcome: optionId === null ? {outcome: 'cancelled'} : {outcome: 'selected', optionId}
    });
    this.patch({permission: null});
  }

  attach(label: string, text: string): void {
    const attachment = {id: this.nextAttachment++, label, text};
    this.patch({
      open: true,
      attachments: [...this.state.attachments, attachment].slice(-6),
      focusToken: this.state.focusToken + 1
    });
    this.storage?.setItem(openKey, '1');
  }

  /**
   * A command finished in a terminal. The first one after a written command
   * is that command's outcome: it waits in the panel, in sight, and goes with
   * the next message, so "why did it fail?" needs no explaining.
   */
  commandFinished(uid: string, label: string, text: string): void {
    if (!this.awaitingRun.delete(uid)) {
      return;
    }
    const id = this.nextAttachment++;
    const kept = this.state.attachments.filter((a) => a.id !== this.outcomeId);
    this.outcomeId = id;
    this.patch({attachments: [...kept, {id, label, text}].slice(-6)});
  }

  detach(id: number): void {
    this.patch({attachments: this.state.attachments.filter((a) => a.id !== id)});
  }

  /** Sends a finished command and its output to the conversation. */
  askAboutBlock(label: string, text: string, intent: 'explain' | 'fix', failed: boolean): void {
    this.attach(label, text);
    const key: MessageKey = intent === 'fix' ? 'prompt.fix' : failed ? 'prompt.explainFailed' : 'prompt.explain';
    void this.send(t(key));
  }

  // ---- command from a description -------------------------------------------

  setAskOpen(open: boolean): void {
    this.patch({askOpen: open});
    if (!open) {
      this.host?.focus();
    }
  }

  private showToast(toast: Toast | null, autoHideMs?: number): void {
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    this.patch({toast});
    if (toast && autoHideMs) {
      this.toastTimer = setTimeout(() => this.patch({toast: null}), autoHideMs);
    }
  }

  dismissToast(): void {
    this.showToast(null);
  }

  /** A short error message over the terminal. */
  flash(text: string): void {
    this.showToast({uid: '', text, tone: 'error'}, 4000);
  }

  /** The description box: a command for the active terminal. */
  submitDescription(description: string): void {
    const active = this.host?.active();
    if (active) {
      void this.generateCommand(active.uid, description);
    }
  }

  /**
   * Writes a command from a description, as a turn of the panel's own
   * conversation: the agent reads what was said before, and what it wrote
   * stays there for the questions that follow. The turn runs in chat mode,
   * where the agent only answers, and the conversation's mode comes back.
   */
  async generateCommand(uid: string, description: string): Promise<void> {
    const request = description.trim();
    if (request === '') {
      return;
    }
    if (this.state.busy) {
      this.showToast({uid, text: t('nl.busy'), tone: 'error'}, 5000);
      return;
    }
    const outcome = this.state.attachments.filter((a) => a.id === this.outcomeId);
    this.commandReply = '';
    this.showToast({uid, text: t('nl.generating'), tone: 'progress'});
    this.patch({
      busy: true,
      attachments: this.state.attachments.filter((a) => a.id !== this.outcomeId),
      conversation: addItem(this.state.conversation, {
        kind: 'user',
        text: request,
        attachments: outcome.map((a) => a.label),
        command: true
      })
    });
    let sessionId = '';
    let restore = '';
    try {
      sessionId = await this.ensureSession();
      const {mode, modes} = this.state.conversation;
      this.commandTurn = true;
      if (mode !== 'chat' && modes.some((m) => m.id === 'chat')) {
        await this.request('session/set_mode', {sessionId, modeId: 'chat'});
        restore = mode;
      }
      const active = this.host?.active();
      const shell = active?.uid === uid && active.shell ? active.shell : 'sh';
      const cwd = active?.uid === uid ? active.cwd : '';
      const instruction = [
        'Write one shell command for the request below. I will run it myself in my terminal.',
        `Target: ${shell} on ${this.host?.platform ?? 'unix'}${cwd ? `, current directory ${cwd}` : ''}.`,
        'Answer with the command alone, in one fenced code block: no explanation, no comments.',
        'If several steps are needed, join them into one line with && or pipes.',
        'Use what this conversation already holds (values, names, paths, earlier commands and their results) wherever the request refers to it.',
        '',
        `Request: ${request}`
      ].join('\n');
      const prompt: unknown[] = outcome.map((a) => ({
        type: 'resource',
        resource: {uri: `terminal://${a.label}`, mimeType: 'text/plain', text: a.text}
      }));
      prompt.push({type: 'text', text: instruction});
      const result = await this.request('session/prompt', {sessionId, prompt});
      const stop = isRecord(result) ? result.stopReason : '';
      if (stop === 'cancelled') {
        this.showToast(null);
        this.notice(t('panel.cancelled'), 'info');
        return;
      }
      if (stop === 'refusal') {
        this.showToast({uid, text: t('nl.failed', this.commandReply.trim()), tone: 'error'}, 8000);
        if (this.commandReply.includes(noProviderReply)) {
          this.openProviders();
        }
        return;
      }
      const command = extractCommand(this.commandReply);
      if (command === '') {
        this.showToast({uid, text: t('nl.empty'), tone: 'error'}, 6000);
        return;
      }
      this.showToast(null);
      this.awaitingRun.add(uid);
      this.host?.paste(uid, command);
    } catch (err) {
      this.showToast({uid, text: t('nl.failed', errorMessage(err)), tone: 'error'}, 8000);
    } finally {
      if (restore !== '' && this.sessionId === sessionId) {
        // A failure here means the agent is gone, and its session with it.
        await this.request('session/set_mode', {sessionId, modeId: restore}).catch(() => {});
      }
      this.commandTurn = false;
      this.patch({busy: false, permission: null});
    }
  }
}

export const controller = new Controller();
