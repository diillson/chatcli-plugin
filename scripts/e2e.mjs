#!/usr/bin/env node
// End-to-end check inside a real Hyper: starts the app with a throwaway
// config and home directory, loads this checkout as a local plugin with the
// scripted agent standing in for ChatCLI, and drives the window through the
// Chrome DevTools Protocol.
//
//   node scripts/e2e.mjs
//
// Environment:
//   HYPER_APP       path to the Hyper executable (default: the usual install locations)
//   E2E_SHELL       shell for the session (default /bin/zsh)
//   E2E_REAL_HOME=1 keep the real home directory, to exercise your own shell setup
//                   (commands are not typed, to keep your history clean)
//   E2E_BINARY      a real ChatCLI to use instead of the scripted agent (skips scripted steps)
//   E2E_KEEP=1      leave the window open at the end
//   E2E_PORT        DevTools port (default: a random one)
//
// Screenshots are written to .e2e/shots.

import {mkdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

import {agentWrapper, findHyper, launchHyper, root, sleep} from './lib/hyper-driver.mjs';

const work = join(root, '.e2e');
const shots = join(work, 'shots');
const shell = process.env.E2E_SHELL ?? '/bin/zsh';
const scripted = !process.env.E2E_BINARY;
// In your own home nothing is typed at the prompt: it would land in your
// shell history.
const typing = !process.env.E2E_REAL_HOME;

if (!findHyper()) {
  console.error('Hyper was not found; set HYPER_APP to its executable.');
  process.exit(2);
}

// The home and the agent live outside the directory the driver wipes.
const side = join(root, '.e2e-side');
let home;
if (!process.env.E2E_REAL_HOME) {
  home = join(side, 'home');
  mkdirSync(home, {recursive: true});
  // A plain, predictable prompt.
  writeFileSync(join(home, '.zshrc'), 'PS1="e2e %% "\n');
  writeFileSync(join(home, '.bash_profile'), 'PS1="e2e $ "\n');
}
// The scripted agent answers as a ChatCLI that completes and lists models does.
const fakeBinary = agentWrapper(join(side, 'bin'), join(root, 'test', 'fixtures', 'fake-agent.mjs'), {FAKE_AGENT_EXTENSIONS: '1'});

let hyper;
let shotNumber = 0;
const shot = (name) => hyper.screenshot(join(shots, `${String(++shotNumber).padStart(2, '0')}-${name}.png`));

const passed = [];
async function step(name, fn) {
  try {
    await fn();
    passed.push(name);
    console.log(`ok   ${name}`);
  } catch (err) {
    console.log(`FAIL ${name}\n     ${err.message}`);
    await shot('failure').catch(() => {});
    throw err;
  }
}

// Bound once the window is up.
let send, evaluate, until, typeInTerminal, count, text, click, chipButton, idle;
async function ask(prompt) {
  await hyper.compose(prompt);
  await hyper.enter();
}

// The terminal's own notice of a new version, raised through its store.
async function showNotice() {
  await evaluate(
    `window.store.dispatch({type: 'UPDATE_AVAILABLE', version: '99.0.0', notes: 'A notice long enough to reach across the corner of the window', releaseUrl: 'https://example.com', canInstall: false})`
  );
  await until(`!!document.querySelector('.notifications_view .notification_indicator')`, 'the notice');
  await sleep(300);
}

// Describes the overlap of the notice with an element of ours, or '' when there is none.
const overlapWith = (selector) => `(() => {
  const a = document.querySelector('.notifications_view .notification_indicator').getBoundingClientRect();
  const b = document.querySelector('${selector}').getBoundingClientRect();
  const apart = a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom;
  const inside = a.left >= 0 && a.right <= window.innerWidth && a.bottom <= window.innerHeight;
  const box = (r) => [r.left, r.top, r.right, r.bottom].map(Math.round).join(',');
  return apart && inside ? '' : box(a) + ' against ' + box(b);
})()`;

// ---- the run ----------------------------------------------------------------------

async function slashCommands() {
  await step('slash commands are suggested', async () => {
    await evaluate(`document.querySelector('.chatcli-input textarea').focus()`);
    await send('Input.insertText', {text: '/sw'});
    const suggestion = await until(`document.querySelector('.chatcli-suggest-item')?.textContent`, 'a suggestion');
    if (!suggestion.startsWith('/switch')) {
      throw new Error(`unexpected suggestion: ${suggestion}`);
    }
    await send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9});
    await until(`document.querySelector('.chatcli-input textarea').value === '/switch '`, 'the completion');
    await evaluate(`(() => { const el = document.querySelector('.chatcli-input textarea'); el.select(); })()`);
    await send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8});
  });
  await step('what follows a command is suggested too', async () => {
    await evaluate(`document.querySelector('.chatcli-input textarea').focus()`);
    await send('Input.insertText', {text: '/session l'});
    const names = `[...document.querySelectorAll('.chatcli-suggest-item b')].map((b) => b.textContent).sort().join(',')`;
    await until(`${names} === 'list,load'`, 'the subcommands that start with l');
    await shot('subcommands');
    await send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9});
    await until(`/^\\/session (list|load) $/.test(document.querySelector('.chatcli-input textarea').value)`, 'the subcommand to be completed');
    await evaluate(`(() => { const el = document.querySelector('.chatcli-input textarea'); el.select(); })()`);
    await send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8});
    await until(`!document.querySelector('.chatcli-suggest-item')`, 'the suggestions to go');
  });
}

