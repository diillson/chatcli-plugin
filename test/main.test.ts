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
import {terminalCommand} from '../src/main/agent-bridge.ts';
import {SetupError, SetupService} from '../src/main/setup.ts';
import type {HttpResponse} from '../src/main/setup.ts';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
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

test('findBinary: the copy the panel installs is found last, and never by the PATH-only search', () => {
  const files = new Set(['/home/u/.chatcli/bin/chatcli', '/usr/local/bin/chatcli']);
  const base = {home: '/home/u', platform: 'linux' as const, env: {PATH: '/usr/bin'}};
  assert.equal(findBinary('chatcli', {...base, exists: (p) => files.has(p)}), '/usr/local/bin/chatcli');
  const only = (p: string) => p === '/home/u/.chatcli/bin/chatcli';
  assert.equal(findBinary('chatcli', {...base, exists: only}), '/home/u/.chatcli/bin/chatcli');
  assert.equal(findBinary('chatcli', {...base, exists: only, pathOnly: true}), null);
  const win = {home: 'C:\\Users\\u', platform: 'win32' as const, env: {}};
  assert.equal(
    findBinary('chatcli', {...win, exists: (p) => p === 'C:\\Users\\u\\.chatcli\\bin\\chatcli.exe'}),
    'C:\\Users\\u\\.chatcli\\bin\\chatcli.exe'
  );
});

