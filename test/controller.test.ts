// The renderer controller against the real bridge and the scripted agent,
// joined in-process the way Hyper's window rpc joins them.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {afterEach, test} from 'node:test';
import {fileURLToPath} from 'node:url';

import {AgentBridge} from '../src/main/agent-bridge.ts';
import {SetupError, SetupService} from '../src/main/setup.ts';
import {defaultConfig} from '../src/shared/config.ts';
import type {PluginConfig} from '../src/shared/config.ts';
import {setLocale} from '../src/shared/i18n.ts';
import {CH_TO_MAIN, CH_TO_RENDERER} from '../src/shared/protocol.ts';
import type {ToMain, ToRenderer} from '../src/shared/protocol.ts';
import {Controller} from '../src/renderer/controller.ts';
import type {State} from '../src/renderer/controller.ts';

const fakeAgent = fileURLToPath(new URL('./fixtures/fake-agent.mjs', import.meta.url));
setLocale('en');

// A failed assertion must not leave an agent process holding the run open.
const bridges: AgentBridge[] = [];
afterEach(() => {
  for (const bridge of bridges.splice(0)) {
    bridge.stop(true);
  }
});

/** The machine the setup acts on, scripted: no network, no ChatCLI, no files. */
class FakeSetup extends SetupService {
  available = ['OPENAI'];
  release = '9.9.9';
  installed = false;
  installError: SetupError | null = null;
  updatedTo = '';
  saved: Array<{id: string; values: Record<string, string>; login: boolean}> = [];
  calls: string[] = [];
  override canInstall() {
    return true;
  }
  override installPath() {
    return '/home/u/.chatcli/bin/chatcli';
  }
  override dotenvPath() {
    return '/home/u/.chatcli/.env';
  }
  override async install(onProgress: (percent: number) => void) {
    this.calls.push('install');
    onProgress(40);
    if (this.installError) {
      throw this.installError;
    }
    this.installed = true;
    return this.installPath();
  }
  tuned: unknown[] = [];
  override saveProvider(id: string, values: Record<string, string>, login: boolean, _env?: Record<string, string>, tuning?: unknown) {
    this.calls.push('save');
    this.tuned.push(tuning);
    if (id === 'XAI' && !values.XAI_API_KEY) {
      throw new SetupError('fields', 'XAI_API_KEY');
    }
    this.saved.push({id, values, login});
    this.available = [id];
    return this.dotenvPath();
  }
  override async providers() {
    this.calls.push('providers');
    return {active: this.available[0] ?? '', available: this.available};
  }
  override async checkUpdate(current: string) {
    this.calls.push('check-update');
    return {current, latest: this.release, newer: this.release !== current};
  }
  override async update() {
    this.calls.push('update');
    return {ok: this.updatedTo !== '', version: this.updatedTo || '9.9.9', output: 'Run: brew upgrade chatcli'};
  }
}

function setup(config: Partial<PluginConfig> = {}, missing = false, agentEnv: Record<string, string> = {}) {
  const cfg = {...defaultConfig, binary: process.execPath, ...config};
  const machine = new FakeSetup();
  const listeners = new Set<(data: never) => void>();
  const toMain: ToMain[] = [];
  const pasted: Array<[string, string]> = [];
  const bridge = new AgentBridge({
    send: (message: ToRenderer) => setImmediate(() => listeners.forEach((l) => l(message as never))),
    getConfig: () => cfg,
    version: 'test',
    environment: async () => ({PATH: process.env.PATH ?? '', ...agentEnv}),
    setup: machine,
    spawn: (command, _args, options) => spawn(command, [fakeAgent], options)
  });
  bridges.push(bridge);
  const controller = new Controller();
  controller.setConfig(cfg);
  controller.connect(
    {
      on: (channel, listener) => void (channel === CH_TO_RENDERER && listeners.add(listener)),
      removeListener: (_channel, listener) => void listeners.delete(listener),
      emit: (channel, data) => {
        if (channel === CH_TO_MAIN) {
          toMain.push(data as ToMain);
          setImmediate(() => bridge.handle(data as ToMain));
        }
      }
    },
    {
      platform: 'darwin',
      active: () => ({uid: 'u1', cwd: process.cwd(), shell: 'zsh'}),
      paste: (uid, text) => void pasted.push([uid, text]),
      run: () => {},
      focus: () => {}
    }
  );
  const until = async (predicate: (s: State) => boolean, what: string) => {
    const deadline = Date.now() + 10000;
    while (!predicate(controller.getState())) {
      if (Date.now() > deadline) {
        throw new Error(`timed out waiting for ${what}: ${JSON.stringify(controller.getState().conversation.items)}`);
      }
      await new Promise((r) => setTimeout(r, 10));
    }
    return controller.getState();
  };
  const deliver = (message: ToRenderer) => listeners.forEach((l) => l(message as never));
  // A machine without ChatCLI until the setup installs it.
  if (missing) {
    const found = cfg.binary;
    cfg.binary = '/nonexistent/chatcli';
    const install = machine.install.bind(machine);
    machine.install = async (onProgress) => {
      const path = await install(onProgress);
      cfg.binary = found;
      return path;
    };
  }
  return {controller, bridge, toMain, pasted, until, deliver, cfg, machine};
}

