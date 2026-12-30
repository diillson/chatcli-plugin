import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';

import {defaultConfig, resolveConfig} from '../src/shared/config.ts';
import {readDotenv, updateDotenv} from '../src/shared/dotenv.ts';
import {allCatalogs, chosenLocale, messageKeys, resolveLocale, setLocale, t} from '../src/shared/i18n.ts';
import {agentDotenv, agentExtensions, parseShellMessage, unescapeShellText} from '../src/shared/protocol.ts';
import {findProvider, isModelName, parseModelCatalog, providerChoice, tuningValues} from '../src/shared/providers.ts';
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
  // The terminal's own language setting comes before the system's.
  assert.equal(resolveLocale('auto', 'pt-BR', 'en'), 'en');
  assert.equal(resolveLocale('auto', 'en-US', 'pt'), 'pt');
  assert.equal(resolveLocale('pt', 'en-US', 'en'), 'pt');
  // "auto", a language with no catalog or no setting at all: the system decides.
  assert.equal(resolveLocale('auto', 'pt-BR', 'auto'), 'pt');
  assert.equal(resolveLocale('auto', 'pt-BR', 'toString'), 'pt');
  assert.equal(resolveLocale('auto', 'pt-BR', undefined), 'pt');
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
    assert.deepEqual(shell('darwin'), ['brew tap diillson/chatcli && brew install chatcli', 'go install github.com/diillson/chatcli@latest']);
    assert.deepEqual(shell('win32'), ['go install github.com/diillson/chatcli@latest']);
    assert.ok(setupGuide('linux').includes(RELEASES_URL));
    assert.ok(!/\{\d\}/.test(setupGuide('linux')), 'no placeholder is left unfilled');
  }
  setLocale('en');
});

test('providers: the fifteen ChatCLI knows, each with what it needs', async () => {
  const {PROVIDERS, findProvider, providerChoice} = await import('../src/shared/providers.ts');
  assert.equal(PROVIDERS.length, 15);
  assert.equal(new Set(PROVIDERS.map((p) => p.id)).size, 15);
  for (const p of PROVIDERS) {
    assert.match(p.id, /^[A-Z][A-Z0-9_]*$/);
    for (const f of p.fields) {
      assert.match(f.env, /^[A-Z][A-Z0-9_]*$/);
    }
  }
  assert.deepEqual(PROVIDERS.filter((p) => p.login).map((p) => p.login), ['anthropic', 'openai-codex', 'github-copilot']);

  const claude = findProvider('CLAUDEAI')!;
  // An account sign-in stores only the choice; a key is asked for otherwise.
  assert.deepEqual(providerChoice(claude, {ANTHROPIC_API_KEY: 'ignored'}, true), {ok: true, values: {LLM_PROVIDER: 'CLAUDEAI'}, missing: [], invalid: []});
  assert.deepEqual(providerChoice(claude, {}, false).missing, ['ANTHROPIC_API_KEY']);
  assert.deepEqual(providerChoice(claude, {ANTHROPIC_API_KEY: '  sk-1  '}, false).values, {LLM_PROVIDER: 'CLAUDEAI', ANTHROPIC_API_KEY: 'sk-1'});
  assert.deepEqual(providerChoice(claude, {ANTHROPIC_API_KEY: 'a\nb'}, false).invalid, ['ANTHROPIC_API_KEY']);
  // A provider without a sign-in ignores the flag.
  assert.equal(providerChoice(findProvider('XAI')!, {}, true).ok, false);
  assert.deepEqual(providerChoice(findProvider('OLLAMA')!, {OLLAMA_MODEL: 'llama3.3'}, false).values, {
    LLM_PROVIDER: 'OLLAMA',
    OLLAMA_ENABLED: 'true',
    OLLAMA_MODEL: 'llama3.3'
  });
  assert.deepEqual(providerChoice(findProvider('DEVIN')!, {}, false), {ok: true, values: {LLM_PROVIDER: 'DEVIN'}, missing: [], invalid: []});
  assert.equal(findProvider('NOPE'), undefined);
});

