import assert from 'node:assert/strict';
import {test} from 'node:test';

import {leadsWithCommand} from '../src/renderer/completion.ts';
import {applySuggestion, hintSuggestions, hintWords, isTyped, narrow, parseCompletion, rootSuggestions, wantsCompletion} from '../src/renderer/completion.ts';

const commands = [
  {name: 'session', description: 'Manage sessions', hint: 'new | save | load | list | …'},
  {name: 'switch', description: 'Switch provider or model', hint: '--model | --max-tokens'},
  {name: 'coder', description: 'duplicate of the mode', hint: 'optional task to run right away'},
  {name: 'help', description: 'Help', hint: 'arguments'}
];
const modes = [
  {id: 'coder', name: 'Coder', description: 'Full agent'},
  {id: 'chat', name: 'Chat', description: 'No tools'}
];

test('completion: command names complete from what the session announced', () => {
  assert.deepEqual(rootSuggestions('/s', commands, modes), {
    word: '/s',
    items: [
      {text: '/session', description: 'Manage sessions'},
      {text: '/switch', description: 'Switch provider or model'}
    ]
  });
  // A mode and a command of the same name are one entry.
  assert.deepEqual(rootSuggestions('/c', commands, modes).items.map((i) => i.text), ['/coder', '/chat']);
  assert.deepEqual(rootSuggestions('/session ', commands, modes).items, []);
  assert.deepEqual(rootSuggestions('hello /s', commands, modes).items, []);
});

test('completion: with an older ChatCLI the hint completes the first word after a command', () => {
  assert.deepEqual(hintWords('new | save | load | list | …'), ['new', 'save', 'load', 'list']);
  assert.deepEqual(hintWords('--model | --max-tokens'), ['--model', '--max-tokens']);
  // A sentence about the argument, or a lone placeholder, lists nothing.
  assert.deepEqual(hintWords('optional task to run right away'), []);
  assert.deepEqual(hintWords('arguments'), []);

  assert.deepEqual(hintSuggestions('/session l', commands), {
    word: 'l',
    items: [
      {text: 'load', description: ''},
      {text: 'list', description: ''}
    ]
  });
  assert.deepEqual(hintSuggestions('/switch ', commands).items.map((i) => i.text), ['--model', '--max-tokens']);
  assert.deepEqual(hintSuggestions('/session load x', commands).items, []);
  assert.deepEqual(hintSuggestions('/unknown ', commands).items, []);
});

test('completion: ChatCLI is asked about commands and about words that start with @', () => {
  for (const line of ['/', '/se', '/session ', '/switch --model x', '@', '@fi', 'read @fi', '@file src/', 'see @file ./a', '@command ls -']) {
    assert.equal(wantsCompletion(line), true, line);
  }
  for (const line of ['', 'hello', 'mail me at a@b', 'hello @file x then more\nnext line', 'what is 2/3']) {
    assert.equal(wantsCompletion(line), false, line);
  }
});

test('completion: an answer is kept to what the panel can show', () => {
  assert.deepEqual(parseCompletion({word: 'l', items: [{text: 'list', description: 'List'}, {text: ''}, {description: 'x'}, 'junk', {text: 'load'}]}), {
    word: 'l',
    items: [
      {text: 'list', description: 'List'},
      {text: 'load', description: ''}
    ]
  });
  assert.deepEqual(parseCompletion(null), {word: '', items: []});
  assert.deepEqual(parseCompletion({items: 'no'}), {word: '', items: []});
  assert.equal(parseCompletion({items: Array.from({length: 80}, (_v, i) => ({text: `i${i}`}))}).items.length, 50);
});

test('completion: a suggestion replaces the word being typed', () => {
  assert.equal(applySuggestion('/se', '/se', '/session'), '/session ');
  assert.equal(applySuggestion('/session l', 'l', 'list'), '/session list ');
  assert.equal(applySuggestion('/session ', '', 'new'), '/session new ');
  // A directory and a flag that takes its value after `=` are typed on from.
  assert.equal(applySuggestion('read @file sr', 'sr', 'src/'), 'read @file src/');
  assert.equal(applySuggestion('/switch --mo', '--mo', '--model='), '/switch --model=');
  // A word the line does not end with replaces nothing.
  assert.equal(applySuggestion('/session ', 'zz', 'new'), '/session new ');

  assert.equal(isTyped({word: 'list', items: [{text: 'list', description: ''}]}, 0), true);
  assert.equal(isTyped({word: 'li', items: [{text: 'list', description: ''}]}, 0), false);
});

test('completion: an earlier answer is narrowed while the same word grows', () => {
  const answer = {word: 'l', items: [{text: 'list', description: ''}, {text: 'load', description: ''}]};
  assert.deepEqual(narrow('/session l', answer, '/session lo'), {word: 'lo', items: [{text: 'load', description: ''}]});
  // Another word, or another line, is not the same question.
  assert.deepEqual(narrow('/session l', answer, '/session load x').items, []);
  assert.deepEqual(narrow('/session l', answer, '/switch l').items, []);
  assert.deepEqual(narrow('/session l', answer, '/session ').items.length, 2);
});

test('completion: a slash command and @command lead a message, other @ commands are part of it', () => {
  for (const text of ['/session list', '/', '@command ls -la', '@command']) {
    assert.equal(leadsWithCommand(text), true, text);
  }
  for (const text of ['hello', '@file a.txt explain', '@commander', 'run @command ls', 'see /tmp']) {
    assert.equal(leadsWithCommand(text), false, text);
  }
});
