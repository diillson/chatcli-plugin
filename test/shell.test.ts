// Runs the real shell hooks in interactive shells fed from a pipe, with an
// empty home directory, and feeds what they print to the block tracker.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';

import {integrationEnv, planIntegration} from '../src/main/shell-integration.ts';
import {BlockTracker} from '../src/renderer/blocks.ts';
import type {Block} from '../src/renderer/blocks.ts';

const shellDir = fileURLToPath(new URL('../shell', import.meta.url));
const nonce = 'test-nonce';

function runShell(shell: string, script: string, home: string, extraEnv: Record<string, string> = {}) {
  const plan = planIntegration(shell, ['--login'], 'darwin', shellDir);
  assert.ok(plan, `no integration plan for ${shell}`);
  const base = {HOME: home, PATH: '/usr/bin:/bin', TERM: 'xterm-256color', ...extraEnv};
  const env = {...base, ...integrationEnv(plan, base, {shellDir, nonce, nlPrefix: '# '})};
  const args = plan.shellArgs ?? ['-i'];
  const result = spawnSync(shell, args, {input: script, env, encoding: 'utf8', timeout: 20000});
  const out = result.stdout + result.stderr;
  const blocks: Block[] = [];
  let line = 0;
  const tracker = new BlockTracker({
    mark: () => ({line: line++, isDisposed: false, dispose() {}}),
    onBlockDone: (b) => blocks.push(b)
  });
  tracker.setNonce(nonce);
  for (const match of out.matchAll(/\x1b\]7773;([^\x07]*)\x07/g)) {
    tracker.handle(match[1]);
  }
  return {out, blocks, tracker};
}

function home(files: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'chatcli-plugin-home-'));
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(dir, name), content);
  }
  return dir;
}

const script = ['echo hello; false', 'cd /tmp', 'printf "a\\\\b;c\\n"', 'echo "nonce=${CHATCLI_HYPER_NONCE-gone}"', ''].join('\n');

function checkBlocks(blocks: Block[]) {
  assert.deepEqual(
    blocks.map((b) => [b.command, b.exitCode]),
    [
      ['echo hello; false', 1],
      ['cd /tmp', 0],
      ['printf "a\\\\b;c\\n"', 0],
      ['echo "nonce=${CHATCLI_HYPER_NONCE-gone}"', 0]
    ]
  );
  // The directory change is visible from the following command on.
  assert.match(blocks[2].cwd, /\/tmp$/);
}

test('zsh: blocks, user startup files, ZDOTDIR and history restored', {skip: !existsSync('/bin/zsh')}, () => {
  const dir = home({
    '.zshenv': 'export FROM_ZSHENV=1\n',
    '.zshrc': 'RC_ZDOTDIR=${ZDOTDIR-unset}\nPS1="> "\n'
  });
  try {
    const probe = 'echo "probe rc=$RC_ZDOTDIR env=$FROM_ZSHENV zdot=${ZDOTDIR-unset} hist=$HISTFILE"\n';
    const {out, blocks, tracker} = runShell('/bin/zsh', script + probe, dir);
    checkBlocks(blocks.slice(0, 4));
    assert.ok(tracker.ready);
    assert.match(out, /nonce=gone/);
    // The history file is whatever this system's zsh uses without the plugin:
    // macOS sets one in /etc/zshrc, Debian and Ubuntu leave it unset.
    const plain = spawnSync('/bin/zsh', ['-i'], {
      input: 'echo "plain hist=$HISTFILE"\n',
      env: {HOME: dir, PATH: '/usr/bin:/bin', TERM: 'xterm-256color'},
      encoding: 'utf8',
      timeout: 20000
    });
    const hist = /plain hist=(.*)/.exec(plain.stdout)?.[1];
    assert.ok(hist !== undefined, plain.stdout + plain.stderr);
    assert.ok(out.includes(`probe rc=${dir} env=1 zdot=unset hist=${hist}\n`), out);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
});

test('zsh: a ZDOTDIR the user already had is honored and put back', {skip: !existsSync('/bin/zsh')}, () => {
  const dir = home();
  const custom = home({'.zshrc': 'CUSTOM_RC=loaded\n'});
  try {
    const {out} = runShell('/bin/zsh', 'echo "probe $CUSTOM_RC zdot=$ZDOTDIR"\n', dir, {ZDOTDIR: custom});
    assert.ok(out.includes(`probe loaded zdot=${custom}`), out);
  } finally {
    rmSync(dir, {recursive: true, force: true});
    rmSync(custom, {recursive: true, force: true});
  }
});

for (const bash of ['/bin/bash', '/opt/homebrew/bin/bash', '/usr/local/bin/bash']) {
  // Other startup scripts hook the prompt too, before and after ours, as a
  // string or (bash 5.1+) as an array. None of it may pass for a command.
  test(`bash (${bash}): prompt hooks added by others are not commands`, {skip: !existsSync(bash)}, () => {
    const profile = [
      'hook_a() { :; }; hook_b() { :; }; hook_late() { :; }',
      'if [ "${BASH_VERSINFO[0]}${BASH_VERSINFO[1]}" -ge 51 ]; then',
      '  PROMPT_COMMAND=(hook_a "hook_b;")',
      'else',
      '  PROMPT_COMMAND="hook_a; hook_b;"',
      'fi',
      ''
    ].join('\n');
    const late =
      'if [ "${BASH_VERSINFO[0]}${BASH_VERSINFO[1]}" -ge 51 ]; then PROMPT_COMMAND+=(hook_late); else PROMPT_COMMAND="$PROMPT_COMMAND;hook_late"; fi\n';
    const dir = home({'.bash_profile': profile});
    try {
      const {out, blocks} = runShell(bash, 'echo first\n' + late + '\n\necho second; false\necho third\n', dir);
      assert.deepEqual(
        blocks.map((b) => [b.command.split(';')[0].slice(0, 12), b.exitCode]),
        [['echo first', 0], ['if [ "${BASH', 0], ['echo second', 1], ['echo third', 0]]
      );
      assert.doesNotMatch(out, /syntax error|command not found/);
    } finally {
      rmSync(dir, {recursive: true, force: true});
    }
  });

  test(`bash (${bash}): blocks and the login profile`, {skip: !existsSync(bash)}, () => {
    const dir = home({'.bash_profile': 'export FROM_PROFILE=1\nPROMPT_COMMAND="true;"\n'});
    try {
      const {out, blocks} = runShell(bash, script + 'echo "probe profile=$FROM_PROFILE"\n', dir);
      checkBlocks(blocks.slice(0, 4));
      assert.match(out, /nonce=gone/);
      assert.match(out, /probe profile=1/);
      assert.doesNotMatch(out, /syntax error/);
    } finally {
      rmSync(dir, {recursive: true, force: true});
    }
  });
}