test('providers: the list ChatCLI prints is read with or without colors', async () => {
  const {parseProviderList} = await import('../src/shared/providers.ts');
  const out = 'Active provider: CLAUDEAI. Available:\n\x1b[36m→ CLAUDEAI\x1b[0m\n  OPENAI\n  OPENAI_ASSISTANT\nUse /provider <name> to switch (or just /provider for the list).\n';
  assert.deepEqual(parseProviderList(out), {active: 'CLAUDEAI', available: ['CLAUDEAI', 'OPENAI', 'OPENAI_ASSISTANT']});
  // No provider at all, said by ChatCLI itself.
  assert.deepEqual(parseProviderList('Active provider: . Available:\nUse /provider <name> to switch (or just /provider for the list).\n'), {
    active: '',
    available: []
  });
  // Anything else is not an answer: nothing is concluded from it.
  assert.equal(parseProviderList(''), null);
  assert.equal(parseProviderList('No LLM provider is configured.\n'), null);
  assert.equal(parseProviderList('OPENAI\nXAI\n'), null);
});

test('dotenv: a variable is replaced where it stands and everything else is kept', async () => {
  const {quoteValue, updateDotenv} = await import('../src/shared/dotenv.ts');
  const before = '# mine\nexport LLM_PROVIDER=OPENAI\n\nOTHER="keep me"\nLLM_PROVIDER=OLD\n';
  assert.equal(
    updateDotenv(before, {LLM_PROVIDER: 'CLAUDEAI', ANTHROPIC_API_KEY: 'sk-ant-1'}),
    '# mine\nLLM_PROVIDER=CLAUDEAI\n\nOTHER="keep me"\nANTHROPIC_API_KEY=sk-ant-1\n'
  );
  assert.equal(updateDotenv('', {A: '1'}), 'A=1\n');
  assert.equal(updateDotenv('A=0', {A: '1'}), 'A=1\n');
  assert.equal(updateDotenv('A=0\r\nB=2\r\n', {A: '1'}), 'A=1\r\nB=2\r\n');
  assert.equal(quoteValue('plain-KEY_1.2/x:y@z'), 'plain-KEY_1.2/x:y@z');
  assert.equal(quoteValue('has space #x $y'), "'has space #x $y'");
  assert.equal(quoteValue(`it's "$5"`), '"it\'s \\"\\$5\\""');
});

test('release: the file for each system, its checksum, and version order', async () => {
  const {checksumFor, isNewer, releaseAsset, tagFromLocation} = await import('../src/shared/release.ts');
  assert.equal(releaseAsset('darwin', 'arm64'), 'chatcli-darwin-arm64');
  assert.equal(releaseAsset('darwin', 'x64'), 'chatcli-darwin-amd64');
  assert.equal(releaseAsset('linux', 'x64'), 'chatcli-linux-amd64');
  assert.equal(releaseAsset('linux', 'arm64'), null);
  assert.equal(releaseAsset('win32', 'x64'), 'chatcli-windows-amd64.exe');
  assert.equal(releaseAsset('win32', 'arm64'), 'chatcli-windows-amd64.exe');
  assert.equal(releaseAsset('freebsd', 'x64'), null);
  const sums = `${'a'.repeat(64)}  chatcli-linux-amd64\n${'B'.repeat(64)} *chatcli-darwin-arm64\nnot a line\n`;
  assert.equal(checksumFor(sums, 'chatcli-linux-amd64'), 'a'.repeat(64));
  assert.equal(checksumFor(sums, 'chatcli-darwin-arm64'), 'b'.repeat(64));
  assert.equal(checksumFor(sums, 'chatcli-darwin'), null);
  assert.equal(tagFromLocation('https://github.com/diillson/chatcli/releases/tag/v1.248.0'), 'v1.248.0');
  assert.equal(tagFromLocation('https://github.com/diillson/chatcli/releases'), null);
  assert.equal(isNewer('v1.248.0', '1.247.9'), true);
  assert.equal(isNewer('1.248.0', 'v1.248.0'), false);
  assert.equal(isNewer('1.10.0', '1.9.9'), true);
  assert.equal(isNewer('1.248.0', 'dev'), false);
  assert.equal(isNewer('', '1.0.0'), false);
});

test('dotenv: a file is read the way its reader gets it, and named variables can be taken out', () => {
  const text = "# note\nA=1\nexport B='two words'\nC=\"q\\\"uote\" # tail\nD=plain # comment\nE=\nA=again\nnot a line\n";
  assert.deepEqual(readDotenv(text), {A: '1', B: 'two words', C: 'q"uote', D: 'plain', E: ''});
  // What is written is read back the same.
  for (const value of ['simple', 'two words', "it's", 'a"b$c\\d', '']) {
    assert.equal(readDotenv(updateDotenv('', {K: value})).K, value, value);
  }
  assert.equal(updateDotenv('A=1\n# keep\nB=2\nC=3\n', {C: '4'}, ['A', 'C', 'MISSING']), '# keep\nB=2\nC=4\n');
});