const kinds = (s: State) => s.conversation.items.map((i) => i.kind);
const lastAgent = (s: State) => {
  const agents = s.conversation.items.filter((i) => i.kind === 'agent');
  const last = agents[agents.length - 1];
  return last && last.kind === 'agent' ? last.text : '';
};

test('a prompt starts the agent, opens a session and streams the answer', async () => {
  const {controller, bridge, until} = setup();
  const sending = controller.send('  hi there ');
  assert.equal(controller.getState().busy, true);
  await sending;
  const state = await until((s) => !s.busy, 'idle');
  assert.deepEqual(kinds(state), ['user', 'agent']);
  // The first prompt carries the terminal context, then the user's text.
  assert.match(lastAgent(state), /^echo: \[terminal:\/\/context\]\nPlatform: darwin\nShell: zsh\nCurrent directory of the user's terminal: /);
  assert.match(lastAgent(state), /\nhi there$/);
  assert.equal(state.status.state, 'ready');
  assert.equal(state.status.agentName, 'fake-agent');
  assert.equal(state.conversation.mode, 'coder');
  assert.deepEqual(state.conversation.modes.map((m) => m.id), ['coder', 'chat', 'agent']);
  assert.deepEqual(state.conversation.commands.map((c) => c.name), ['switch', 'session']);

  // Unchanged context is not repeated; a slash command goes out bare.
  await controller.send('again');
  assert.equal(lastAgent(controller.getState()), 'echo: again');
  await controller.send('/session list');
  assert.equal(lastAgent(controller.getState()), 'echo: /session list');
  bridge.stop(true);
});

test('attachments travel as resources and are consumed by the prompt', async () => {
  const {controller, bridge} = setup();
  controller.attach('make test', '$ make test\n[exit code: 2]\nboom');
  assert.equal(controller.getState().open, true);
  assert.equal(controller.getState().attachments.length, 1);
  await controller.send('why?');
  const state = controller.getState();
  assert.equal(state.attachments.length, 0);
  const user = state.conversation.items[0];
  assert.ok(user.kind === 'user');
  assert.deepEqual(user.attachments, ['make test']);
  assert.match(lastAgent(state), /\[terminal:\/\/make test\]\n\$ make test\n\[exit code: 2\]\nboom\nwhy\?$/);
  bridge.stop(true);
});

test('thoughts, tool calls and the plan land in the conversation', async () => {
  const {controller, bridge} = setup();
  await controller.send('use a tool');
  const state = controller.getState();
  assert.deepEqual(kinds(state), ['user', 'thought', 'tool', 'plan', 'agent']);
  const tool = state.conversation.items[2];
  assert.ok(tool.kind === 'tool' && tool.status === 'completed' && tool.output === 'a.txt\nb.txt');
  bridge.stop(true);
});

test('a permission request waits for the user, and the answer reaches the agent', async () => {
  const {controller, bridge, until} = setup();
  const sending = controller.send('ask permission');
  const asked = await until((s) => s.permission !== null, 'permission prompt');
  assert.equal(asked.permission?.title, 'Run rm -rf build');
  assert.equal(asked.permission?.detail, 'rm -rf build');
  assert.deepEqual(asked.permission?.options.map((o) => o.optionId), ['allow-once', 'reject-once']);
  assert.equal(asked.open, true);
  controller.replyPermission('allow-once');
  await sending;
  assert.equal(lastAgent(controller.getState()), 'permission: selected allow-once');
  assert.equal(controller.getState().permission, null);

  const again = controller.send('ask permission again');
  await until((s) => s.permission !== null, 'second permission prompt');
  controller.replyPermission(null);
  await again;
  assert.equal(lastAgent(controller.getState()), 'permission: cancelled');
  bridge.stop(true);
});

test('cancel stops a running prompt', async () => {
  const {controller, bridge, until} = setup();
  const sending = controller.send('slow task');
  await until((s) => lastAgent(s) === 'working', 'first chunk');
  // A second prompt while one runs is refused, not queued.
  await controller.send('impatient');
  assert.equal(controller.getState().conversation.items.filter((i) => i.kind === 'user').length, 1);
  controller.cancel();
  await sending;
  const state = controller.getState();
  assert.equal(state.busy, false);
  const last = state.conversation.items[state.conversation.items.length - 1];
  assert.ok(last.kind === 'notice' && last.text === 'Cancelled.');
  bridge.stop(true);
});

test('a description becomes a command typed at the prompt, as a turn of the conversation', async () => {
  const {controller, bridge, pasted, toMain} = setup();
  await controller.send('the port is 8443');
  await controller.generateCommand('u1', 'list big files');
  assert.deepEqual(pasted, [['u1', 'echo generated-for list big files']]);
  const state = controller.getState();
  assert.equal(state.toast, null);
  assert.equal(state.busy, false);
  // The request and the command are part of what the panel shows.
  const items = state.conversation.items;
  const asked = items[items.length - 2];
  assert.ok(asked.kind === 'user' && asked.command === true && asked.text === 'list big files');
  assert.ok(lastAgent(state).includes('echo generated-for list big files'));
  // One session for both: the agent reads the conversation when it writes the command.
  assert.equal(toMain.filter((m) => m.t === 'request' && m.method === 'session/new').length, 1);
  const prompts = toMain.filter((m) => m.t === 'request' && m.method === 'session/prompt') as Array<{
    params: {sessionId: string; prompt: Array<{text?: string}>};
  }>;
  assert.equal(prompts.length, 2);
  assert.equal(prompts[0].params.sessionId, prompts[1].params.sessionId);
  assert.ok(!JSON.stringify(prompts[1].params).includes('independent'));
  // The turn borrows chat mode and gives the conversation's mode back.
  const modes = toMain.filter((m) => m.t === 'request' && m.method === 'session/set_mode') as Array<{params: {modeId: string}}>;
  assert.deepEqual(modes.map((m) => m.params.modeId), ['chat', 'coder']);
  assert.equal(state.conversation.mode, 'coder');
  await controller.send('and now?');
  assert.equal(controller.getState().conversation.mode, 'coder');
  bridge.stop(true);
});

test('a conversation in chat mode writes commands without changing mode', async () => {
  const {controller, bridge, pasted, toMain} = setup({defaultMode: 'chat'});
  await controller.generateCommand('u1', 'list files');
  assert.equal(pasted.length, 1);
  const modes = toMain.filter((m) => m.t === 'request' && m.method === 'session/set_mode');
  assert.equal(modes.length, 1);
  assert.equal(controller.getState().conversation.mode, 'chat');
  bridge.stop(true);
});

test('the outcome of a written command waits in the panel and goes with the next message', async () => {
  const {controller, bridge, toMain} = setup();
  // A command that was not written here is nobody's outcome.
  controller.commandFinished('u1', 'ls', '$ ls\n[exit code: 0]');
  assert.equal(controller.getState().attachments.length, 0);
  await controller.generateCommand('u1', 'list files');
  controller.commandFinished('u1', 'echo generated-for list files', '$ echo generated-for list files\n[exit code: 1]\nboom');
  controller.commandFinished('u1', 'ls', '$ ls\n[exit code: 0]');
  const waiting = controller.getState().attachments;
  assert.deepEqual(waiting.map((a) => a.label), ['echo generated-for list files']);
  assert.equal(controller.getState().open, false);
  await controller.send('why did it fail?');
  const prompts = toMain.filter((m) => m.t === 'request' && m.method === 'session/prompt');
  assert.ok(JSON.stringify(prompts[prompts.length - 1]).includes('boom'));
  assert.equal(controller.getState().attachments.length, 0);
  bridge.stop(true);
});

test('a description is refused while the conversation is answering, and a failed one types nothing', async () => {
  const {controller, bridge, pasted, until} = setup();
  const sending = controller.send('slow task');
  await until((s) => lastAgent(s) === 'working', 'first chunk');
  await controller.generateCommand('u1', 'list files');
  assert.equal(pasted.length, 0);
  assert.equal(controller.getState().toast?.tone, 'error');
  controller.cancel();
  await sending;
  await controller.generateCommand('u1', 'noprovider Request: x');
  assert.equal(pasted.length, 0);
  assert.equal(controller.getState().toast?.tone, 'error');
  assert.equal(controller.getState().conversation.mode, 'coder');
  bridge.stop(true);
});

test('the configured default mode is applied to a new conversation', async () => {
  const {controller, bridge} = setup({defaultMode: 'chat'});
  await controller.send('hello');
  assert.equal(controller.getState().conversation.mode, 'chat');
  await controller.setMode('agent');
  assert.equal(controller.getState().conversation.mode, 'agent');
  bridge.stop(true);
});

test('a crash is reported once, and a new conversation brings the agent back', async () => {
  const {controller, bridge, until} = setup();
  await controller.send('please crash');
  const state = await until((s) => s.status.state === 'error', 'error status');
  assert.equal(state.busy, false);
  assert.equal(state.hasSession, false);
  const notices = state.conversation.items.filter((i) => i.kind === 'notice');
  assert.equal(notices.length, 1);
  assert.ok(notices[0].kind === 'notice' && notices[0].tone === 'error');

  controller.newChat();
  const fresh = await until((s) => s.status.state === 'ready', 'restart');
  assert.equal(fresh.conversation.items.length, 0);
  await controller.send('back');
  assert.match(lastAgent(controller.getState()), /back$/);
  bridge.stop(true);
});

test('an open panel has its modes and slash commands before the first message', async () => {
  const {controller, toMain, until} = setup();
  controller.open();
  const state = await until((s) => s.conversation.commands.length > 0, 'the commands');
  assert.ok(state.conversation.modes.length > 0);
  assert.equal(state.conversation.items.length, 0);
  assert.equal(toMain.filter((m) => m.t === 'request' && m.method === 'session/prompt').length, 0);
  // The first message uses that session instead of opening another.
  await controller.send('first');
  assert.equal(toMain.filter((m) => m.t === 'request' && m.method === 'session/new').length, 1);
});

test('a plugin reload under an open panel brings the agent back', async () => {
  const {controller, bridge, deliver, until} = setup();
  controller.open();
  await until((s) => s.status.state === 'ready', 'the first start');
  // Hyper reloads its plugins: the old main side stops its agent...
  bridge.stop();
  await until((s) => s.status.state === 'stopped', 'the stop');
  // ...and the new one announces itself to the renderer that stayed.
  deliver({t: 'attached'});
  await until((s) => s.status.state === 'ready', 'the agent again');
  await controller.send('hello again');
  assert.match(lastAgent(controller.getState()), /hello again$/);
  assert.equal(controller.getState().conversation.items.filter((i) => i.kind === 'notice').length, 0);
});

test('a start that nobody heard is repeated when the bridge attaches', async () => {
  const {controller, toMain, deliver, until} = setup();
  const sent = controller.send('early');
  // The renderer believes the agent is starting, but that bridge is gone.
  deliver({t: 'attached'});
  await sent;
  await until((s) => s.status.state === 'ready', 'the agent');
  assert.ok(toMain.filter((m) => m.t === 'start').length >= 2);
  assert.match(lastAgent(controller.getState()), /early$/);
});

test('a missing ChatCLI asks for setup, and the panel connects once it is installed', async () => {
  const {controller, cfg, until} = setup({binary: '/nonexistent/bin/chatcli'});
  controller.open();
  const missing = await until((s) => s.status.state === 'error', 'the missing binary');
  assert.equal(missing.status.code, 'not-found');
  assert.equal(controller.needsSetup(), true);
  // The guide stands in for the error: nothing is added to the conversation.
  assert.equal(missing.conversation.items.length, 0);

  // Looking again while it is still missing changes nothing.
  controller.recheck();
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(controller.getState().conversation.items.length, 0);
  assert.equal(controller.needsSetup(), true);

  // The user installs it from the terminal; the next finished command looks again.
  cfg.binary = process.execPath;
  controller.recheck();
  const ready = await until((s) => s.status.state === 'ready' && s.conversation.commands.length > 0, 'the agent');
  assert.equal(controller.needsSetup(), false);
  assert.equal(ready.conversation.items.length, 0);
});

test('panel width and open state persist', () => {
  const store = new Map<string, string>();
  const storage = {getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v)};
  const rpc = {on: () => {}, removeListener: () => {}, emit: () => {}};
  const host = {platform: 'linux', active: () => null, paste: () => {}, run: () => {}, focus: () => {}};
  const first = new Controller();
  first.connect(rpc, host, storage);
  first.setWidth(5000, true);
  first.open();
  assert.equal(first.getState().width, 1200);
  const second = new Controller();
  second.connect(rpc, host, storage);
  assert.equal(second.getState().width, 1200);
  assert.equal(second.getState().open, true);
  second.close();
  const third = new Controller();
  third.connect(rpc, host, storage);
  assert.equal(third.getState().open, false);
});

