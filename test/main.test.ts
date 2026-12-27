import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {afterEach, test} from 'node:test';
import {fileURLToPath} from 'node:url';

import {AcpClient} from '../src/main/acp-client.ts';
import {AgentBridge} from '../src/main/agent-bridge.ts';
import {decorateKeymaps, decorateMenu, onUnload, onWindow} from '../src/main/index.ts';
import {CH_TO_MAIN, COMMANDS, rpcOff} from '../src/shared/protocol.ts';
import {EventEmitter} from 'node:events';
import {findBinary, parseEnvDump} from '../src/main/environment.ts';
import {integrationEnv, planIntegration} from '../src/main/shell-integration.ts';
import {defaultConfig} from '../src/shared/config.ts';
import type {ToRenderer} from '../src/shared/protocol.ts';

const fakeAgent = fileURLToPath(new URL('./fixtures/fake-agent.mjs', import.meta.url));
const spawnFake = () => spawn(process.execPath, [fakeAgent], {stdio: ['pipe', 'pipe', 'pipe']});

test('shell plan: zsh keeps its arguments, bash gets the init file', () => {
  assert.deepEqual(planIntegration('/bin/zsh', ['--login'], 'darwin', '/p/shell'), {kind: 'zsh'});
  assert.deepEqual(planIntegration('/opt/homebrew/bin/zsh', undefined, 'linux', '/p/shell'), {kind: 'zsh'});
  assert.deepEqual(planIntegration('/bin/bash', ['--login'], 'darwin', '/p/shell'), {
    kind: 'bash',
    login: true,
    shellArgs: ['--init-file', '/p/shell/integration.bash', '-i']
  });
  assert.equal(planIntegration('/bin/bash', [], 'linux', '/p/shell')?.login, false);
});

test('shell plan: no integration where it cannot be done safely', () => {
  assert.equal(planIntegration('/bin/zsh', ['-f'], 'darwin', '/p'), null);
  assert.equal(planIntegration('/bin/bash', ['--rcfile', '/x'], 'darwin', '/p'), null);
  assert.equal(planIntegration('/bin/bash', ['-c', 'echo'], 'darwin', '/p'), null);
  assert.equal(planIntegration('/usr/bin/fish', ['--login'], 'darwin', '/p'), null);
  assert.equal(planIntegration('C:\\zsh.exe', [], 'win32', '/p'), null);
  assert.equal(planIntegration('', undefined, 'darwin', '/p'), null);
});

test('shell env: zsh is redirected and remembers the user ZDOTDIR', () => {
  const options = {shellDir: '/p/shell', nonce: 'abc', nlPrefix: '# '};
  assert.deepEqual(integrationEnv({kind: 'zsh'}, {}, options), {
    CHATCLI_HYPER_NONCE: 'abc',
    CHATCLI_HYPER_NL_PREFIX: '# ',
    ZDOTDIR: '/p/shell/zsh'
  });
  const custom = integrationEnv({kind: 'zsh'}, {ZDOTDIR: '/home/u/.config/zsh'}, options);
  assert.equal(custom.CHATCLI_HYPER_USER_ZDOTDIR, '/home/u/.config/zsh');
  assert.equal(custom.CHATCLI_HYPER_ZDOTDIR_WAS_SET, '1');
  // Hyper started from one of its own terminals: never point at ourselves.
  const nested = integrationEnv({kind: 'zsh'}, {ZDOTDIR: '/p/shell/zsh'}, options);
  assert.equal(nested.CHATCLI_HYPER_USER_ZDOTDIR, undefined);
});

test('shell env: bash marks a login session and leaves ZDOTDIR alone', () => {
  const env = integrationEnv({kind: 'bash', login: true}, {}, {shellDir: '/p/shell', nonce: 'n', nlPrefix: ''});
  assert.deepEqual(env, {CHATCLI_HYPER_NONCE: 'n', CHATCLI_HYPER_NL_PREFIX: '', CHATCLI_HYPER_LOGIN: '1'});
});

