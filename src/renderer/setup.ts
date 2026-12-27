// The guide the panel shows when ChatCLI is not installed: what to run, in
// this terminal, to get from an empty machine to a working agent.
import {t} from '../shared/i18n.ts';

export const RELEASES_URL = 'https://github.com/diillson/chatcli/releases/latest';

const BREW = 'brew tap diillson/chatcli && brew install chatcli';
const GO = 'go install github.com/diillson/chatcli@latest';

/** Markdown of the other ways to install; shell blocks get the panel's Insert and Run buttons. */
export function setupGuide(platform: string): string {
  // Homebrew covers macOS and Linux; elsewhere Go is the one-line install.
  const brew = platform !== 'win32';
  const lines: string[] = [];
  if (brew) {
    lines.push(t('setup.installBrew'), '', '```sh', BREW, '```', '', t('setup.installOr'));
  } else {
    lines.push(t('setup.installGo'));
  }
  lines.push('', '```sh', GO, '```', '', t('setup.installBinary', RELEASES_URL), '', t('setup.done'));
  return lines.join('\n');
}