test('setup: a machine without ChatCLI installs it from the panel and connects', async () => {
  const {controller, machine, until} = setup({}, true);
  controller.open();
  let state = await until((s) => s.status.code === 'not-found' && s.setup.info !== null, 'the setup guide');
  assert.equal(controller.needsSetup(), true);
  assert.deepEqual(state.setup.info, {
    canInstall: true,
    installPath: '/home/u/.chatcli/bin/chatcli',
    dotenvPath: '/home/u/.chatcli/.env',
    command: '/nonexistent/chatcli'
  });
  // No incident is reported for a ChatCLI that was never there.
  assert.deepEqual(kinds(state), []);

  machine.installError = new SetupError('checksum', 'chatcli-darwin-arm64');
  await controller.installChatcli();
  state = controller.getState();
  assert.equal(state.setup.install, 'failed');
  assert.equal(state.setup.error, 'checksum');
  assert.equal(controller.needsSetup(), true);

  machine.installError = null;
  await controller.installChatcli();
  state = await until((s) => s.status.state === 'ready', 'the agent');
  assert.equal(state.setup.install, 'idle');
  assert.equal(state.setup.error, '');
  assert.equal(machine.installed, true);
});

test('setup: with no usable provider the panel asks for one, stores it and restarts the agent', async () => {
  const {controller, machine, until, toMain} = setup();
  machine.available = [];
  controller.open();
  let state = await until((s) => s.setup.providersOpen, 'the provider card');
  assert.deepEqual(state.setup.providers, {active: '', available: []});

  await controller.saveProvider('XAI', {}, false);
  state = controller.getState();
  assert.equal(state.setup.error, 'fields');
  assert.equal(state.setup.errorDetail, 'XAI_API_KEY');
  assert.equal(state.setup.providersOpen, true);

  const starts = toMain.filter((m) => m.t === 'start').length;
  await controller.saveProvider('CLAUDEAI', {}, true);
  assert.deepEqual(machine.saved, [{id: 'CLAUDEAI', values: {}, login: true}]);
  state = await until((s) => s.status.state === 'ready' && s.setup.providers?.active === 'CLAUDEAI', 'the agent on the new provider');
  assert.equal(state.setup.providersOpen, false);
  assert.equal(toMain.filter((m) => m.t === 'start').length, starts + 1);
  assert.equal(toMain.filter((m) => m.t === 'start').pop()?.restart, true);
  const notice = state.conversation.items.find((i) => i.kind === 'notice');
  assert.equal(notice?.kind === 'notice' ? notice.text : '', 'Anthropic (Claude) is now the provider. Stored in /home/u/.chatcli/.env.');
});

