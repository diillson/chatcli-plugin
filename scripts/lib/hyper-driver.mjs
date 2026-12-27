// Starts a real Hyper with a throwaway config that loads this checkout as a
// local plugin, and drives its window through the Chrome DevTools Protocol.
// Shared by the end-to-end check and by the tutorial screenshots.

import {spawn} from 'node:child_process';
import {chmodSync, existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {basename, dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const pluginName = 'chatcli-plugin';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The terminal's executable: TERMINAL_APP (or HYPER_APP), or the usual install locations. */
export function findHyper() {
  const candidates = [
    process.env.TERMINAL_APP,
    process.env.HYPER_APP,
    '/Applications/Chatty.app/Contents/MacOS/Chatty',
    '/Applications/Hyper Quine.app/Contents/MacOS/Hyper',
    '/Applications/Hyper.app/Contents/MacOS/Hyper',
    '/opt/Hyper/hyper',
    '/usr/bin/hyper'
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p));
}

/** A `chatcli` executable that runs the given scripted agent. */
export function agentWrapper(dir, script, extraEnv = {}) {
  mkdirSync(dir, {recursive: true});
  const file = join(dir, 'chatcli');
  const exports = Object.entries(extraEnv)
    .map(([k, v]) => `export ${k}=${JSON.stringify(v)}\n`)
    .join('');
  // Asked which providers it has (`-p /provider`), it answers like ChatCLI.
  const providers = `if [ "$1" = "-p" ]; then printf 'Active provider: CLAUDEAI. Available:\\n-> CLAUDEAI\\n   OPENAI\\n'; exit 0; fi\n`;
  writeFileSync(file, `#!/bin/sh\n${exports}${providers}exec "${process.execPath}" "${script}"\n`);
  chmodSync(file, 0o755);
  return file;
}

/**
 * Launches Hyper and connects to its window.
 *
 *   work    directory for the throwaway config and user data (wiped first)
 *   config  Hyper's `config` object, merged over a plain default
 *   home    HOME for the app and its shells; omit to keep the real one
 *   port    DevTools port; a random one by default
 *   plugins names for Hyper to install itself, instead of linking this checkout
 *   keep    reuse what a previous launch left in `work` (an installed plugin)
 *   builtin use the plugin the terminal ships with (Chatty), not this checkout
 */
export async function launchHyper({work, config = {}, home, port, plugins, keep = false, builtin = false}) {
  const app = findHyper();
  if (!app) {
    throw new Error('No terminal was found; set TERMINAL_APP to its executable.');
  }
  // Chatty keeps its config under its own name.
  const chatty = /chatty/i.test(basename(app));
  const linked = !plugins && !builtin;
  if (linked && !existsSync(join(root, 'dist', 'index.cjs'))) {
    throw new Error('dist/index.cjs is missing: run "npm run build" first.');
  }
  const debugPort = port || 9300 + Math.floor(Math.random() * 500);

  if (!keep) {
    rmSync(work, {recursive: true, force: true});
  }
  const configDir = join(work, 'xdg', chatty ? 'Chatty' : 'Hyper');
  mkdirSync(join(configDir, 'plugins', 'local'), {recursive: true});
  if (linked && !existsSync(join(configDir, 'plugins', 'local', pluginName))) {
    symlinkSync(root, join(configDir, 'plugins', 'local', pluginName), 'dir');
  }
  writeFileSync(
    join(configDir, chatty ? 'chatty.json' : 'hyper.json'),
    JSON.stringify(
      {
        config: {updateChannel: 'stable', fontSize: 12, shellArgs: ['--login'], env: {}, defaultSSHApp: false, ...config},
        plugins: plugins ?? [],
        localPlugins: linked ? [pluginName] : [],
        keymaps: {}
      },
      null,
      2
    )
  );

  const env = {...process.env, XDG_CONFIG_HOME: join(work, 'xdg')};
  delete env.ZDOTDIR;
  if (home) {
    env.HOME = home;
  }
  const child = spawn(app, [`--user-data-dir=${join(work, 'user-data')}`, `--remote-debugging-port=${debugPort}`], {
    env,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  let appLog = '';
  child.stdout.on('data', (d) => (appLog += d));
  child.stderr.on('data', (d) => (appLog += d));

  const close = async () => {
    try {
      ws?.close();
    } catch {
      // already closed
    }
    child.kill('SIGTERM');
    await sleep(500);
    if (child.exitCode === null) {
      child.kill('SIGKILL');
    }
  };

  let ws;
  try {
    ws = await connect(debugPort);
  } catch (err) {
    await close();
    throw err;
  }

  let nextId = 1;
  const waiting = new Map();
  const consoleErrors = [];
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && waiting.has(message.id)) {
      const {ok, fail} = waiting.get(message.id);
      waiting.delete(message.id);
      message.error ? fail(new Error(message.error.message)) : ok(message.result);
    } else if (message.method === 'Runtime.exceptionThrown') {
      consoleErrors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
    } else if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
      consoleErrors.push(message.params.args.map((a) => a.value ?? a.description).join(' '));
    }
  };

  const send = (method, params = {}) => {
    const id = nextId++;
    return new Promise((ok, fail) => {
      waiting.set(id, {ok, fail});
      ws.send(JSON.stringify({id, method, params}));
    });
  };

  const evaluate = async (expression) => {
    const {result, exceptionDetails} = await send('Runtime.evaluate', {expression, awaitPromise: true, returnByValue: true});
    if (exceptionDetails) {
      throw new Error(`page error: ${exceptionDetails.exception?.description ?? exceptionDetails.text}\n  in: ${expression}`);
    }
    return result.value;
  };

  const until = async (expression, what, timeout = 15000) => {
    const deadline = Date.now() + timeout;
    for (;;) {
      const value = await evaluate(expression);
      if (value) {
        return value;
      }
      if (Date.now() > deadline) {
        throw new Error(`timed out waiting for ${what}`);
      }
      await sleep(100);
    }
  };

  await send('Runtime.enable');
  await send('Page.enable');

  /**
   * Runs a function in the page with the given values as its arguments. The
   * values travel as data, so no text from the caller is ever read as code.
   */
  const call = async (fn, ...args) => {
    const {result: page} = await send('Runtime.evaluate', {expression: 'globalThis'});
    try {
      const {result, exceptionDetails} = await send('Runtime.callFunctionOn', {
        objectId: page.objectId,
        functionDeclaration: fn.toString(),
        arguments: args.map((value) => ({value})),
        awaitPromise: true,
        returnByValue: true
      });
      if (exceptionDetails) {
        throw new Error(`page error: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`);
      }
      return result.value;
    } finally {
      await send('Runtime.releaseObject', {objectId: page.objectId}).catch(() => {});
    }
  };
  const key = async (name, code, keyCode, modifiers = 0) => {
    const event = {key: name, code, windowsVirtualKeyCode: keyCode, modifiers};
    await send('Input.dispatchKeyEvent', {type: modifiers ? 'rawKeyDown' : 'keyDown', ...event});
    await send('Input.dispatchKeyEvent', {type: 'keyUp', ...event});
  };

  return {
    send,
    evaluate,
    until,
    close,
    consoleErrors,
    appLog: () => appLog,
    /** Writes a screenshot of the window to the given file. */
    screenshot: async (file) => {
      mkdirSync(dirname(file), {recursive: true});
      const {data} = await send('Page.captureScreenshot', {format: 'png'});
      writeFileSync(file, Buffer.from(data, 'base64'));
      return file;
    },
    /** Waits for the plugin to be on screen with a live session. */
    ready: async () => {
      await until(`!!document.querySelector('.xterm')`, 'a terminal');
      await until(`!!document.getElementById('chatcli-style')`, 'the stylesheet');
      await until(`!!document.querySelector('.chatcli-fab') || !!document.querySelector('.chatcli-panel')`, 'the floating button');
      await until(`!!window.store.getState().sessions.activeUid`, 'an active session');
    },
    // ---- acting like the user ----
    typeInTerminal: (text) =>
      call((data) => window.rpc.emit('data', {uid: window.store.getState().sessions.activeUid, data}), text),
    focusTerminal: () => evaluate(`window.focusActiveTerm && window.focusActiveTerm()`),
    count: (selector) => call((sel) => document.querySelectorAll(sel).length, selector),
    text: (selector) => call((sel) => [...document.querySelectorAll(sel)].map((e) => e.textContent).join('\n'), selector),
    click: (selector, index = -1) =>
      call(
        (sel, at) => {
          const el = [...document.querySelectorAll(sel)].at(at);
          if (!el) throw new Error('nothing matches ' + sel);
          el.click();
        },
        selector,
        index
      ),
    chipButton: (label, index = -1) =>
      call(
        (text, at) => {
          const chip = [...document.querySelectorAll('.chatcli-chip')].at(at);
          const button = chip && [...chip.querySelectorAll('button')].find((x) => x.textContent === text);
          if (!button) throw new Error('no chip button ' + text);
          button.click();
        },
        label,
        index
      ),
    /** Types into the panel's composer without sending. */
    compose: async (prompt) => {
      await evaluate(`document.querySelector('.chatcli-input textarea').focus()`);
      await send('Input.insertText', {text: prompt});
    },
    key,
    enter: () => key('Enter', 'Enter', 13),
    mouse: (type, x, y, buttons = 0) =>
      send('Input.dispatchMouseEvent', {
        type,
        x,
        y,
        button: buttons || type !== 'mouseMoved' ? 'left' : 'none',
        buttons,
        clickCount: 1
      }),
    idle: () =>
      until(`!document.querySelector('.chatcli-working') && !document.querySelector('.chatcli-stop')`, 'the agent to finish', 60000)
  };
}

async function connect(port) {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    try {
      const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = pages.find((p) => p.type === 'page' && p.url.includes('index.html'));
      if (page) {
        const ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((ok, fail) => {
          ws.onopen = ok;
          ws.onerror = fail;
        });
        return ws;
      }
    } catch {
      // not up yet
    }
    await sleep(300);
  }
  throw new Error('Hyper did not open a window in time');
}
