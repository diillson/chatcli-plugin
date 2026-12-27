#!/usr/bin/env node
// Registers this checkout as a local Hyper plugin (or removes it):
//
//   node scripts/link.mjs [--config-dir <dir>] [--remove]
//
// It links <config>/plugins/local/chatcli-plugin to the checkout and adds the
// name to "localPlugins" in <config>/hyper.json. Nothing else in the config is
// touched; the file keeps its indentation.

import {existsSync, lstatSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const name = 'chatcli-plugin';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const remove = args.includes('--remove');
const dirFlag = args.indexOf('--config-dir');

function defaultConfigDir() {
  if (process.env.XDG_CONFIG_HOME) {
    return join(process.env.XDG_CONFIG_HOME, 'Hyper');
  }
  if (process.platform === 'win32') {
    return join(process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'), 'Hyper');
  }
  return join(homedir(), '.config', 'Hyper');
}

const configDir = dirFlag >= 0 && args[dirFlag + 1] ? resolve(args[dirFlag + 1]) : defaultConfigDir();
const configPath = join(configDir, 'hyper.json');
const linkPath = join(configDir, 'plugins', 'local', name);

if (!existsSync(configPath)) {
  console.error(`No Hyper config at ${configPath}.`);
  console.error('Open Hyper 4 once so that it creates (or migrates) its config, then run this again.');
  process.exit(1);
}
if (!remove && !existsSync(join(root, 'dist', 'index.cjs'))) {
  console.error('dist/index.cjs is missing: run "npm run build" first.');
  process.exit(1);
}

const raw = readFileSync(configPath, 'utf8');
let config;
try {
  config = JSON.parse(raw);
} catch (err) {
  console.error(`${configPath} is not valid JSON: ${err.message}`);
  process.exit(1);
}
const indent = /^(\s+)"/m.exec(raw)?.[1] ?? '  ';
const current = Array.isArray(config.localPlugins) ? config.localPlugins : [];
const wanted = remove ? current.filter((p) => p !== name) : current.includes(name) ? current : [...current, name];

function isLink(path) {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
}

if (remove) {
  if (isLink(linkPath)) {
    rmSync(linkPath);
  }
} else {
  mkdirSync(dirname(linkPath), {recursive: true});
  if (isLink(linkPath)) {
    rmSync(linkPath);
  } else if (existsSync(linkPath)) {
    console.error(`${linkPath} exists and is not a link; remove it first.`);
    process.exit(1);
  }
  symlinkSync(root, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
}

if (wanted.length !== current.length || !Array.isArray(config.localPlugins)) {
  config.localPlugins = wanted;
  writeFileSync(configPath, JSON.stringify(config, null, indent) + (raw.endsWith('\n') ? '\n' : ''));
}

console.log(remove ? `Removed ${name} from ${configPath}` : `Linked ${linkPath} -> ${root}`);
console.log('Restart Hyper to apply.');
