import assert from 'node:assert/strict';
import {test} from 'node:test';

import {isShellLang, parseInline, parseMarkdown} from '../src/renderer/markdown.ts';

test('inline: code, strong, emphasis, links', () => {
  assert.deepEqual(parseInline('run `ls -la` **now** or *later*'), [
    {type: 'text', text: 'run '},
    {type: 'code', text: 'ls -la'},
    {type: 'text', text: ' '},
    {type: 'strong', children: [{type: 'text', text: 'now'}]},
    {type: 'text', text: ' or '},
    {type: 'em', children: [{type: 'text', text: 'later'}]}
  ]);
  assert.deepEqual(parseInline('[docs](https://chatcli.ai/x) end'), [
    {type: 'link', href: 'https://chatcli.ai/x', children: [{type: 'text', text: 'docs'}]},
    {type: 'text', text: ' end'}
  ]);
});

test('inline: unsafe link targets become plain text', () => {
  assert.deepEqual(parseInline('[click](javascript:alert(1))'), [{type: 'text', text: 'click'}, {type: 'text', text: ')'}]);
  assert.deepEqual(parseInline('[f](file:///etc/passwd)'), [{type: 'text', text: 'f'}]);
});

test('inline: snake_case, lone asterisks and globs are not emphasis', () => {
  assert.deepEqual(parseInline('set max_context_lines and my_var'), [{type: 'text', text: 'set max_context_lines and my_var'}]);
  assert.deepEqual(parseInline('2 * 3 * 4'), [{type: 'text', text: '2 * 3 * 4'}]);
  assert.deepEqual(parseInline('rm *.log'), [{type: 'text', text: 'rm *.log'}]);
});

test('inline: bare URLs link, trailing punctuation stays out', () => {
  assert.deepEqual(parseInline('see https://example.com/a?b=1.'), [
    {type: 'text', text: 'see '},
    {type: 'link', href: 'https://example.com/a?b=1', children: [{type: 'text', text: 'https://example.com/a?b=1'}]},
    {type: 'text', text: '.'}
  ]);
});

test('inline: double backticks and escapes', () => {
  assert.deepEqual(parseInline('`` a`b `` and \\*not em\\*'), [
    {type: 'code', text: 'a`b'},
    {type: 'text', text: ' and *not em*'}
  ]);
});

test('blocks: headings, paragraphs, rules, quotes', () => {
  const tree = parseMarkdown('# Title\n\nfirst line\nsecond line\n\n---\n\n> quoted\n> text');
  assert.deepEqual(tree.map((b) => b.type), ['heading', 'paragraph', 'rule', 'quote']);
  assert.deepEqual(tree[1], {type: 'paragraph', content: [{type: 'text', text: 'first line\nsecond line'}]});
});

test('blocks: fenced code keeps its text verbatim, language lowercased', () => {
  const tree = parseMarkdown('Run:\n\n```Bash\necho "**not bold**"\n  indented\n```\nafter');
  assert.deepEqual(tree[1], {type: 'code', lang: 'bash', text: 'echo "**not bold**"\n  indented'});
  assert.equal(tree[2].type, 'paragraph');
});

test('blocks: an unterminated fence (still streaming) is code to the end', () => {
  assert.deepEqual(parseMarkdown('```sh\nls -la\ncd /tmp'), [{type: 'code', lang: 'sh', text: 'ls -la\ncd /tmp'}]);
});

test('blocks: lists with nesting, numbering and loose items', () => {
  const tree = parseMarkdown('- a\n  - a1\n  - a2\n- b\n\n- c\n\n3. three\n4. four');
  assert.equal(tree.length, 2);
  const bullets = tree[0];
  assert.ok(bullets.type === 'list' && !bullets.ordered);
  assert.deepEqual(bullets.items.map((i) => i.indent), [0, 1, 1, 0, 0]);
  const numbers = tree[1];
  assert.ok(numbers.type === 'list' && numbers.ordered && numbers.start === 3);
});

test('blocks: tables', () => {
  const tree = parseMarkdown('| a | b |\n|---|---|\n| 1 | `x\\|y` |\n\ntext');
  const table = tree[0];
  assert.ok(table.type === 'table');
  assert.equal(table.header.length, 2);
  assert.deepEqual(table.rows[0][1], [{type: 'code', text: 'x|y'}]);
  assert.equal(tree[1].type, 'paragraph');
});

test('shell languages', () => {
  for (const lang of ['', 'sh', 'bash', 'zsh', 'shell', 'console']) {
    assert.ok(isShellLang(lang), lang);
  }
  for (const lang of ['python', 'go', 'json', 'diff']) {
    assert.ok(!isShellLang(lang), lang);
  }
});