async function run() {
  hyper = await launchHyper({
    work,
    home,
    port: Number(process.env.E2E_PORT) || undefined,
    // E2E_BUILTIN=1 with TERMINAL_APP set to Chatty: the plugin Chatty ships with.
    builtin: process.env.E2E_BUILTIN === '1',
    config: {shell, chatcli: {binary: process.env.E2E_BINARY ?? fakeBinary, locale: 'en', panelWidth: 400, autoUpdate: false}}
  });
  ({send, evaluate, until, typeInTerminal, count, text, click, chipButton, idle} = hyper);

  await step('the plugin loads and draws its button', async () => {
    await hyper.ready();
  });

  if (typing) await step('finished commands become blocks with status', async () => {
    await sleep(2500); // let the shell reach its first prompt
    await typeInTerminal(`echo hello-e2e\r`);
    await until(`document.querySelectorAll('.chatcli-chip.chatcli-ok').length === 1`, 'the chip of a successful command');
    await typeInTerminal(`ls /nonexistent-e2e\r`);
    await until(`document.querySelectorAll('.chatcli-chip.chatcli-fail').length === 1`, 'the chip of a failed command');
    const status = await text('.chatcli-chip.chatcli-fail .chatcli-chip-status');
    if (!/^✗ exit [1-9]/.test(status)) {
      throw new Error(`unexpected failure chip: ${status}`);
    }
    if ((await count('.chatcli-bar')) < 2) {
      throw new Error('the side bars are missing');
    }
    // The chip sits at the right edge of the terminal, fully visible.
    const chip = await evaluate(`(() => { const c = document.querySelector('.chatcli-chip').getBoundingClientRect(); const t = document.querySelector('.terms_terms').getBoundingClientRect(); return {left: c.left - t.left, right: t.right - c.right, width: c.width}; })()`);
    if (chip.left < 100 || chip.right < 0 || chip.right > 40 || chip.width < 10) {
      throw new Error(`the chip is misplaced: ${JSON.stringify(chip)}`);
    }
    await shot('blocks');
  });

  if (scripted) {
    await step('a described request comes back as a command at the prompt', async () => {
      await typeInTerminal('# list files\r');
      await until(`!!document.querySelector('.chatcli-toast')`, 'the progress toast');
      await until(`!document.querySelector('.chatcli-toast')`, 'the toast to go away', 30000);
      const before = await count('.chatcli-chip');
      await sleep(300);
      // Nothing ran yet: the command is waiting at the prompt for review.
      if ((await count('.chatcli-chip')) !== before) {
        throw new Error('the generated command ran without confirmation');
      }
      await typeInTerminal('\r');
      await until(`document.querySelectorAll('.chatcli-chip').length === ${before + 1}`, 'the generated command to run');
      await chipButton('Attach');
      // The outcome was already waiting in the panel; the click added the block again.
      await until(`document.querySelectorAll('.chatcli-attachments .chatcli-tag').length === 2`, 'the outcome and the attachment');
      const tags = await evaluate(`[...document.querySelectorAll('.chatcli-attachments .chatcli-tag')].map((t) => t.textContent)`);
      if (!tags.every((tag) => tag.includes('echo generated-for list files'))) {
        throw new Error(`the attachments do not carry the generated command: ${tags}`);
      }
      // The request and the command are a turn of the panel's conversation.
      const turn = await evaluate(`document.querySelector('.chatcli-user')?.textContent + '|' + document.querySelector('.chatcli-md')?.textContent`);
      if (!turn.includes('list files') || !turn.includes('echo generated-for list files')) {
        throw new Error(`the conversation does not show the request: ${turn}`);
      }
      await click('.chatcli-attachments .chatcli-tag button');
      await click('.chatcli-attachments .chatcli-tag button');
      await until(`document.querySelectorAll('.chatcli-attachments .chatcli-tag').length === 0`, 'the attachments to go');
      await shot('generated-command');
    });

    await step('explaining a failed command sends it with its output', async () => {
      await chipButton('Explain', await evaluate(`[...document.querySelectorAll('.chatcli-chip')].findIndex((c) => c.classList.contains('chatcli-fail'))`));
      await until(`!!document.querySelector('.chatcli-panel')`, 'the panel');
      await idle();
      // The panel starts where the terminal area starts.
      const tops = await evaluate(`[document.querySelector('.chatcli-panel').getBoundingClientRect().top, document.querySelector('.terms_terms').getBoundingClientRect().top].map(Math.round)`);
      if (tops[0] !== tops[1]) {
        throw new Error(`panel top ${tops[0]}, terminal top ${tops[1]}`);
      }
      const reply = await text('.chatcli-md');
      for (const needle of ['$ ls /nonexistent-e2e', 'exit code: ', 'No such file or directory', 'This command failed']) {
        if (!reply.includes(needle)) {
          throw new Error(`the agent did not receive "${needle}":\n${reply}`);
        }
      }
      await shot('explain');
    });

    await step('the last command is attached from the keyboard', async () => {
      await evaluate(`window.focusActiveTerm && window.focusActiveTerm()`);
      const before = await count('.chatcli-attachments .chatcli-tag');
      const key = {key: 'A', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 4 | 8};
      await send('Input.dispatchKeyEvent', {type: 'rawKeyDown', ...key});
      await send('Input.dispatchKeyEvent', {type: 'keyUp', ...key});
      await until(`document.querySelectorAll('.chatcli-attachments .chatcli-tag').length === ${before + 1}`, 'the attachment');
      const tag = await evaluate(`[...document.querySelectorAll('.chatcli-attachments .chatcli-tag')].at(-1).textContent`);
      if (!tag.includes('echo generated-for')) {
        throw new Error(`the wrong command was attached: ${tag}`);
      }
      // Nothing was sent: an attachment waits for the next message.
      await shot('attach');
      await click('.chatcli-attachments .chatcli-tag button');
      await until(`document.querySelectorAll('.chatcli-attachments .chatcli-tag').length === ${before}`, 'the attachment to go');
    });

    await step('the terminal gives up the panel width', async () => {
      const gap = await evaluate(`Math.round(window.innerWidth - document.querySelector('.terms_terms').getBoundingClientRect().right)`);
      const panel = await evaluate(`Math.round(document.querySelector('.chatcli-panel').getBoundingClientRect().width)`);
      // The window frame may add a pixel.
      if (Math.abs(gap - panel) > 2) {
        throw new Error(`terminal ends ${gap}px from the edge, panel is ${panel}px wide`);
      }
      // The grid itself refits: nothing is left hidden behind the panel.
      await until(
        `document.querySelector('.xterm-screen').getBoundingClientRect().right <= document.querySelector('.terms_terms').getBoundingClientRect().right`,
        'the terminal grid to refit',
        5000
      );
    });

    await step('terminal notices stay clear of the panel', async () => {
      await showNotice();
      const overlap = await evaluate(overlapWith('.chatcli-panel'));
      await shot('notice-open');
      if (overlap) {
        throw new Error(`the notice covers the panel: ${overlap}`);
      }
    });

    await step('tool calls, plan and runnable code blocks', async () => {
      await ask('use a tool');
      await until(`!!document.querySelector('.chatcli-tool-completed')`, 'the tool call');
      await idle();
      if ((await count('.chatcli-plan li')) !== 2) {
        throw new Error('the plan is missing');
      }
      const before = await count('.chatcli-chip');
      await click('.chatcli-code-head .chatcli-primary');
      await until(`document.querySelectorAll('.chatcli-chip').length === ${before + 1}`, 'the code block to run in the terminal');
      await shot('tools');
    });

    await step('permission prompts wait for an answer', async () => {
      await ask('ask permission');
      await until(`!!document.querySelector('.chatcli-perm')`, 'the permission card');
      await shot('permission');
      await click('.chatcli-perm .chatcli-allow');
      await idle();
      if (!(await text('.chatcli-md')).includes('permission: selected allow-once')) {
        throw new Error('the answer did not reach the agent');
      }
    });

    await slashCommands();

    await step('a running request can be stopped', async () => {
      await ask('slow task');
      await until(`!!document.querySelector('.chatcli-stop')`, 'the stop button');
      await click('.chatcli-stop');
      await idle();
      if (!(await text('.chatcli-notice')).includes('Cancelled.')) {
        throw new Error('no cancellation notice');
      }
    });
    await step('the provider card offers the fifteen providers and closes without writing', async () => {
      await click('.chatcli-gear');
      await until(`document.querySelectorAll('.chatcli-setup select option').length === 15`, 'the provider list');
      await until(`document.querySelector('.chatcli-setup select option').textContent.includes('ready')`, 'the provider ChatCLI reported as usable');
      if (!(await text('.chatcli-setup')).includes('/auth login anthropic')) {
        throw new Error('the sign-in steps are missing');
      }
      // The model in use and the models the provider has come from ChatCLI.
      await until(`document.querySelector('.chatcli-setup').textContent.includes('gpt-test')`, 'the provider and model in use');
      await until(`!!document.querySelector('.chatcli-setup input[list="chatcli-models"]')`, 'the model field');
      await shot('providers');
      await click('.chatcli-cancel');
      await until(`!document.querySelector('.chatcli-setup')`, 'the card to close');
    });
  } else {
    await step('the panel opens and the real agent answers the handshake', async () => {
      await click('.chatcli-fab');
      await until(`!!document.querySelector('.chatcli-dot.chatcli-ready')`, 'the agent to be ready', 60000);
      await shot('real-agent');
    });
    // Completion only: nothing is sent to the model.
    await slashCommands();
  }

  await step('dragging the panel edge resizes it and lets go of the mouse', async () => {
    if (!(await count('.chatcli-panel'))) {
      await click('.chatcli-fab');
      await until(`!!document.querySelector('.chatcli-panel')`, 'the panel');
    }
    const box = await evaluate(`(() => { const r = document.querySelector('.chatcli-resize').getBoundingClientRect(); const p = document.querySelector('.chatcli-panel').getBoundingClientRect(); return {x: r.left + r.width / 2, y: r.top + r.height / 2, width: p.width}; })()`);
    const mouse = (type, x, y, buttons) =>
      send('Input.dispatchMouseEvent', {type, x, y, button: buttons || type !== 'mouseMoved' ? 'left' : 'none', buttons, clickCount: 1});
    const width = () => evaluate(`Math.round(document.querySelector('.chatcli-panel').getBoundingClientRect().width)`);
    // The test window is small: the panel has room to shrink, not to grow.
    await mouse('mousePressed', box.x, box.y, 1);
    await mouse('mouseMoved', box.x + 8, box.y, 1);
    await mouse('mouseMoved', box.x + 15, box.y, 1);
    // Released over the terminal side, which keeps mouse events to itself.
    await mouse('mouseReleased', box.x + 15, box.y, 0);
    await sleep(200);
    const dragged = await width();
    if (Math.abs(dragged - (box.width - 15)) > 3) {
      throw new Error(`panel is ${dragged}px wide after a 15px drag from ${box.width}px`);
    }
    await mouse('mouseMoved', box.x + 5, box.y, 0);
    await mouse('mouseMoved', box.x + 18, box.y + 30, 0);
    await sleep(200);
    if ((await width()) !== dragged) {
      throw new Error(`the panel still follows the mouse after release: ${await width()}px`);
    }
    if (await count('.chatcli-resize.chatcli-dragging')) {
      throw new Error('the handle is still in its dragging state');
    }
    // Back to where it was, for the steps that follow.
    await mouse('mousePressed', box.x + 15, box.y, 1);
    await mouse('mouseMoved', box.x, box.y, 1);
    await mouse('mouseReleased', box.x, box.y, 0);
    await sleep(200);
  });

  await step('the panel closes and the terminal takes the width back', async () => {
    if (!(await count('.chatcli-panel'))) {
      await click('.chatcli-fab');
      await until(`!!document.querySelector('.chatcli-panel')`, 'the panel');
    }
    await click('.chatcli-head .chatcli-close');
    await until(`!document.querySelector('.chatcli-panel') && !!document.querySelector('.chatcli-fab')`, 'the panel to close');
    const gap = await evaluate(`Math.round(window.innerWidth - document.querySelector('.terms_terms').getBoundingClientRect().right)`);
    if (gap > 2) {
      throw new Error(`the terminal is still ${gap}px short`);
    }
    await shot('closed');
  });

  await step('terminal notices stay clear of the button', async () => {
    await showNotice();
    const overlap = await evaluate(overlapWith('.chatcli-fab'));
    await shot('notice-closed');
    if (overlap) {
      throw new Error(`the notice covers the button: ${overlap}`);
    }
  });

  await step('no errors were logged by the page', async () => {
    const ours = hyper.consoleErrors.filter((e) => /chatcli/i.test(e));
    if (ours.length > 0) {
      throw new Error(ours.join('\n'));
    }
  });
}

let failed = false;
try {
  await run();
} catch (err) {
  failed = true;
  if (!/^(timed out|page error|unexpected|the |no |nothing)/.test(err.message)) {
    console.error(err);
  }
  const pluginLines = (hyper?.appLog() ?? '').split('\n').filter((l) => /plugin|chatcli|error/i.test(l)).slice(-15);
  if (pluginLines.length > 0) {
    console.log('--- app log ---\n' + pluginLines.join('\n'));
  }
  if (hyper?.consoleErrors.length) {
    console.log('--- page errors ---\n' + hyper.consoleErrors.slice(-10).join('\n'));
  }
}

if (!process.env.E2E_KEEP) {
  await hyper?.close();
}
console.log(failed ? `\nFAILED after ${passed.length} steps` : `\n${passed.length} steps passed`);
console.log(`screenshots: ${shots}`);
process.exit(failed ? 1 : 0);
