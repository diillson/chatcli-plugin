// Plugin settings, read from the `chatcli` key of Hyper's config. Every field
// is validated: a malformed value falls back to its default instead of
// breaking the terminal.

import {isModelName, isProviderId} from './providers.ts';

export type Mode = 'coder' | 'chat' | 'agent';

export interface PluginConfig {
  /** ChatCLI executable: a name looked up in PATH or an absolute path. */
  binary: string;
  /** Extra environment for the ChatCLI process. */
  env: Record<string, string>;
  /** Inject the shell hooks that mark command boundaries (zsh, bash). */
  shellIntegration: boolean;
  /** Prefix that turns a prompt line into a natural-language request; '' disables. */
  nlPrefix: string;
  /** Initial width of the side panel, in pixels. */
  panelWidth: number;
  /** Mode of a new conversation. */
  defaultMode: Mode;
  /** Interface language. */
  locale: 'auto' | 'en' | 'pt';
  /** Status chip and actions on each finished command. */
  blockActions: boolean;
  /** Most lines of a command's output sent as context. */
  maxContextLines: number;
  /** Update ChatCLI when a newer release exists; false only tells about it. */
  autoUpdate: boolean;
  /** Model provider ChatCLI answers with (`OPENAI`, `CLAUDEAI`, …); '' leaves ChatCLI's own choice. */
  provider: string;
  /** Model of that provider; '' leaves the provider's default. */
  model: string;
  /** Most tokens of an answer; 0 leaves the model's default. */
  maxTokens: number;
}

export const defaultConfig: PluginConfig = {
  binary: 'chatcli',
  env: {},
  shellIntegration: true,
  nlPrefix: '# ',
  panelWidth: 420,
  defaultMode: 'coder',
  locale: 'auto',
  blockActions: true,
  maxContextLines: 300,
  autoUpdate: true,
  provider: '',
  model: '',
  maxTokens: 0
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function resolveConfig(raw: unknown): PluginConfig {
  const cfg: PluginConfig = {...defaultConfig, env: {}};
  if (!isRecord(raw)) {
    return cfg;
  }
  if (typeof raw.binary === 'string' && raw.binary.trim() !== '') {
    cfg.binary = raw.binary.trim();
  }
  if (isRecord(raw.env)) {
    for (const [key, value] of Object.entries(raw.env)) {
      if (typeof value === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
        cfg.env[key] = value;
      }
    }
  }
  if (typeof raw.shellIntegration === 'boolean') {
    cfg.shellIntegration = raw.shellIntegration;
  }
  // The prefix travels through an environment variable into shell pattern
  // matches, so it is kept to short printable text.
  if (typeof raw.nlPrefix === 'string' && raw.nlPrefix.length <= 8 && /^[\x20-\x7e]*$/.test(raw.nlPrefix)) {
    cfg.nlPrefix = raw.nlPrefix;
  }
  if (typeof raw.panelWidth === 'number' && Number.isFinite(raw.panelWidth)) {
    cfg.panelWidth = clamp(Math.round(raw.panelWidth), 280, 1200);
  }
  if (raw.defaultMode === 'coder' || raw.defaultMode === 'chat' || raw.defaultMode === 'agent') {
    cfg.defaultMode = raw.defaultMode;
  }
  if (raw.locale === 'auto' || raw.locale === 'en' || raw.locale === 'pt') {
    cfg.locale = raw.locale;
  }
  if (typeof raw.blockActions === 'boolean') {
    cfg.blockActions = raw.blockActions;
  }
  if (typeof raw.autoUpdate === 'boolean') {
    cfg.autoUpdate = raw.autoUpdate;
  }
  if (typeof raw.maxContextLines === 'number' && Number.isFinite(raw.maxContextLines)) {
    cfg.maxContextLines = clamp(Math.round(raw.maxContextLines), 20, 5000);
  }
  // These end up in the file ChatCLI reads its variables from, so each is
  // kept to what such a value looks like.
  if (typeof raw.provider === 'string' && isProviderId(raw.provider.trim().toUpperCase())) {
    cfg.provider = raw.provider.trim().toUpperCase();
  }
  if (typeof raw.model === 'string' && isModelName(raw.model.trim())) {
    cfg.model = raw.model.trim();
  }
  if (typeof raw.maxTokens === 'number' && Number.isInteger(raw.maxTokens) && raw.maxTokens > 0) {
    cfg.maxTokens = Math.min(raw.maxTokens, 10_000_000);
  }
  return cfg;
}
