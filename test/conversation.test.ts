import assert from 'node:assert/strict';
import {test} from 'node:test';

import {addItem, applyModes, applyUpdate, emptyConversation, extractCommand} from '../src/renderer/conversation.ts';
import type {Conversation} from '../src/renderer/conversation.ts';

const text = (t: string) => ({type: 'text', text: t});
const run = (updates: unknown[], start: Conversation = emptyConversation()) => updates.reduce<Conversation>(applyUpdate, start);

test('message chunks merge into one agent item; a tool call splits them', () => {
  const conv = run([
    {sessionUpdate: 'agent_message_chunk', content: text('Hel')},
    {sessionUpdate: 'agent_message_chunk', content: text('lo')},
    {sessionUpdate: 'tool_call', toolCallId: 't1', title: 'Read file', kind: 'read', status: 'in_progress'},
    {sessionUpdate: 'agent_message_chunk', content: text('Done')}
  ]);
  assert.deepEqual(
    conv.items.map((i) => i.kind),
    ['agent', 'tool', 'agent']
  );
  assert.equal(conv.items[0].kind === 'agent' && conv.items[0].text, 'Hello');
  assert.deepEqual(conv.items.map((i) => i.id), [1, 2, 3]);
});

test('thoughts are kept apart from the answer', () => {
  const conv = run([
    {sessionUpdate: 'agent_thought_chunk', content: text('hmm ')},
    {sessionUpdate: 'agent_thought_chunk', content: text('ok')},
    {sessionUpdate: 'agent_message_chunk', content: text('Answer')}
  ]);
  assert.deepEqual(conv.items.map((i) => [i.kind, 'text' in i ? i.text : '']), [
    ['thought', 'hmm ok'],
    ['agent', 'Answer']
  ]);
});

test('a tool call update merges into the announced call', () => {
  const conv = run([
    {sessionUpdate: 'tool_call', toolCallId: 't1', title: 'Run tests', kind: 'execute', status: 'in_progress'},
    {
      sessionUpdate: 'tool_call_update',
      toolCallId: 't1',
      status: 'completed',
      content: [{type: 'content', content: text('ok 12 tests')}],
      locations: [{path: '/a/b.go', line: 7}, {path: '/c'}]
    }
  ]);
  assert.equal(conv.items.length, 1);
  const tool = conv.items[0];
  assert.ok(tool.kind === 'tool');
  assert.equal(tool.title, 'Run tests');
  assert.equal(tool.status, 'completed');
  assert.equal(tool.output, 'ok 12 tests');
  assert.deepEqual(tool.locations, ['/a/b.go:7', '/c']);
});

test('an update for an unknown call still shows up, and one without an id is dropped', () => {
  const conv = run([
    {sessionUpdate: 'tool_call_update', toolCallId: 'ghost', status: 'failed', rawOutput: {error: 'cancelled'}},
    {sessionUpdate: 'tool_call', title: 'no id'}
  ]);
  assert.equal(conv.items.length, 1);
  assert.ok(conv.items[0].kind === 'tool' && conv.items[0].status === 'failed');
});

test('the plan is one item, replaced in place', () => {
  const conv = run([
    {sessionUpdate: 'plan', entries: [{content: 'a', status: 'pending', priority: 'high'}]},
    {sessionUpdate: 'agent_message_chunk', content: text('x')},
    {sessionUpdate: 'plan', entries: [{content: 'a', status: 'completed', priority: 'high'}, {content: 'b', status: 'pending'}]}
  ]);
  assert.deepEqual(conv.items.map((i) => i.kind), ['plan', 'agent']);
  const plan = conv.items[0];
  assert.ok(plan.kind === 'plan');
  assert.deepEqual(plan.entries.map((e) => e.status), ['completed', 'pending']);
});

test('modes and commands', () => {
  let conv = applyModes(emptyConversation(), {
    currentModeId: 'coder',
    availableModes: [{id: 'coder', name: 'Coder', description: 'd'}, {id: 'chat'}, {name: 'no id'}]
  });
  assert.equal(conv.mode, 'coder');
  assert.deepEqual(conv.modes.map((m) => [m.id, m.name]), [['coder', 'Coder'], ['chat', 'chat']]);
  conv = run(
    [
      {sessionUpdate: 'current_mode_update', currentModeId: 'chat'},
      {
        sessionUpdate: 'available_commands_update',
        availableCommands: [{name: 'switch', description: 'Switch model', input: {hint: 'provider'}}, {description: 'nameless'}]
      }
    ],
    conv
  );
  assert.equal(conv.mode, 'chat');
  assert.deepEqual(conv.commands, [{name: 'switch', description: 'Switch model', hint: 'provider'}]);
});

test('malformed updates change nothing', () => {
  const conv = addItem(emptyConversation(), {kind: 'notice', tone: 'info', text: 'x'});
  for (const bad of [null, 42, 'x', [], {}, {sessionUpdate: 'unknown'}, {sessionUpdate: 'agent_message_chunk', content: {type: 'image'}}]) {
    assert.equal(applyUpdate(conv, bad), conv);
  }
});

test('extractCommand', () => {
  assert.equal(extractCommand('ls -la'), 'ls -la');
  assert.equal(extractCommand('```sh\nfind . -size +10M\n```'), 'find . -size +10M');
  assert.equal(extractCommand('Here you go:\n```\ngit status\n```\nThat lists changes.'), 'git status');
  assert.equal(extractCommand('`du -sh *`'), 'du -sh *');
  assert.equal(extractCommand('$ echo hi'), 'echo hi');
  assert.equal(extractCommand('echo "$HOME" && echo `date`'), 'echo "$HOME" && echo `date`');
  assert.equal(extractCommand('  \n '), '');
});