test('setup: an answer that says no provider is configured opens the provider card', async () => {
  const {controller, until} = setup();
  await controller.send('noprovider');
  const state = await until((s) => !s.busy && s.setup.providersOpen, 'the provider card');
  assert.match(lastAgent(state), /no LLM provider is configured/);
  controller.closeProviders();
  assert.equal(controller.getState().setup.providersOpen, false);
});

test('update: a newer ChatCLI is installed by its own updater, once, and the idle panel moves to it', async () => {
  const {controller, machine, until} = setup();
  machine.release = '10.0.0';
  machine.updatedTo = '10.0.0';
  controller.open();
  const state = await until((s) => s.conversation.items.some((i) => i.kind === 'notice'), 'the update notice');
  const notice = state.conversation.items.find((i) => i.kind === 'notice');
  assert.equal(notice?.kind === 'notice' ? notice.text : '', 'ChatCLI was updated to 10.0.0.');
  await until((s) => s.status.state === 'ready' && s.update.state === 'available', 'the restarted agent');
  // The scripted agent still reports 9.9.9: the same release is not tried twice.
  assert.equal(machine.calls.filter((c) => c === 'update').length, 1);
});

test('update: when the updater cannot do it alone, or the setting is off, the panel offers it', async () => {
  const manual = setup();
  manual.machine.release = '10.0.0';
  manual.controller.open();
  let state = await manual.until((s) => s.update.state === 'available', 'the update card');
  assert.deepEqual(state.update, {state: 'available', latest: '10.0.0', detail: 'Run: brew upgrade chatcli'});
  assert.deepEqual(kinds(state), []);

  const off = setup({autoUpdate: false});
  off.machine.release = '10.0.0';
  off.controller.open();
  state = await off.until((s) => s.update.state === 'available', 'the update card');
  assert.equal(state.update.detail, '');
  assert.equal(off.machine.calls.includes('update'), false);
  off.machine.updatedTo = '10.0.0';
  await off.controller.updateChatcli();
  assert.equal(off.machine.calls.filter((c) => c === 'update').length, 1);
  // The idle panel restarts its agent on the new version.
  await off.until((s) => s.status.state === 'ready' && s.conversation.items.some((i) => i.kind === 'notice'), 'the restarted agent');
});

