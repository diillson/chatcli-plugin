import assert from 'node:assert/strict';
import {test} from 'node:test';

import {BlockTracker, formatDuration, tailLines} from '../src/renderer/blocks.ts';
import type {Block, Marker} from '../src/renderer/blocks.ts';

function harness() {
  let line = 0;
  let clock = 1000;
  const markers: Array<Marker & {disposed: boolean}> = [];
  const done: Block[] = [];
  const nl: string[] = [];
  const tracker = new BlockTracker({
    mark: () => {
      const marker = {
        line,
        disposed: false,
        get isDisposed() {
          return this.disposed;
        },
        dispose() {
          this.disposed = true;
        }
      };
      markers.push(marker);
      return marker;
    },
    now: () => clock,
    onBlockDone: (b) => done.push(b),
    onNaturalLanguage: (text) => nl.push(text)
  });
  return {
    tracker,
    done,
    nl,
    markers,
    at: (l: number) => {
      line = l;
    },
    tick: (ms: number) => {
      clock += ms;
    }
  };
}

test('a command becomes a block with command, cwd, exit code and duration', () => {
  const h = harness();
  h.tracker.setNonce('n1');
  h.tracker.handle('init;n1;zsh 5.9');
  h.tracker.handle('cwd;n1;/tmp/my dir');
  h.at(3);
  h.tracker.handle('A;n1;');
  h.tracker.handle('cmd;n1;ls -la; echo a\\nb');
  h.at(4);
  h.tracker.handle('C;n1;');
  assert.equal(h.tracker.running?.command, 'ls -la; echo a\nb');
  h.tick(1500);
  h.at(9);
  h.tracker.handle('D;n1;2');
  assert.equal(h.done.length, 1);
  const block = h.done[0];
  assert.equal(block.command, 'ls -la; echo a\nb');
  assert.equal(block.cwd, '/tmp/my dir');
  assert.equal(block.exitCode, 2);
  assert.equal(block.durationMs, 1500);
  assert.equal(block.promptMarker.line, 3);
  assert.equal(block.outputMarker?.line, 4);
  assert.equal(block.endMarker?.line, 9);
  assert.equal(h.tracker.running, null);
  assert.equal(h.tracker.lastDone(), block);
  assert.ok(h.tracker.ready);
});

test('an empty prompt (Enter with no command) makes no block and frees its marker', () => {
  const h = harness();
  h.tracker.setNonce('n');
  h.tracker.handle('A;n;');
  h.tracker.handle('A;n;');
  h.tracker.handle('D;n;0');
  assert.equal(h.done.length, 0);
  assert.equal(h.markers[0].disposed, true);
  assert.equal(h.markers[1].disposed, false);
});

test('messages with a wrong nonce are ignored', () => {
  const h = harness();
  h.tracker.setNonce('real');
  h.tracker.handle('A;real;');
  h.tracker.handle('cmd;forged;rm -rf /');
  h.tracker.handle('nl;forged;do something');
  h.tracker.handle('cmd;real;true');
  h.tracker.handle('C;real;');
  h.tracker.handle('D;forged;0');
  assert.equal(h.done.length, 0);
  assert.deepEqual(h.nl, []);
  h.tracker.handle('D;real;0');
  assert.equal(h.done[0].command, 'true');
});

test('messages that arrive before the nonce are replayed once it is known', () => {
  const h = harness();
  h.tracker.handle('A;late;');
  h.tracker.handle('cmd;late;make');
  h.tracker.handle('C;late;');
  h.tracker.handle('D;late;0');
  assert.equal(h.done.length, 0);
  h.tracker.setNonce('late');
  assert.equal(h.done.length, 1);
  assert.equal(h.done[0].command, 'make');
});

test('a session without integration drops what was queued', () => {
  const h = harness();
  h.tracker.handle('A;x;');
  h.tracker.setNonce(null);
  h.tracker.setNonce('x');
  assert.equal(h.markers.length, 0);
});

test('natural-language requests are unescaped and trimmed; blanks are dropped', () => {
  const h = harness();
  h.tracker.setNonce('n');
  h.tracker.handle('nl;n;  find big files; sort them \\\\ ');
  h.tracker.handle('nl;n;   ');
  assert.deepEqual(h.nl, ['find big files; sort them \\']);
});

test('old blocks are dropped past the cap, with their markers', () => {
  const h = harness();
  h.tracker.setNonce('n');
  for (let i = 0; i < 205; i++) {
    h.tracker.handle('A;n;');
    h.tracker.handle(`cmd;n;echo ${i}`);
    h.tracker.handle('C;n;');
    h.tracker.handle('D;n;0');
  }
  assert.equal(h.tracker.blocks.length, 200);
  assert.equal(h.tracker.blocks[0].command, 'echo 5');
  assert.equal(h.markers[0].disposed, true);
  assert.equal(h.tracker.findBlock(1), null);
});

test('formatDuration', () => {
  assert.equal(formatDuration(85), '85ms');
  assert.equal(formatDuration(1400), '1.4s');
  assert.equal(formatDuration(42000), '42s');
  assert.equal(formatDuration(125000), '2m05s');
  assert.equal(formatDuration(3 * 3600000 + 4 * 60000), '3h04m');
});

test('tailLines keeps the end and reports what was cut', () => {
  assert.deepEqual(tailLines(['a', 'b', 'c', '', ' '], 2), {text: 'b\nc', omitted: 1});
  assert.deepEqual(tailLines(['a'], 5), {text: 'a', omitted: 0});
  assert.deepEqual(tailLines([], 5), {text: '', omitted: 0});
});
