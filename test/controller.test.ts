// The renderer controller against the real bridge and the scripted agent,
// joined in-process the way Hyper's window rpc joins them.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {afterEach, test} from 'node:test';
import {fileURLToPath} from 'node:url';

import {AgentBridge} from '../src/main/agent-bridge.ts';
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

function setup(config: Partial<PluginConfig> = {}) {
  const cfg = {...defaultConfig, binary: process.execPath, ...config};
  const listeners = new Set<(data: never) => void>();
  const toMain: ToMain[] = [];
  const pasted: Array<[string, string]> = [];
  const bridge = new AgentBridge({
    send: (message: ToRenderer) => setImmediate(() => listeners.forEach((l) => l(message as never))),
    getConfig: () => cfg,
    version: 'test',
    environment: async () => ({PATH: process.env.PATH ?? ''}),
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
  return {controller, bridge, toMain, pasted, until, deliver, cfg};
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

test('a description becomes a command typed at the prompt, outside the conversation', async () => {
  const {controller, bridge, pasted, toMain} = setup();
  await controller.generateCommand('u1', 'list big files');
  assert.deepEqual(pasted, [['u1', 'echo generated-for list big files']]);
  const state = controller.getState();
  assert.equal(state.conversation.items.length, 0);
  assert.equal(state.toast, null);
  // The helper runs in chat mode, in its own session.
  const modes = toMain.filter((m) => m.t === 'request' && m.method === 'session/set_mode');
  assert.equal(modes.length, 1);
  assert.equal((modes[0] as {params: {modeId: string}}).params.modeId, 'chat');
  await controller.generateCommand('u1', 'another one');
  assert.equal(toMain.filter((m) => m.t === 'request' && m.method === 'session/new').length, 1);
  assert.equal(pasted.length, 2);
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
