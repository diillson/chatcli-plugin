// The pieces of the repository that must agree with each other.
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {test} from 'node:test';

import {version} from '../src/version.ts';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the version is the same everywhere', () => {
  const pkg = JSON.parse(read('package.json')) as {version: string};
  assert.equal(version, pkg.version);
  // The release tool writes the heading as a link followed by the date; the
  // entries written by hand are the bare version.
  const escaped = pkg.version.replaceAll('.', '\\.');
  assert.match(read('CHANGELOG.md'), new RegExp(`^## (?:${escaped}|\\[${escaped}\\]\\(\\S+\\) \\(\\d{4}-\\d{2}-\\d{2}\\))$`, 'm'));
});

test('the documents exist in both languages and show the same screenshots', () => {
  const images = (text: string) => [...text.matchAll(/img\/(?:en|pt)\/([a-z-]+\.png)/g)].map((m) => m[1]);
  const en = read('docs/tutorial.md');
  const pt = read('docs/tutorial.pt.md');
  assert.ok(images(en).length > 5);
  assert.deepEqual(images(pt), images(en));
  for (const [locale, text] of [['en', en], ['pt', pt]] as const) {
    for (const image of images(text)) {
      assert.ok(existsSync(new URL(`../docs/img/${locale}/${image}`, import.meta.url)), `${locale}/${image}`);
    }
    assert.ok(!text.includes(`img/${locale === 'en' ? 'pt' : 'en'}/`), `${locale} tutorial points at the other language`);
  }
  // Every command and key documented in one README is documented in the other.
  const facts = (text: string) => [...new Set(text.match(/`(?:chatcli:[a-z-]+|(?:Cmd|Alt)\+Shift\+[A-Z])`/g))].sort();
  assert.deepEqual(facts(read('README_PT.md')), facts(read('README.md')));
});