test('env dump: parses NUL-separated pairs after the marker, multi-line values included', () => {
  const dump = 'motd noise\n__CHATCLI_HYPER_ENV__PATH=/a:/b\0MULTI=line1\nline2\0bad entry\0EMPTY=\0';
  assert.deepEqual(parseEnvDump(dump), {PATH: '/a:/b', MULTI: 'line1\nline2', EMPTY: ''});
  assert.equal(parseEnvDump('no marker here'), null);
  assert.equal(parseEnvDump('__CHATCLI_HYPER_ENV__'), null);
});

test('findBinary: PATH first, then the usual install directories', () => {
  const files = new Set(['/usr/local/bin/chatcli', '/home/u/go/bin/chatcli', '/custom/cc']);
  const exists = (p: string) => files.has(p);
  const base = {home: '/home/u', platform: 'linux' as const, exists};
  assert.equal(findBinary('chatcli', {...base, env: {PATH: '/usr/bin:/home/u/go/bin'}}), '/home/u/go/bin/chatcli');
  assert.equal(findBinary('chatcli', {...base, env: {PATH: '/usr/bin'}}), '/usr/local/bin/chatcli');
  assert.equal(findBinary('chatcli', {...base, env: {}}), '/usr/local/bin/chatcli');
  assert.equal(findBinary('/custom/cc', {...base, env: {}}), '/custom/cc');
  assert.equal(findBinary('/custom/missing', {...base, env: {}}), null);
  assert.equal(findBinary('./relative/cc', {...base, env: {}}), null);
  assert.equal(findBinary('nothere', {...base, env: {PATH: '/usr/bin'}}), null);
  const home = {...base, exists: (p: string) => p === '/home/u/bin/cc'};
  assert.equal(findBinary('~/bin/cc', {...home, env: {}}), '/home/u/bin/cc');
});

test('findBinary on Windows: Path in any case, .exe, and the Go bin directory', () => {
  const files = new Set(['C:\\Tools\\chatcli.exe', 'C:\\Users\\u\\go\\bin\\chatcli.exe']);
  const base = {home: 'C:\\Users\\u', platform: 'win32' as const, exists: (p: string) => files.has(p)};
  assert.equal(findBinary('chatcli', {...base, env: {Path: 'C:\\Windows;C:\\Tools\\'}}), 'C:\\Tools\\chatcli.exe');
  assert.equal(findBinary('chatcli', {...base, env: {PATH: 'C:\\Windows'}}), 'C:\\Users\\u\\go\\bin\\chatcli.exe');
  assert.equal(findBinary('C:\\Tools\\chatcli', {...base, env: {}}), 'C:\\Tools\\chatcli.exe');
  assert.equal(findBinary('C:/Tools/missing.exe', {...base, env: {}}), null);
  assert.equal(findBinary('tools\\chatcli.exe', {...base, env: {}}), null);
});

test('acp client: handshake, notifications, agent requests, stray lines', async () => {
  const client = new AcpClient(spawnFake());
  const updates: unknown[] = [];
  client.on('notification', (_method: string, params: unknown) => updates.push(params));
  client.on('request', (id: unknown, method: string) => {
    assert.equal(method, 'session/request_permission');
    client.respond(id, {outcome: {outcome: 'selected', optionId: 'allow-once'}});
  });
  const init = (await client.request('initialize', {protocolVersion: 1})) as {agentInfo: {name: string}};
  assert.equal(init.agentInfo.name, 'fake-agent');
  const session = (await client.request('session/new', {cwd: '/'})) as {sessionId: string};
  const result = await client.request('session/prompt', {sessionId: session.sessionId, prompt: [{type: 'text', text: 'need permission'}]});
  assert.deepEqual(result, {stopReason: 'end_turn'});
  const texts = (updates as Array<{update: {sessionUpdate: string; content?: {text: string}}}>)
    .filter((u) => u.update.sessionUpdate === 'agent_message_chunk')
    .map((u) => u.update.content?.text);
  assert.deepEqual(texts, ['permission: selected allow-once']);
  await assert.rejects(client.request('nope', {}), {code: -32601});
  client.close();
});

test('acp client: a dying agent rejects what was pending and reports its exit', async () => {
  const client = new AcpClient(spawnFake());
  await client.request('initialize', {});
  const session = (await client.request('session/new', {})) as {sessionId: string};
  const exited = new Promise<number | null>((resolve) => client.once('exit', (code: number | null) => resolve(code)));
  await assert.rejects(client.request('session/prompt', {sessionId: session.sessionId, prompt: [{type: 'text', text: 'crash'}]}), {
    message: 'agent exited'
  });
  assert.equal(await exited, 3);
  assert.ok(client.isClosed);
  await assert.rejects(client.request('initialize', {}), {message: 'agent is not running'});
});