test('terminalCommand: the name when the shell finds it, otherwise where it is', () => {
  // process.execPath exists; a name that is nowhere stays as typed.
  assert.equal(terminalCommand('definitely-not-installed-xyz', {PATH: '/nonexistent'}), 'definitely-not-installed-xyz');
  const dir = mkdtempSync(join(tmpdir(), 'cc cmd-'));
  try {
    const bin = join(dir, 'chatcli');
    writeFileSync(bin, '');
    assert.equal(terminalCommand('chatcli', {PATH: dir}, 'linux'), 'chatcli');
    assert.equal(terminalCommand(bin, {PATH: '/nonexistent'}, 'linux'), `'${bin}'`);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});

function setupFixture(overrides: {platform?: string; arch?: string; binary?: Buffer; listed?: string} = {}) {
  const home = mkdtempSync(join(tmpdir(), 'cc-setup-'));
  const binary = overrides.binary ?? Buffer.from('#!/bin/sh\necho chatcli\n');
  const sha = createHash('sha256').update(binary).digest('hex');
  const asset = 'chatcli-linux-amd64';
  const requests: string[] = [];
  const execs: Array<{file: string; args: string[]; env: Record<string, string>}> = [];
  let clock = 1_000_000;
  let latest = 'v1.248.0';
  let version = '1.247.0';
  const http = async (url: string, options: {method?: string; onProgress?: (r: number, t: number) => void}): Promise<HttpResponse> => {
    requests.push(`${options.method ?? 'GET'} ${url}`);
    if (options.method === 'HEAD') {
      return {status: 302, location: `https://github.com/diillson/chatcli/releases/tag/${latest}`, body: Buffer.alloc(0)};
    }
    if (url === 'https://github.com/diillson/chatcli/releases/latest/download/checksums.txt') {
      return {status: 302, location: 'https://objects.githubusercontent.com/sums', body: Buffer.alloc(0)};
    }
    if (url === 'https://objects.githubusercontent.com/sums') {
      return {status: 200, body: Buffer.from(`${overrides.listed ?? sha}  ${asset}\n`)};
    }
    if (url === `https://github.com/diillson/chatcli/releases/latest/download/${asset}`) {
      return {status: 302, location: '/diillson/chatcli/releases/download/v1.248.0/file', body: Buffer.alloc(0)};
    }
    if (url === 'https://github.com/diillson/chatcli/releases/download/v1.248.0/file') {
      options.onProgress?.(binary.length / 2, binary.length);
      options.onProgress?.(binary.length, binary.length);
      return {status: 200, body: binary};
    }
    return {status: 404, body: Buffer.alloc(0)};
  };
  const exec = async (file: string, args: string[], options: {env: Record<string, string>}) => {
    execs.push({file, args, env: options.env});
    if (args[0] === '-p') {
      return {code: 0, stdout: 'Active provider: OPENAI. Available:\n→ OPENAI\n  XAI\n', stderr: ''};
    }
    if (args[0] === 'update') {
      version = latest.replace(/^v/, '');
      return {code: 0, stdout: '\x1b[32mUpdated\x1b[0m\n\n  done  \n', stderr: ''};
    }
    return {code: 0, stdout: `Installed        v${version}\n`, stderr: ''};
  };
  const service = new SetupService({
    home,
    platform: overrides.platform ?? 'linux',
    arch: overrides.arch ?? 'x64',
    http: http as never,
    exec: exec as never,
    now: () => clock
  });
  return {
    home,
    service,
    requests,
    execs,
    binary,
    advance: (ms: number) => void (clock += ms),
    release: (tag: string) => void (latest = tag),
    done: () => rmSync(home, {recursive: true, force: true})
  };
}

test('setup: installs the release binary only when it matches the published checksum', async () => {
  const fx = setupFixture();
  try {
    assert.equal(fx.service.canInstall(), true);
    const progress: number[] = [];
    const path = await fx.service.install((p) => progress.push(p));
    assert.equal(path, join(fx.home, '.chatcli', 'bin', 'chatcli'));
    assert.deepEqual(readFileSync(path), fx.binary);
    // Windows has no executable bit.
    if (process.platform !== 'win32') {
      assert.equal(statSync(path).mode & 0o777, 0o755);
    }
    assert.deepEqual(progress, [50, 99, 100]);
    assert.deepEqual(readdirSync(join(fx.home, '.chatcli', 'bin')), ['chatcli']);
    // Redirects were followed, relative ones included.
    assert.ok(fx.requests.includes('GET https://github.com/diillson/chatcli/releases/download/v1.248.0/file'));
  } finally {
    fx.done();
  }

  const tampered = setupFixture({listed: 'f'.repeat(64)});
  try {
    await assert.rejects(tampered.service.install(() => {}), (err: SetupError) => err.code === 'checksum');
    assert.equal(existsSync(join(tampered.home, '.chatcli', 'bin')), false);
  } finally {
    tampered.done();
  }

  const none = setupFixture({platform: 'linux', arch: 'arm64'});
  try {
    assert.equal(none.service.canInstall(), false);
    await assert.rejects(none.service.install(() => {}), (err: SetupError) => err.code === 'unsupported');
    assert.deepEqual(none.requests, []);
  } finally {
    none.done();
  }
});

test('setup: a download that leaves GitHub is refused', async () => {
  const home = mkdtempSync(join(tmpdir(), 'cc-setup-'));
  try {
    const service = new SetupService({
      home,
      platform: 'linux',
      arch: 'x64',
      http: (async () => ({status: 302, location: 'https://example.com/chatcli', body: Buffer.alloc(0)})) as never
    });
    await assert.rejects(service.install(() => {}), (err: SetupError) => err.code === 'download' && /example\.com/.test(err.message));
  } finally {
    rmSync(home, {recursive: true, force: true});
  }
});

test('setup: the provider is stored where ChatCLI reads it, private to the user', async () => {
  const fx = setupFixture();
  try {
    const file = fx.service.saveProvider('CLAUDEAI', {ANTHROPIC_API_KEY: 'sk-ant-1'}, false, {});
    assert.equal(file, join(fx.home, '.chatcli', '.env'));
    assert.equal(readFileSync(file, 'utf8'), 'LLM_PROVIDER=CLAUDEAI\nANTHROPIC_API_KEY=sk-ant-1\n');
    if (process.platform !== 'win32') {
      assert.equal(statSync(file).mode & 0o777, 0o600);
    }
    // Changing provider keeps what was there and leaves no temporary file.
    fx.service.saveProvider('OPENAI', {}, true, {});
    assert.equal(readFileSync(file, 'utf8'), 'LLM_PROVIDER=OPENAI\nANTHROPIC_API_KEY=sk-ant-1\n');
    assert.deepEqual(readdirSync(join(fx.home, '.chatcli')), ['.env']);

    const custom = join(fx.home, 'elsewhere', 'my.env');
    assert.equal(fx.service.saveProvider('XAI', {XAI_API_KEY: 'k'}, false, {CHATCLI_DOTENV: custom}), custom);
    assert.equal(readFileSync(custom, 'utf8'), 'LLM_PROVIDER=XAI\nXAI_API_KEY=k\n');
    assert.equal(fx.service.dotenvPath({CHATCLI_DOTENV: '~/x.env'}), join(fx.home, 'x.env'));

    assert.throws(() => fx.service.saveProvider('XAI', {}, false, {}), (err: SetupError) => err.code === 'fields' && err.message === 'XAI_API_KEY');
    assert.throws(() => fx.service.saveProvider('NOPE', {}, false, {}), (err: SetupError) => err.code === 'provider');
  } finally {
    fx.done();
  }
});

test('setup: providers, the latest version and the update are asked of ChatCLI and GitHub', async () => {
  const fx = setupFixture();
  try {
    assert.deepEqual(await fx.service.providers('/bin/chatcli', {PATH: '/bin'}), {active: 'OPENAI', available: ['OPENAI', 'XAI']});
    assert.deepEqual(fx.execs[0].args, ['-p', '/provider']);
    assert.equal(fx.execs[0].env.CHATCLI_LANG, 'en');

    assert.deepEqual(await fx.service.checkUpdate('1.247.0'), {current: '1.247.0', latest: 'v1.248.0', newer: true});
    assert.deepEqual(await fx.service.checkUpdate('1.248.0'), {current: '1.248.0', latest: 'v1.248.0', newer: false});
    // Asked once: the answer is kept for six hours, unless forced.
    assert.equal(fx.requests.filter((r) => r.startsWith('HEAD')).length, 1);
    fx.release('v1.249.0');
    fx.advance(5 * 60 * 60 * 1000);
    assert.equal((await fx.service.checkUpdate('1.248.0')).newer, false);
    fx.advance(2 * 60 * 60 * 1000);
    assert.equal((await fx.service.checkUpdate('1.248.0')).latest, 'v1.249.0');
    fx.release('v1.250.0');
    assert.equal((await fx.service.checkUpdate('1.248.0', true)).latest, 'v1.250.0');

    assert.deepEqual(await fx.service.update('/bin/chatcli', {}), {ok: true, version: '1.250.0', output: 'Updated\n  done'});
  } finally {
    fx.done();
  }
});

test('setup: the variables file is found the way ChatCLI finds it', () => {
  const fx = setupFixture();
  try {
    const own = join(fx.home, '.chatcli', '.env');
    // Nothing exists yet: a new file goes to ChatCLI's own directory.
    assert.equal(fx.service.dotenvPath({}), own);
    // Only the one in the home exists: that is the one ChatCLI loads.
    writeFileSync(join(fx.home, '.env'), 'A=1\n');
    assert.equal(fx.service.dotenvPath({}), join(fx.home, '.env'));
    // ChatCLI's own directory comes first once it has one.
    fx.service.saveProvider('XAI', {XAI_API_KEY: 'k'}, false, {CHATCLI_DOTENV: own});
    assert.equal(fx.service.dotenvPath({}), own);
    // A moved state directory moves its .env with it.
    assert.equal(fx.service.dotenvPath({CHATCLI_STATE_DIR: '~/state'}), join(fx.home, '.env'));
    mkdirSync(join(fx.home, 'state'));
    writeFileSync(join(fx.home, 'state', '.env'), 'A=1\n');
    assert.equal(fx.service.dotenvPath({CHATCLI_STATE_DIR: '~/state'}), join(fx.home, 'state', '.env'));
    assert.equal(fx.service.dotenvPath({CHATCLI_STATE_DIR: join(fx.home, 'state')}), join(fx.home, 'state', '.env'));
    // The file named outright wins over all of them, even before it exists.
    assert.equal(fx.service.dotenvPath({CHATCLI_DOTENV: join(fx.home, 'not-yet.env'), CHATCLI_STATE_DIR: '~/state'}), join(fx.home, 'not-yet.env'));
    assert.equal(fx.service.dotenvPath({CHATCLI_DOTENV: '  ~/x.env  '}), join(fx.home, 'x.env'));
    // The home is the one ChatCLI is started with, when the environment names one.
    const other = join(fx.home, 'other-home');
    assert.equal(fx.service.dotenvPath({HOME: other}), join(other, '.chatcli', '.env'));
    assert.equal(fx.service.dotenvPath({HOME: other, CHATCLI_DOTENV: '~/x.env'}), join(other, 'x.env'));
  } finally {
    fx.done();
  }
});

test('setup: what is stored is read back without its secrets, and a save keeps what it does not name', () => {
  const fx = setupFixture();
  try {
    const file = join(fx.home, '.chatcli', '.env');
    mkdirSync(join(fx.home, '.chatcli'));
    const before = '# mine\nLLM_PROVIDER=openai\nexport OPENAI_API_KEY="sk-old"\nOPENAI_MODEL=gpt-a\nOTHER=keep me\n\nXAI_API_KEY=\n';
    writeFileSync(file, before);

    const stored = fx.service.stored({OPENAI_MODEL: 'gpt-shell', OPENAI_API_KEY: 'sk-old'});
    assert.equal(stored.file, file);
    assert.equal(stored.provider, 'OPENAI');
    assert.deepEqual(stored.set.sort(), ['LLM_PROVIDER', 'OPENAI_API_KEY', 'OPENAI_MODEL']);
    // The key is reported as present; its value stays in the file.
    assert.deepEqual(stored.values, {LLM_PROVIDER: 'openai', OPENAI_MODEL: 'gpt-a'});
    assert.ok(!JSON.stringify(stored).includes('sk-old'));
    // The shell says another model: it wins over the file, and the card says so.
    assert.deepEqual(stored.shadowed, ['OPENAI_MODEL']);
    assert.deepEqual(stored.exported.sort(), ['OPENAI_API_KEY', 'OPENAI_MODEL']);
    assert.deepEqual(stored.exportedValues, {OPENAI_MODEL: 'gpt-shell'});
    // A key that only the shell exports is a key all the same: nothing asks for it again.
    assert.deepEqual(fx.service.stored({XAI_API_KEY: 'xai-shell'}).exported, ['XAI_API_KEY']);
    assert.ok(!JSON.stringify(fx.service.stored({XAI_API_KEY: 'xai-shell'})).includes('xai-shell'));
    fx.service.saveProvider('XAI', {}, false, {XAI_API_KEY: 'xai-shell'});
    assert.ok(!readFileSync(file, 'utf8').includes('xai-shell'));
    fx.service.saveProvider('OPENAI', {}, false, {});
    assert.equal(fx.service.fileSets({}, 'OPENAI_MODEL'), true);
    assert.equal(fx.service.fileSets({}, 'XAI_API_KEY'), false);

    // The key was left empty: the stored one stays. The model changes, the limit is new.
    fx.service.saveProvider('OPENAI', {OPENAI_API_KEY: ''}, false, {}, {model: 'gpt-b', maxTokens: 4096});
    assert.equal(
      readFileSync(file, 'utf8'),
      '# mine\nLLM_PROVIDER=OPENAI\nexport OPENAI_API_KEY="sk-old"\nOPENAI_MODEL=gpt-b\nOTHER=keep me\n\nXAI_API_KEY=\nOPENAI_MAX_TOKENS=4096\n'
    );
    // Emptied, the model and the limit go back to ChatCLI's defaults; absent, they stay.
    fx.service.saveProvider('OPENAI', {}, false, {}, {model: '', maxTokens: 0});
    assert.equal(readFileSync(file, 'utf8'), '# mine\nLLM_PROVIDER=OPENAI\nexport OPENAI_API_KEY="sk-old"\nOTHER=keep me\n\nXAI_API_KEY=\n');
    fx.service.saveProvider('OPENAI', {}, false, {}, {model: 'gpt-c'});
    fx.service.saveProvider('OPENAI', {}, false, {}, {});
    assert.match(readFileSync(file, 'utf8'), /OPENAI_MODEL=gpt-c\n$/);
    // A provider with no key stored still needs one.
    assert.throws(() => fx.service.saveProvider('XAI', {}, false, {}), (err: SetupError) => err.code === 'fields' && err.message === 'XAI_API_KEY');
    assert.throws(() => fx.service.saveProvider('OPENAI', {}, false, {}, {model: 'two words'}), (err: SetupError) => err.code === 'fields' && err.message === 'OPENAI_MODEL');
    assert.throws(() => fx.service.saveProvider('OPENAI', {}, false, {}, {maxTokens: -1}), (err: SetupError) => err.code === 'fields' && err.message === 'OPENAI_MAX_TOKENS');
  } finally {
    fx.done();
  }
});

test('setup: the provider settings of the terminal are written only where the file says otherwise', () => {
  const fx = setupFixture();
  try {
    const file = join(fx.home, '.chatcli', '.env');
    // Nothing asked: nothing written, not even the file.
    assert.deepEqual(fx.service.applyTuning({provider: '', model: '', maxTokens: 0}, {}), {values: {}, skipped: []});
    assert.equal(existsSync(file), false);

    assert.deepEqual(fx.service.applyTuning({provider: 'CLAUDEAI', model: 'claude-test', maxTokens: 8192}, {}), {
      values: {LLM_PROVIDER: 'CLAUDEAI', ANTHROPIC_MODEL: 'claude-test', ANTHROPIC_MAX_TOKENS: '8192'},
      skipped: []
    });
    assert.equal(readFileSync(file, 'utf8'), 'LLM_PROVIDER=CLAUDEAI\nANTHROPIC_MODEL=claude-test\nANTHROPIC_MAX_TOKENS=8192\n');
    // The same again leaves the file untouched.
    const written = statSync(file).mtimeMs;
    fx.service.applyTuning({provider: 'CLAUDEAI', model: 'claude-test', maxTokens: 8192}, {});
    assert.equal(statSync(file).mtimeMs, written);
    // Only a model: it belongs to the provider the file already names.
    fx.service.applyTuning({provider: '', model: 'claude-other', maxTokens: 0}, {});
    assert.equal(readFileSync(file, 'utf8'), 'LLM_PROVIDER=CLAUDEAI\nANTHROPIC_MODEL=claude-other\nANTHROPIC_MAX_TOKENS=8192\n');
    // A provider with no token limit of its own: that part is reported, the rest applied.
    assert.deepEqual(fx.service.applyTuning({provider: 'DEVIN', model: 'devin-test', maxTokens: 100}, {}).skipped, ['maxTokens']);
    assert.match(readFileSync(file, 'utf8'), /^LLM_PROVIDER=DEVIN\n/);
    assert.match(readFileSync(file, 'utf8'), /DEVIN_MODEL=devin-test\n$/);
    // The shell exports another provider: a model alone belongs to that one, the one ChatCLI boots on.
    assert.deepEqual(fx.service.applyTuning({provider: '', model: 'gpt-x', maxTokens: 0}, {LLM_PROVIDER: 'openai'}).values, {OPENAI_MODEL: 'gpt-x'});
  } finally {
    fx.done();
  }
});

test('bridge: the settings reach the variables file before the agent starts, and the agent says what it supports', async () => {
  const home = mkdtempSync(join(tmpdir(), 'cc-bridge-'));
  try {
    const sent: ToRenderer[] = [];
    let seen: Record<string, string | undefined> = {};
    const file = join(home, 'custom.env');
    const bridge = new AgentBridge({
      send: (message) => void sent.push(message),
      getConfig: () => ({...defaultConfig, binary: process.execPath, provider: 'XAI', model: 'grok-test'}),
      version: 'test',
      // The shell exports another provider and model: the settings still hold for this agent.
      environment: async () => ({PATH: process.env.PATH ?? '', LLM_PROVIDER: 'OPENAI', XAI_MODEL: 'grok-shell', CHATCLI_DOTENV: file, FAKE_AGENT_EXTENSIONS: '1', FAKE_AGENT_DOTENV: file, FAKE_AGENT_DOTENV_ORIGIN: 'CHATCLI_DOTENV'}),
      setup: new SetupService({home, platform: 'linux', arch: 'x64'}),
      language: () => 'pt',
      spawn: (command, _args, spawnOptions) => {
        // Written before the agent exists: it boots on these values.
        assert.equal(readFileSync(file, 'utf8'), 'LLM_PROVIDER=XAI\nXAI_MODEL=grok-test\n');
        seen = spawnOptions.env as Record<string, string | undefined>;
        return spawn(command, [fakeAgent], spawnOptions);
      }
    });
    bridges.push(bridge);
    // Not in the directory that is removed at the end: on Windows a process holds its own.
    bridge.handle({t: 'start', cwd: process.cwd()});
    const deadline = Date.now() + 10000;
    while (!sent.some(isStatus('ready')) && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 10));
    }
    const ready = sent.find(isStatus('ready'));
    assert.ok(ready && ready.t === 'status');
    assert.deepEqual(ready.status.extensions, {complete: true, models: true});
    assert.deepEqual(ready.status.dotenv, {path: file, origin: 'CHATCLI_DOTENV', exists: true});
    // The language chosen for the panel is the agent's, as nothing else chose one.
    assert.equal(seen.CHATCLI_LANG, 'pt-BR');
    assert.deepEqual([seen.LLM_PROVIDER, seen.XAI_MODEL], ['XAI', 'grok-test']);

    bridge.handle({t: 'setup', id: 7, request: {op: 'stored'}});
    while (!sent.some((m) => m.t === 'response' && m.id === 7) && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 10));
    }
    const stored = sent.find((m) => m.t === 'response' && m.id === 7);
    assert.ok(stored && stored.t === 'response');
    assert.deepEqual(stored.result, {
      file,
      provider: 'XAI',
      set: ['LLM_PROVIDER', 'XAI_MODEL'],
      values: {LLM_PROVIDER: 'XAI', XAI_MODEL: 'grok-test'},
      exported: ['LLM_PROVIDER', 'XAI_MODEL'],
      exportedValues: {LLM_PROVIDER: 'OPENAI', XAI_MODEL: 'grok-shell'},
      shadowed: ['LLM_PROVIDER', 'XAI_MODEL']
    });
  } finally {
    for (const bridge of bridges.splice(0)) {
      bridge.stop(true);
    }
    rmSync(home, {recursive: true, force: true, maxRetries: 5, retryDelay: 100});
  }
});

