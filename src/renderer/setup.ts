// The guide the panel shows when ChatCLI is not installed: what to run, in
// this terminal, to get from an empty machine to a working agent.
import {t} from '../shared/i18n.ts';

export const RELEASES_URL = 'https://github.com/diillson/chatcli/releases/latest';
export const INSTALL_GUIDE_URL = 'https://chatcli.edilsonfreitas.com/start/installation';

const BREW = 'brew tap diillson/chatcli && brew install chatcli';
const GO = 'go install github.com/diillson/chatcli@latest';

/** Markdown for the guide; shell blocks get the panel's Insert and Run buttons. */
export function setupGuide(platform: string): string {
  // Homebrew covers macOS and Linux; elsewhere Go is the one-line install.
  const brew = platform !== 'win32';
  const lines = [t('setup.intro'), '', `**1. ${t('setup.install')}**`, ''];
  if (brew) {
    lines.push(t('setup.installBrew'), '', '```sh', BREW, '```', '', t('setup.installOr'));
  } else {
    lines.push(t('setup.installGo'));
  }
  lines.push('', '```sh', GO, '```', '', t('setup.installBinary', RELEASES_URL), '');
  lines.push(`**2. ${t('setup.configure')}**`, '', t('setup.configureBody', INSTALL_GUIDE_URL), '', '```sh', 'chatcli', '```', '');
  lines.push(t('setup.done'));
  return lines.join('\n');
}