const bridges: AgentBridge[] = [];
afterEach(() => {
  for (const bridge of bridges.splice(0)) {
    bridge.stop(true);
  }
});

function bridgeHarness(options: {binary?: string} = {}) {
  const sent: ToRenderer[] = [];
  const waiters: Array<{match: (m: ToRenderer) => boolean; resolve: (m: ToRenderer) => void}> = [];
  const bridge = new AgentBridge({
    send: (message) => {
      sent.push(message);
      for (const w of waiters.filter((x) => x.match(message))) {
        waiters.splice(waiters.indexOf(w), 1);
        w.resolve(message);
      }
    },
    getConfig: () => ({...defaultConfig, binary: options.binary ?? process.execPath}),
    version: 'test',
    environment: async () => ({PATH: process.env.PATH ?? ''}),
    spawn: (command, _args, spawnOptions) => spawn(command, [fakeAgent], spawnOptions)
  });
  bridges.push(bridge);
  const next = (match: (m: ToRenderer) => boolean) =>
    new Promise<ToRenderer>((resolve) => {
      const already = sent.find(match);
      if (already) {
        resolve(already);
      } else {
        waiters.push({match, resolve});
      }
    });
  return {bridge, sent, next};
}

const isStatus = (state: string) => (m: ToRenderer) => m.t === 'status' && m.status.state === state;

test('bridge: starts the agent, relays requests, updates and permissions', async () => {
  const {bridge, sent, next} = bridgeHarness();
  bridge.handle({t: 'start', cwd: process.cwd()});
  const ready = await next(isStatus('ready'));
  assert.ok(ready.t === 'status' && ready.status.agentName === 'fake-agent' && ready.status.cwd === process.cwd());
  assert.deepEqual(sent.filter((m) => m.t === 'status').map((m) => m.t === 'status' && m.status.state), ['starting', 'ready']);

  bridge.handle({t: 'request', id: 1, method: 'session/new', params: {cwd: '/'}});
  const created = await next((m) => m.t === 'response' && m.id === 1);
  assert.ok(created.t === 'response');
  const sessionId = (created.result as {sessionId: string}).sessionId;

  bridge.handle({t: 'request', id: 2, method: 'session/prompt', params: {sessionId, prompt: [{type: 'text', text: 'permission please'}]}});
  const permission = await next((m) => m.t === 'permission');
  assert.ok(permission.t === 'permission');
  bridge.handle({t: 'permission-reply', key: permission.key, outcome: {outcome: 'selected', optionId: 'reject-once'}});
  const done = await next((m) => m.t === 'response' && m.id === 2);
  assert.ok(done.t === 'response' && (done.result as {stopReason: string}).stopReason === 'end_turn');
  const chunks = sent.filter((m) => m.t === 'update').map((m) => JSON.stringify(m));
  assert.ok(chunks.some((c) => c.includes('permission: selected reject-once')));
  bridge.stop();
  await next(isStatus('stopped'));
});

test('bridge: a missing binary and a crash are reported as errors', async () => {
  const missing = bridgeHarness({binary: '/definitely/not/here/chatcli'});
  missing.bridge.handle({t: 'start'});
  const error = await missing.next(isStatus('error'));
  assert.ok(error.t === 'status' && error.status.code === 'not-found');
  missing.bridge.handle({t: 'request', id: 9, method: 'session/new', params: {}});
  const refused = await missing.next((m) => m.t === 'response' && m.id === 9);
  assert.ok(refused.t === 'response' && refused.error?.message === 'agent is not running');

  const crashing = bridgeHarness();
  crashing.bridge.handle({t: 'start'});
  await crashing.next(isStatus('ready'));
  crashing.bridge.handle({t: 'request', id: 1, method: 'session/new', params: {}});
  const created = await crashing.next((m) => m.t === 'response' && m.id === 1);
  const sessionId = created.t === 'response' ? (created.result as {sessionId: string}).sessionId : '';
  crashing.bridge.handle({t: 'request', id: 2, method: 'session/prompt', params: {sessionId, prompt: [{type: 'text', text: 'crash'}]}});
  const failed = await crashing.next((m) => m.t === 'response' && m.id === 2);
  assert.ok(failed.t === 'response' && failed.error);
  const exited = await crashing.next(isStatus('error'));
  assert.ok(exited.t === 'status' && exited.status.code === 'exited');
});