test('providers: the model and the token limit go to the variables of their provider', () => {
  assert.deepEqual(tuningValues({provider: 'OPENAI', model: 'gpt-x', maxTokens: 1000}, 'CLAUDEAI'), {
    values: {LLM_PROVIDER: 'OPENAI', OPENAI_MODEL: 'gpt-x', OPENAI_MAX_TOKENS: '1000'},
    skipped: []
  });
  // No provider named: the one in use.
  assert.deepEqual(tuningValues({provider: '', model: 'claude-x', maxTokens: 0}, 'CLAUDEAI'), {values: {ANTHROPIC_MODEL: 'claude-x'}, skipped: []});
  // Nothing to attach a model to, or a provider without that setting.
  assert.deepEqual(tuningValues({provider: '', model: 'm', maxTokens: 5}, ''), {values: {}, skipped: ['model', 'maxTokens']});
  assert.deepEqual(tuningValues({provider: 'STACKSPOT', model: 'm', maxTokens: 5}, ''), {values: {LLM_PROVIDER: 'STACKSPOT', STACKSPOT_MAX_TOKENS: '5'}, skipped: ['model']});
  assert.deepEqual(tuningValues({provider: 'NEWONE', model: '', maxTokens: 0}, ''), {values: {LLM_PROVIDER: 'NEWONE'}, skipped: []});

  assert.ok(isModelName('us.anthropic.claude-x-v1:0') && isModelName('org/model@2') && isModelName('llama3:8b'));
  assert.ok(!isModelName('two words') && !isModelName('') && !isModelName('a\nb') && !isModelName('-x'));
  // Every provider with a key field that is already stored may leave it empty.
  const openai = findProvider('OPENAI');
  assert.ok(openai);
  assert.deepEqual(providerChoice(openai, {}, false, ['OPENAI_API_KEY']), {ok: true, values: {LLM_PROVIDER: 'OPENAI'}, missing: [], invalid: []});
  assert.equal(providerChoice(openai, {}, false).ok, false);

  assert.deepEqual(parseModelCatalog({active_provider: 'openai', active_model: 'gpt-x', providers: [{name: 'OPENAI', models: ['gpt-x', 7, 'bad name']}, {name: 3}, null]}), {
    activeProvider: 'OPENAI',
    activeModel: 'gpt-x',
    models: {OPENAI: ['gpt-x']}
  });
  assert.equal(parseModelCatalog('nope'), null);
});

test('config: provider, model and token limit are kept only in the shape such values have', () => {
  const ok = resolveConfig({provider: ' openai ', model: ' gpt-x ', maxTokens: 4096});
  assert.deepEqual([ok.provider, ok.model, ok.maxTokens], ['OPENAI', 'gpt-x', 4096]);
  const bad = resolveConfig({provider: 'open ai\nX=1', model: 'a b', maxTokens: -3});
  assert.deepEqual([bad.provider, bad.model, bad.maxTokens], ['', '', 0]);
  const typed = resolveConfig({provider: 5, model: ['x'], maxTokens: '4096'});
  assert.deepEqual([typed.provider, typed.model, typed.maxTokens], ['', '', 0]);
  assert.equal(resolveConfig({maxTokens: 1.5}).maxTokens, 0);
});

test('protocol: the extensions and the variables file are read from what the agent says of itself', () => {
  assert.deepEqual(agentExtensions({agentCapabilities: {_meta: {chatcli: {complete: true, models: 'yes'}}}}), {complete: true, models: false});
  assert.deepEqual(agentExtensions({agentCapabilities: {}}), {complete: false, models: false});
  assert.deepEqual(agentExtensions(undefined), {complete: false, models: false});
  assert.deepEqual(agentDotenv({agentCapabilities: {_meta: {chatcli: {dotenv: {path: '/x/.env', origin: 'home', exists: true}}}}}), {path: '/x/.env', origin: 'home', exists: true});
  assert.equal(agentDotenv({agentCapabilities: {_meta: {chatcli: {dotenv: {path: 5}}}}}), undefined);
  assert.equal(agentDotenv({}), undefined);
  assert.equal(chosenLocale('auto', undefined), null);
  assert.equal(chosenLocale('auto', 'pt'), 'pt');
  assert.equal(chosenLocale('auto', 'xx'), null);
  assert.equal(chosenLocale('en', 'pt'), 'en');
});
