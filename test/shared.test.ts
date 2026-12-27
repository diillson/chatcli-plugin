import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

import {defaultConfig, resolveConfig} from '../src/shared/config.ts';
import {allCatalogs, messageKeys, resolveLocale, setLocale, t} from '../src/shared/i18n.ts';
import {parseShellMessage, unescapeShellText} from '../src/shared/protocol.ts';
import {version} from '../src/version.ts';

test('version matches package.json', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(version, pkg.version);
});

test('config: defaults for missing or malformed input', () => {
  assert.deepEqual(resolveConfig(undefined), defaultConfig);
  assert.deepEqual(resolveConfig('nope'), defaultConfig);
  assert.deepEqual(resolveConfig({binary: 42, panelWidth: 'wide', locale: 'fr', defaultMode: 'x'}), defaultConfig);
});

test('config: valid values are kept and bounded', () => {
  const cfg = resolveConfig({
    binary: ' /opt/bin/chatcli ',
    env: {LLM_PROVIDER: 'openai', 'bad key': 'x', N: 3},
    shellIntegration: false,
    nlPrefix: '?? ',
    panelWidth: 5000,
    defaultMode: 'chat',
    locale: 'pt',
    blockActions: false,
    maxContextLines: 1
  });
  assert.equal(cfg.binary, '/opt/bin/chatcli');
  assert.deepEqual(cfg.env, {LLM_PROVIDER: 'openai'});
  assert.equal(cfg.shellIntegration, false);
  assert.equal(cfg.nlPrefix, '?? ');
  assert.equal(cfg.panelWidth, 1200);
  assert.equal(cfg.defaultMode, 'chat');
  assert.equal(cfg.locale, 'pt');
  assert.equal(cfg.blockActions, false);
  assert.equal(cfg.maxContextLines, 20);
});

test('config: a prefix with control characters or too long is refused; empty disables', () => {
  assert.equal(resolveConfig({nlPrefix: '#\n'}).nlPrefix, defaultConfig.nlPrefix);
  assert.equal(resolveConfig({nlPrefix: '123456789'}).nlPrefix, defaultConfig.nlPrefix);
  assert.equal(resolveConfig({nlPrefix: ''}).nlPrefix, '');
});

test('i18n: both catalogs have every key and the same placeholders', () => {
  const placeholders = (s: string) => (s.match(/\{\d+\}/g) ?? []).sort().join(',');
  for (const key of messageKeys) {
    assert.ok(allCatalogs.pt[key], `pt is missing ${key}`);
    assert.equal(placeholders(allCatalogs.pt[key]), placeholders(allCatalogs.en[key]), key);
  }
  assert.deepEqual(Object.keys(allCatalogs.pt).sort(), [...messageKeys].sort());
});

test('i18n: locale resolution and formatting', () => {
  assert.equal(resolveLocale('auto', 'pt-BR'), 'pt');
  assert.equal(resolveLocale('auto', 'en-US'), 'en');
  assert.equal(resolveLocale('auto', undefined), 'en');
  assert.equal(resolveLocale('en', 'pt-BR'), 'en');
  setLocale('pt');
  assert.equal(t('block.exit', 127), 'saída 127');
  setLocale('en');
  assert.equal(t('block.exit', 127), 'exit 127');
});

test('protocol: shell text round trip', () => {
  assert.equal(unescapeShellText('a\\\\b'), 'a\\b');
  assert.equal(unescapeShellText('line1\\nline2\\r'), 'line1\nline2\r');
  assert.equal(unescapeShellText('\\e[31m\\a'), '\x1b[31m\x07');
  // An escaped backslash followed by a letter stays a letter.
  assert.equal(unescapeShellText('C:\\\\new'), 'C:\\new');
  assert.equal(unescapeShellText('50% \\x'), '50% \\x');
});

test('protocol: message parsing keeps semicolons in the payload', () => {
  assert.deepEqual(parseShellMessage('cmd;abc;echo a; echo b'), {kind: 'cmd', nonce: 'abc', payload: 'echo a; echo b'});
  assert.deepEqual(parseShellMessage('A;abc;'), {kind: 'A', nonce: 'abc', payload: ''});
  assert.deepEqual(parseShellMessage('A;abc'), {kind: 'A', nonce: 'abc', payload: ''});
  assert.equal(parseShellMessage('garbage'), null);
  assert.equal(parseShellMessage(';x'), null);
});

test('the setup guide offers an install that fits the platform, in both languages', async () => {
  const {setupGuide, RELEASES_URL} = await import('../src/renderer/setup.ts');
  const {parseMarkdown} = await import('../src/renderer/markdown.ts');
  const {setLocale} = await import('../src/shared/i18n.ts');
  for (const locale of ['en', 'pt'] as const) {
    setLocale(locale);
    const shell = (platform: string) =>
      parseMarkdown(setupGuide(platform)).flatMap((b) => (b.type === 'code' ? [b.text.trim()] : []));
    assert.deepEqual(shell('darwin'), [
      'brew tap diillson/chatcli && brew install chatcli',
      'go install github.com/diillson/chatcli@latest',
      'chatcli'
    ]);
    assert.deepEqual(shell('win32'), ['go install github.com/diillson/chatcli@latest', 'chatcli']);
    assert.ok(setupGuide('linux').includes(RELEASES_URL));
    assert.ok(!/\{\d\}/.test(setupGuide('linux')), 'no placeholder is left unfilled');
  }
  setLocale('en');
});