test('update: a conversation under way keeps its agent', async () => {
  const {controller, machine, until} = setup({autoUpdate: false});
  await controller.send('hello');
  await until((s) => !s.busy, 'idle');
  machine.release = '10.0.0';
  machine.updatedTo = '10.0.0';
  await controller.checkUpdate(true);
  await controller.updateChatcli();
  const state = controller.getState();
  assert.equal(state.status.state, 'ready');
  assert.deepEqual(kinds(state), ['user', 'agent', 'notice']);
  const notice = state.conversation.items[2];
  assert.match(notice.kind === 'notice' ? notice.text : '', /^ChatCLI was updated to 10\.0\.0\. This conversation stays/);
});

test('a ChatCLI that completes is asked about the line; an older one is not', async () => {
  const modern = setup({}, false, {FAKE_AGENT_EXTENSIONS: '1'});
  modern.controller.open();
  await modern.until((s) => s.hasSession, 'the session');
  assert.deepEqual(modern.controller.getState().status.extensions, {complete: true, models: true});
  assert.deepEqual(await modern.controller.complete('/session l'), {
    word: 'l',
    items: [
      {text: 'list', description: 'List sessions'},
      {text: 'load', description: 'Load a session'}
    ]
  });
  assert.deepEqual(await modern.controller.complete('/nothing '), {word: '', items: []});

  const older = setup();
  older.controller.open();
  await older.until((s) => s.hasSession, 'the session');
  assert.deepEqual(older.controller.getState().status.extensions, {complete: false, models: false});
  assert.deepEqual(await older.controller.complete('/session l'), {word: '', items: []});
  assert.ok(!older.toMain.some((m) => m.t === 'request' && m.method === '_chatcli/complete'));
});