test('bridge: a restart replaces the process without reporting a stop', async () => {
  const {bridge, sent, next} = bridgeHarness();
  bridge.handle({t: 'start'});
  await next(isStatus('ready'));
  sent.length = 0;
  bridge.handle({t: 'start', restart: true});
  await next(isStatus('ready'));
  assert.deepEqual(sent.filter((m) => m.t === 'status').map((m) => m.t === 'status' && m.status.state), ['starting', 'ready']);
  bridge.stop(true);
});

test('bridge: messages reach the renderer in the order the agent wrote them', async () => {
  // session/new is answered and immediately followed by a notification for
  // the new session; the renderer only knows the session id from the answer.
  for (let round = 0; round < 5; round++) {
    const {bridge, sent, next} = bridgeHarness();
    bridge.handle({t: 'start'});
    await next(isStatus('ready'));
    bridge.handle({t: 'request', id: 1, method: 'session/new', params: {}});
    await next((m) => m.t === 'update');
    const response = sent.findIndex((m) => m.t === 'response' && m.id === 1);
    const update = sent.findIndex((m) => m.t === 'update');
    assert.ok(response >= 0 && response < update, `response at ${response}, update at ${update}`);
    bridge.stop(true);
  }
});

test('unload detaches from a window whose rpc has no removeListener (Hyper main process)', () => {
  // The shape of Hyper's main-process rpc: on/once/emit over an inner emitter.
  const emitter = new EventEmitter();
  const sent: unknown[] = [];
  const win = {
    rpc: {
      emitter,
      on: (channel: string, listener: (...args: unknown[]) => void) => void emitter.on(channel, listener),
      emit: (_channel: string, data: unknown) => void sent.push(data)
    },
    isDestroyed: () => false,
    on: () => {},
    webContents: {id: 1}
  };
  onWindow(win);
  onWindow(win); // a plugin reload calls it again for the same window
  assert.equal(emitter.listenerCount(CH_TO_MAIN), 1);
  // The renderer is told once that a bridge took over.
  assert.deepEqual(sent, [{t: 'attached'}]);
  assert.doesNotThrow(() => onUnload());
  assert.equal(emitter.listenerCount(CH_TO_MAIN), 0);
  onWindow(win);
  assert.equal(emitter.listenerCount(CH_TO_MAIN), 1);
  onUnload();
});

test('rpcOff uses whichever removal the rpc object offers', () => {
  const calls: string[] = [];
  const listener = () => {};
  rpcOff({on: () => {}, removeListener: () => void calls.push('direct')}, 'c', listener);
  rpcOff({on: () => {}, emitter: {removeListener: () => void calls.push('emitter')}}, 'c', listener);
  assert.doesNotThrow(() => rpcOff({on: () => {}}, 'c', listener));
  assert.deepEqual(calls, ['direct', 'emitter']);
});

test('every block action has a command: a default key or a menu entry', () => {
  const keymaps = decorateKeymaps({[COMMANDS.attachLast]: 'ctrl+alt+a', 'pane:splitDown': 'command+shift+d'});
  // A key the user chose is kept.
  assert.equal(keymaps[COMMANDS.attachLast], 'ctrl+alt+a');
  assert.ok(keymaps[COMMANDS.explainLast]);
  assert.ok(keymaps[COMMANDS.fixLast]);
  // No two plugin commands share a default key, and none takes a key given to something else.
  const defaults = decorateKeymaps({});
  const keys = Object.values(defaults);
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(defaults[COMMANDS.attachLast]);
  assert.ok(!Object.values(defaults).includes('command+shift+d'));

  const menu = decorateMenu([{label: 'Shell'}, {label: 'Window'}, {label: 'Help'}]);
  const chatcli = menu.find((m) => m.label === 'ChatCLI');
  assert.equal(menu.indexOf(chatcli!), 1);
  assert.equal(chatcli!.submenu!.length, Object.keys(COMMANDS).length);
});