test('bridge: with no language chosen the agent follows the system, unless the shell or ChatCLI names one', async () => {
  const home = mkdtempSync(join(tmpdir(), 'cc-lang-'));
  try {
    const startedWith = async (shell: Record<string, string>, options: {chosen?: 'en' | 'pt'; system?: string; dotenv?: string} = {}) => {
      const file = join(home, 'lang.env');
      writeFileSync(file, options.dotenv ?? '');
      let seen: Record<string, string | undefined> | undefined;
      const bridge = new AgentBridge({
        send: () => {},
        getConfig: () => ({...defaultConfig, binary: process.execPath}),
        version: 'test',
        environment: async () => ({PATH: process.env.PATH ?? '', CHATCLI_DOTENV: file, ...shell}),
        setup: new SetupService({home, platform: 'linux', arch: 'x64'}),
        language: () => options.chosen ?? null,
        systemLanguage: () => ('system' in options ? options.system : 'pt-BR'),
        spawn: (command, _args, spawnOptions) => {
          seen = spawnOptions.env as Record<string, string | undefined>;
          return spawn(command, [fakeAgent], spawnOptions);
        }
      });
      bridges.push(bridge);
      bridge.handle({t: 'start', cwd: process.cwd()});
      const deadline = Date.now() + 10000;
      while (!seen && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 10));
      }
      assert.ok(seen, 'the agent was started');
      return seen.CHATCLI_LANG;
    };
    // A terminal opened from the desktop: the shell's startup files name no language.
    assert.equal(await startedWith({}), 'pt-BR');
    assert.equal(await startedWith({LANG: 'C.UTF-8'}), 'pt-BR');
    assert.equal(await startedWith({LANG: 'pt_BR.UTF-8', LC_ALL: 'POSIX'}), 'pt-BR');
    // The shell names one: ChatCLI reads it there, as it does when typed in the terminal.
    assert.equal(await startedWith({LANG: 'en_US.UTF-8'}), undefined);
    assert.equal(await startedWith({LANG: 'C', LC_ALL: 'de_DE.UTF-8'}), undefined);
    // ChatCLI was given its own, exported or in its variables file.
    assert.equal(await startedWith({CHATCLI_LANG: 'en'}), 'en');
    assert.equal(await startedWith({}, {dotenv: 'CHATCLI_LANG=en\n'}), undefined);
    // A language chosen for the panel comes before the system's.
    assert.equal(await startedWith({LANG: 'en_US.UTF-8'}, {chosen: 'pt', system: 'en-US'}), 'pt-BR');
    // Nothing usable from the system: ChatCLI decides alone.
    assert.equal(await startedWith({}, {system: undefined}), undefined);
    assert.equal(await startedWith({}, {system: 'pt-BR; rm'}), undefined);
  } finally {
    rmSync(home, {recursive: true, force: true});
  }
});