test('the provider card starts from what is stored and in use, and saves the model with the provider', async () => {
  const {controller, until, machine} = setup({}, false, {FAKE_AGENT_EXTENSIONS: '1'});
  machine.available = ['OPENAI'];
  controller.open();
  await until((s) => s.hasSession, 'the session');
  controller.openProviders();
  const state = await until((s) => s.setup.stored !== null && s.setup.models !== null, 'what is stored and the models');
  assert.equal(state.setup.stored?.file, '/home/u/.chatcli/.env');
  assert.deepEqual(state.setup.models, {activeProvider: 'OPENAI', activeModel: 'gpt-test', models: {OPENAI: ['gpt-test', 'gpt-other'], XAI: ['grok-test']}});

  await controller.saveProvider('OPENAI', {}, true, {model: 'gpt-other', maxTokens: 4096});
  assert.deepEqual(machine.tuned, [{model: 'gpt-other', maxTokens: 4096}]);
  // What the card knew belongs to the agent that was replaced.
  assert.equal(controller.getState().setup.stored, null);
  assert.equal(controller.getState().setup.models, null);
  await until((s) => s.status.state === 'ready' && s.hasSession && s.setup.providers?.active === 'OPENAI', 'the agent started again');
});

test('the provider and model named in the settings are what the card shows as fixed', () => {
  const {controller} = setup({provider: 'XAI', model: 'grok-test', maxTokens: 2048});
  assert.deepEqual(controller.pinned(), {provider: 'XAI', model: 'grok-test', maxTokens: 2048});
});
