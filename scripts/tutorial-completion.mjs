#!/usr/bin/env node
// Regenerates the screenshots and the short video of what ChatCLI itself
// brings to the panel: completion of a whole line, `@command`, and the model
// in the provider card. Unlike tutorial-shots.mjs this drives a real ChatCLI,
// one that completes over ACP, so what is shown is what it answers.
//
//   npm run build && TUTORIAL_CHATCLI=/path/to/chatcli node scripts/tutorial-completion.mjs [en] [pt]
//
// Nothing is sent to a model. The demo project and its home live in
// /tmp/demo so that no personal path shows up; run it with a clean
// environment (env -i) so that no key of yours reaches the demo.
// Screenshots go to docs/img/<locale>/, the video to .e2e-side/video/<locale>/
// (it needs ffmpeg).

import {execFileSync} from 'node:child_process';
import {copyFileSync, mkdirSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

import {launchHyper, root, sleep} from './lib/hyper-driver.mjs';

const chatcli = process.env.TUTORIAL_CHATCLI;
if (!chatcli) {
  console.error('Set TUTORIAL_CHATCLI to a ChatCLI that completes over ACP.');
  process.exit(2);
}
const demo = '/tmp/demo';
const project = join(demo, 'api');
const locales = process.argv.slice(2).length > 0 ? process.argv.slice(2) : ['en', 'pt'];
const story = {
  en: {ask: 'explain '},
  pt: {ask: 'explique '}
};

function demoProject() {
  rmSync(demo, {recursive: true, force: true});
  mkdirSync(join(project, 'src'), {recursive: true});
  mkdirSync(join(project, 'test'), {recursive: true});
  mkdirSync(join(demo, '.chatcli'), {recursive: true});
  writeFileSync(join(demo, '.zshrc'), `PS1='%F{208}%1~%f %# '\ncd ${project}\n`);
  // A provider that needs no sign-in to show as usable; the key is not a real one.
  writeFileSync(join(demo, '.chatcli', '.env'), 'LLM_PROVIDER=OPENAI\nOPENAI_API_KEY=sk-demo-not-a-real-key\n', {mode: 0o600});
  writeFileSync(join(project, 'package.json'), '{"name": "api", "scripts": {"test": "node --test"}}\n');
  writeFileSync(join(project, 'README.md'), '# api\n');
  writeFileSync(join(project, 'src', 'server.js'), "require('node:http').createServer((req, res) => res.end('ok')).listen(3000);\n");
  writeFileSync(join(project, 'src', 'routes.js'), 'module.exports = {};\n');
  writeFileSync(join(project, 'test', 'server.test.js'), "require('node:test')('ok', () => {});\n");
}

async function shoot(locale) {
  const words = story[locale];
  const out = join(root, 'docs', 'img', locale);
  const frames = join(root, '.e2e-side', 'frames', locale);
  const video = join(root, '.e2e-side', 'video', locale);
  rmSync(frames, {recursive: true, force: true});
  mkdirSync(frames, {recursive: true});
  mkdirSync(video, {recursive: true});
  demoProject();
  const hyper = await launchHyper({
    work: join(root, '.e2e'),
    home: demo,
    config: {
      shell: '/bin/zsh',
      fontSize: 13,
      windowSize: [1040, 660],
      // The terminal's own notices stay out of the picture, and its menus match the panel.
      disableAutoUpdates: true,
      language: locale,
      chatcli: {binary: chatcli, env: {CHATCLI_KEYCHAIN_BACKEND: 'file'}, locale, panelWidth: 430, autoUpdate: false}
    }
  });
  try {
    const {until, click, evaluate, send, count} = hyper;
    let frame = 0;
    let filming = false;
    const film = async (times = 1) => {
      if (!filming) {
        return;
      }
      const file = join(frames, `${String(++frame).padStart(4, '0')}.png`);
      await hyper.screenshot(file);
      for (let i = 1; i < times; i++) {
        copyFileSync(file, join(frames, `${String(++frame).padStart(4, '0')}.png`));
      }
    };
    const shot = async (name) => {
      await sleep(700);
      await hyper.screenshot(join(out, `${name}.png`));
      console.log(`  ${locale}/${name}.png`);
    };
    const type = async (text) => {
      await evaluate(`document.querySelector('.chatcli-input textarea').focus()`);
      for (const ch of text) {
        await send('Input.insertText', {text: ch});
        await sleep(90);
        await film();
      }
      await sleep(450);
      await film(4);
    };
    const tab = async () => {
      await send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9});
      await sleep(500);
      await film(5);
    };
    const clear = async () => {
      await evaluate(`(() => { const el = document.querySelector('.chatcli-input textarea'); el.focus(); el.select(); })()`);
      await send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8});
      await sleep(300);
      await film(2);
    };
    const names = `[...document.querySelectorAll('.chatcli-suggest-item b')].map((b) => b.textContent)`;
    const value = `document.querySelector('.chatcli-input textarea').value`;

    await hyper.ready();
    await sleep(4000);
    await click('.chatcli-fab');
    await until(`!!document.querySelector('.chatcli-dot.chatcli-ready')`, 'the agent', 60000);
    await sleep(2500);
    if (await count('.chatcli-setup')) {
      await click('.chatcli-cancel');
    }
    await sleep(1500);

    filming = true;
    await film(6);
    await type('/se');
    await until(`${names}.includes('/session')`, '/session');
    await tab();
    await until(`${value} === '/session ' && ${names}.includes('fork')`, 'the subcommands');
    await film(8);
    await shot('subcommands');
    await type('l');
    await until(`${names}.length === 2`, 'list and load');
    await tab();
    await film(6);
    await clear();

    await type('/switch --');
    await until(`${names}.join(',') === '--model,--max-tokens'`, 'the flags');
    await film(8);
    await shot('flags');
    await clear();

    await type(`${words.ask}@fi`);
    await until(`${names}.includes('@file')`, '@file');
    await tab();
    await until(`${names}.includes('src/')`, 'the paths');
    await type('sr');
    await tab();
    await until(`${value}.endsWith('@file src/') && ${names}.includes('src/server.js')`, 'the files of src');
    await film(10);
    await shot('at-file');
    filming = false;
    await clear();

    await type('@command ls src');
    await send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13});
    await until(`!!document.querySelector('.chatcli-perm') || document.querySelector('.chatcli-panel').textContent.includes('routes.js')`, 'the command', 30000);
    if (await count('.chatcli-perm')) {
      await shot('at-command-permission');
      await click('.chatcli-perm .chatcli-allow');
    }
    await until(`document.querySelector('.chatcli-panel').textContent.includes('routes.js') && !document.querySelector('.chatcli-stop')`, 'the output', 30000);
    await shot('at-command');

    await click('.chatcli-gear');
    await until(`!!document.querySelector('.chatcli-setup input[list="chatcli-models"]')`, 'the model field');
    await until(`document.querySelectorAll('#chatcli-models option').length > 0`, 'the models of the provider', 30000);
    await evaluate(`document.querySelector('.chatcli-setup select').scrollIntoView({block: 'start'})`);
    await shot('model');
    await click('.chatcli-cancel');
  } finally {
    await hyper.close();
  }
  try {
    const file = join(video, 'completion.mp4');
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '9', '-i', join(frames, '%04d.png'), '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', file]);
    console.log(`  ${file}`);
  } catch (err) {
    console.error(`  no video: ${err.message}`);
  }
}

for (const locale of locales) {
  if (!story[locale]) {
    console.error(`unknown locale ${locale}`);
    process.exit(2);
  }
  console.log(locale);
  await shoot(locale);
}
rmSync(demo, {recursive: true, force: true});
