#!/usr/bin/env node
// Regenerates the tutorial screenshots (docs/img/<locale>/): drives a real
// Hyper through a fixed storyline with a scripted agent standing in for
// ChatCLI, once per language.
//
//   npm run build && node scripts/tutorial-shots.mjs [en] [pt]
//
// The demo project lives in /tmp/demo so that no personal path shows up.

import {chmodSync, mkdirSync, rmSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

import {agentWrapper, launchHyper, root, sleep} from './lib/hyper-driver.mjs';

const demo = '/tmp/demo';
const project = join(demo, 'api');
const locales = process.argv.slice(2).length > 0 ? process.argv.slice(2) : ['en', 'pt'];

const story = {
  en: {
    describe: '# find files larger than 10 MB',
    fix: 'Fix',
    task: 'add a /health endpoint and run the tests',
    deploying: 'deploying to',
    deployError: 'error: DATABASE_URL is not set'
  },
  pt: {
    describe: '# achar arquivos maiores que 10 MB',
    fix: 'Corrigir',
    task: 'adicione um endpoint /health e rode os testes',
    deploying: 'publicando em',
    deployError: 'erro: DATABASE_URL não está definida'
  }
};

function demoProject(locale) {
  rmSync(demo, {recursive: true, force: true});
  mkdirSync(join(project, 'src'), {recursive: true});
  mkdirSync(join(project, 'test'), {recursive: true});
  writeFileSync(join(demo, '.zshrc'), `PS1='%F{208}%1~%f %# '\ncd ${project}\n`);
  writeFileSync(join(project, 'package.json'), '{"name": "api", "scripts": {"test": "node --test"}}\n');
  writeFileSync(join(project, 'README.md'), '# api\n');
  writeFileSync(join(project, 'src', 'server.js'), "require('node:http').createServer((req, res) => res.end('ok')).listen(3000);\n");
  writeFileSync(
    join(project, 'deploy.sh'),
    `#!/bin/sh\necho "${story[locale].deploying} $1..."\nif [ -z "$DATABASE_URL" ]; then\n  echo "${story[locale].deployError}" >&2\n  exit 1\nfi\n`
  );
  chmodSync(join(project, 'deploy.sh'), 0o755);
}

async function shoot(locale) {
  const words = story[locale];
  const out = join(root, 'docs', 'img', locale);
  const work = join(root, '.e2e');
  const side = join(root, '.e2e-side', 'tutorial');
  const binary = agentWrapper(side, join(root, 'scripts', 'tutorial', 'demo-agent.mjs'), {DEMO_LOCALE: locale});
  const base = {shell: '/bin/zsh', fontSize: 13, windowSize: [1040, 660]};
  const settle = () => sleep(700);

  // ---- the main storyline ----
  demoProject(locale);
  let hyper = await launchHyper({work, home: demo, config: {...base, chatcli: {binary, locale, panelWidth: 430, autoUpdate: false}}});
  try {
    const {until, typeInTerminal, click, chipButton, key, evaluate, mouse} = hyper;
    const shot = async (name) => {
      await settle();
      await hyper.screenshot(join(out, `${name}.png`));
      console.log(`  ${locale}/${name}.png`);
    };
    await hyper.ready();
    // Hyper reloads its plugins right after the first start; wait it out.
    await sleep(4000);

    await typeInTerminal('ls\r');
    await until(`document.querySelectorAll('.chatcli-chip').length === 1`, 'the first block');
    await typeInTerminal('./deploy.sh staging\r');
    await until(`document.querySelectorAll('.chatcli-chip.chatcli-fail').length === 1`, 'the failed block');
    const chip = await evaluate(
      `(() => { const r = document.querySelector('.chatcli-chip.chatcli-fail').getBoundingClientRect(); return {x: r.right - 12, y: r.top + r.height / 2}; })()`
    );
    await mouse('mouseMoved', chip.x, chip.y);
    await shot('blocks');
    await mouse('mouseMoved', 300, 500);

    await typeInTerminal(words.describe);
    await shot('describe');
    await typeInTerminal('\r');
    await until(`!!document.querySelector('.chatcli-toast')`, 'the progress toast');
    await until(`!document.querySelector('.chatcli-toast')`, 'the toast to go away', 30000);
    await shot('command');
    await typeInTerminal('\x15'); // clear the line: the demo does not run it

    await chipButton(words.fix, 1);
    await until(`!!document.querySelector('.chatcli-panel')`, 'the panel');
    await hyper.idle();
    await shot('fix');

    await hyper.compose(words.task);
    await hyper.enter();
    await until(`!!document.querySelector('.chatcli-perm')`, 'the permission card');
    await shot('permission');
    await click('.chatcli-perm .chatcli-allow');
    await hyper.idle();
    await shot('result');

    await hyper.compose('/');
    await until(`document.querySelectorAll('.chatcli-suggest-item').length > 3`, 'the suggestions');
    await shot('slash');
    await key('Backspace', 'Backspace', 8);

    await hyper.focusTerminal();
    await key('A', 'KeyA', 65, 4 | 8);
    await until(`!!document.querySelector('.chatcli-attachments .chatcli-tag')`, 'the attachment');
    await shot('attach');
    await click('.chatcli-attachments .chatcli-tag button');

    await click('.chatcli-gear');
    await until(`document.querySelectorAll('.chatcli-setup select option').length === 15`, 'the provider card');
    await shot('providers');
    await click('.chatcli-cancel');
    await until(`!document.querySelector('.chatcli-setup')`, 'the provider card to close');

    await click('.chatcli-head .chatcli-close');
    await until(`!document.querySelector('.chatcli-panel')`, 'the panel to close');
    await sleep(2500); // Hyper shows the new grid size for a moment
    await hyper.focusTerminal();
    await key('K', 'KeyK', 75, 4 | 8);
    await until(`!!document.querySelector('.chatcli-ask')`, 'the description box');
    await hyper.send('Input.insertText', {text: words.describe.slice(2)});
    await shot('ask');
  } finally {
    await hyper.close();
  }

  // ---- a machine without ChatCLI ----
  demoProject(locale);
  hyper = await launchHyper({
    work,
    home: demo,
    config: {...base, chatcli: {binary: join(demo, 'missing', 'chatcli'), locale, panelWidth: 430, autoUpdate: false}}
  });
  try {
    await hyper.ready();
    await sleep(4000);
    await hyper.click('.chatcli-fab');
    await hyper.until(`!!document.querySelector('.chatcli-setup')`, 'the setup guide');
    await settle();
    await hyper.screenshot(join(out, 'setup.png'));
    console.log(`  ${locale}/setup.png`);
  } finally {
    await hyper.close();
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
