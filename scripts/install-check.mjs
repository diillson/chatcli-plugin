#!/usr/bin/env node
// Checks the install a user does: Hyper is given the plugin by name (or by
// release URL) in `plugins`, installs it on its own, and after a restart the
// plugin is on screen.
//
//   node scripts/install-check.mjs [spec]
//
// spec defaults to the latest GitHub release; pass "chatcli-plugin" to check
// the npm package.

import {existsSync, mkdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';

import {agentWrapper, launchHyper, root, sleep} from './lib/hyper-driver.mjs';

const spec =
  process.argv[2] ?? 'chatcli-plugin#https://github.com/diillson/chatcli-plugin/releases/latest/download/chatcli-plugin.tgz';
const work = join(root, '.e2e');
const binary = agentWrapper(join(root, '.e2e-side', 'bin'), join(root, 'test', 'fixtures', 'fake-agent.mjs'));
const config = {shell: '/bin/zsh', chatcli: {binary, locale: 'en', autoUpdate: false}};
// A home of its own: the install must not depend on this machine's npm or
// yarn settings (a private registry mirror, for one).
const home = join(root, '.e2e-side', 'install-home');
mkdirSync(home, {recursive: true});
const installed = join(work, 'xdg', 'Hyper', 'plugins', 'node_modules', 'chatcli-plugin', 'package.json');

console.log(`installing ${spec}`);
let hyper = await launchHyper({work, config, home, plugins: [spec]});
try {
  const deadline = Date.now() + 180000;
  while (!existsSync(installed)) {
    if (Date.now() > deadline) {
      console.log(hyper.appLog().split('\n').filter((l) => /yarn|error|registry|plugin/i.test(l)).slice(-12).join('\n').slice(0, 1500));
      throw new Error('Hyper did not install the plugin in time');
    }
    await sleep(1000);
  }
  await sleep(3000);
} finally {
  await hyper.close();
}
const version = JSON.parse(readFileSync(installed, 'utf8')).version;
console.log(`ok   Hyper installed chatcli-plugin ${version}`);

hyper = await launchHyper({work, config, home, plugins: [spec], keep: true});
try {
  await hyper.ready();
  await hyper.click('.chatcli-fab');
  await hyper.until(`!!document.querySelector('.chatcli-dot.chatcli-ready')`, 'the agent to be ready', 30000);
  console.log('ok   the installed plugin loads and reaches the agent');
} finally {
  await hyper.close();
}
