// The model providers ChatCLI knows, and what each one needs to work. The
// panel's setup uses it to ask for the right thing and to write the right
// variables; the names are the ones ChatCLI reads.

export interface ProviderField {
  /** Environment variable ChatCLI reads. */
  env: string;
  /** Shown as a password field and never echoed back. */
  secret: boolean;
  required: boolean;
  /** Example shown while the field is empty. */
  placeholder?: string;
}

export interface ProviderSpec {
  /** Value of LLM_PROVIDER. */
  id: string;
  label: string;
  /** Name `/auth login` takes, when the provider signs in with an account. */
  login?: string;
  fields: ProviderField[];
  /** Variables written as they are, with no question asked. */
  fixed?: Record<string, string>;
  /** Message key of a note about what else the provider needs. */
  note?: 'bedrock' | 'ollama' | 'devin' | 'stackspot' | 'copilot';
  /** Variable that names the model this provider answers with; absent when it has no choice of model. */
  modelEnv?: string;
  /** Variable that caps the tokens of an answer. */
  maxTokensEnv?: string;
}

const key = (env: string): ProviderField => ({env, secret: true, required: true});

/** The variables ChatCLI reads each provider's model and token limit from. */
const tuning: Record<string, {modelEnv?: string; maxTokensEnv?: string}> = {
  CLAUDEAI: {modelEnv: 'ANTHROPIC_MODEL', maxTokensEnv: 'ANTHROPIC_MAX_TOKENS'},
  OPENAI: {modelEnv: 'OPENAI_MODEL', maxTokensEnv: 'OPENAI_MAX_TOKENS'},
  GOOGLEAI: {modelEnv: 'GOOGLEAI_MODEL', maxTokensEnv: 'GOOGLEAI_MAX_TOKENS'},
  COPILOT: {modelEnv: 'COPILOT_MODEL', maxTokensEnv: 'COPILOT_MAX_TOKENS'},
  BEDROCK: {modelEnv: 'BEDROCK_MODEL', maxTokensEnv: 'BEDROCK_MAX_TOKENS'},
  XAI: {modelEnv: 'XAI_MODEL', maxTokensEnv: 'XAI_MAX_TOKENS'},
  OPENROUTER: {modelEnv: 'OPENROUTER_MODEL', maxTokensEnv: 'OPENROUTER_MAX_TOKENS'},
  NVIDIA: {modelEnv: 'NVIDIA_MODEL', maxTokensEnv: 'NVIDIA_MAX_TOKENS'},
  ZAI: {modelEnv: 'ZAI_MODEL', maxTokensEnv: 'ZAI_MAX_TOKENS'},
  MOONSHOT: {modelEnv: 'MOONSHOT_MODEL', maxTokensEnv: 'MOONSHOT_MAX_TOKENS'},
  MINIMAX: {modelEnv: 'MINIMAX_MODEL', maxTokensEnv: 'MINIMAX_MAX_TOKENS'},
  OLLAMA: {modelEnv: 'OLLAMA_MODEL', maxTokensEnv: 'OLLAMA_MAX_TOKENS'},
  STACKSPOT: {maxTokensEnv: 'STACKSPOT_MAX_TOKENS'},
  OPENAI_ASSISTANT: {modelEnv: 'OPENAI_ASSISTANT_MODEL'},
  DEVIN: {modelEnv: 'DEVIN_MODEL'},
};

const base: readonly ProviderSpec[] = [
  {id: 'CLAUDEAI', label: 'Anthropic (Claude)', login: 'anthropic', fields: [key('ANTHROPIC_API_KEY')]},
  {id: 'OPENAI', label: 'OpenAI', login: 'openai-codex', fields: [key('OPENAI_API_KEY')]},
  {id: 'GOOGLEAI', label: 'Google AI (Gemini)', fields: [key('GOOGLEAI_API_KEY')]},
  {
    id: 'COPILOT',
    label: 'GitHub Copilot',
    login: 'github-copilot',
    note: 'copilot',
    fields: [{env: 'GITHUB_COPILOT_TOKEN', secret: true, required: true}]
  },
  {
    id: 'BEDROCK',
    label: 'AWS Bedrock',
    note: 'bedrock',
    fields: [
      {env: 'BEDROCK_REGION', secret: false, required: false, placeholder: 'us-east-1'},
      {env: 'AWS_PROFILE', secret: false, required: false, placeholder: 'default'},
      {env: 'AWS_BEARER_TOKEN_BEDROCK', secret: true, required: false}
    ]
  },
  {id: 'XAI', label: 'xAI (Grok)', fields: [key('XAI_API_KEY')]},
  {id: 'OPENROUTER', label: 'OpenRouter', fields: [key('OPENROUTER_API_KEY')]},
  {id: 'NVIDIA', label: 'NVIDIA', fields: [key('NVIDIA_API_KEY')]},
  {id: 'ZAI', label: 'Z.AI (Zhipu)', fields: [key('ZAI_API_KEY')]},
  {id: 'MOONSHOT', label: 'Moonshot (Kimi)', fields: [key('MOONSHOT_API_KEY')]},
  {id: 'MINIMAX', label: 'MiniMax', fields: [key('MINIMAX_API_KEY')]},
  {
    id: 'OLLAMA',
    label: 'Ollama',
    note: 'ollama',
    fixed: {OLLAMA_ENABLED: 'true'},
    fields: [
      {env: 'OLLAMA_MODEL', secret: false, required: false, placeholder: 'llama3.3'},
      {env: 'OLLAMA_BASE_URL', secret: false, required: false, placeholder: 'http://localhost:11434'}
    ]
  },
  {
    id: 'STACKSPOT',
    label: 'StackSpot',
    note: 'stackspot',
    fields: [
      {env: 'CLIENT_ID', secret: false, required: true},
      {env: 'CLIENT_KEY', secret: true, required: true},
      {env: 'STACKSPOT_REALM', secret: false, required: false},
      {env: 'STACKSPOT_AGENT_ID', secret: false, required: false}
    ]
  },
  {id: 'OPENAI_ASSISTANT', label: 'OpenAI Assistants', fields: [key('OPENAI_API_KEY')]},
  {id: 'DEVIN', label: 'Devin CLI', note: 'devin', fields: []}
];

export const PROVIDERS: readonly ProviderSpec[] = base.map((spec) => ({...spec, ...tuning[spec.id]}));

export function findProvider(id: string): ProviderSpec | undefined {
  return PROVIDERS.find((p) => p.id === id);
}

/** A model name as it can be stored: one word, as providers write them. */
export function isModelName(value: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,199}$/.test(value);
}

/** A provider name as ChatCLI writes them, whether or not this list knows it. */
export function isProviderId(value: string): boolean {
  return /^[A-Z][A-Z0-9_]{0,63}$/.test(value);
}

export interface TuningChoice {
  /** '' leaves the provider as it is. */
  provider: string;
  /** '' leaves the model as it is. */
  model: string;
  /** 0 leaves the limit as it is. */
  maxTokens: number;
}

/**
 * The variables that make ChatCLI use a provider, a model and a token limit.
 * The model and the limit belong to a provider: the one named, or the one
 * already in use.
 */
export function tuningValues(choice: TuningChoice, activeProvider: string): {values: Record<string, string>; skipped: string[]} {
  const values: Record<string, string> = {};
  const skipped: string[] = [];
  if (choice.provider !== '') {
    values.LLM_PROVIDER = choice.provider;
  }
  const spec = findProvider(choice.provider !== '' ? choice.provider : activeProvider);
  if (choice.model !== '') {
    if (spec?.modelEnv) {
      values[spec.modelEnv] = choice.model;
    } else {
      skipped.push('model');
    }
  }
  if (choice.maxTokens > 0) {
    if (spec?.maxTokensEnv) {
      values[spec.maxTokensEnv] = String(choice.maxTokens);
    } else {
      skipped.push('maxTokens');
    }
  }
  return {values, skipped};
}
export interface ProviderChoice {
  ok: boolean;
  /** Variables to write, LLM_PROVIDER included. */
  values: Record<string, string>;
  /** Required variables left empty. */
  missing: string[];
  /** Variables whose value cannot be stored (a line break, a NUL). */
  invalid: string[];
}

/**
 * Turns what the user typed into the variables to store. With `login` the
 * credentials come from the account sign-in, so only the provider is written.
 * `stored` names the variables that already have a value where they are kept.
 */
export function providerChoice(spec: ProviderSpec, input: Record<string, string>, login: boolean, stored: readonly string[] = []): ProviderChoice {
  const values: Record<string, string> = {LLM_PROVIDER: spec.id, ...(spec.fixed ?? {})};
  const missing: string[] = [];
  const invalid: string[] = [];
  if (!(login && spec.login)) {
    for (const field of spec.fields) {
      const value = (input[field.env] ?? '').trim();
      if (value === '') {
        // Left empty, a variable that is already stored stays as it is.
        if (field.required && !stored.includes(field.env)) {
          missing.push(field.env);
        }
        continue;
      }
      if (/[\r\n\0]/.test(value)) {
        invalid.push(field.env);
        continue;
      }
      values[field.env] = value;
    }
  }
  return {ok: missing.length === 0 && invalid.length === 0, values, missing, invalid};
}

/**
 * Reads the provider list `chatcli -p /provider` prints (in English). Null
 * when the output is not that list: an empty list is only believed when
 * ChatCLI itself said so.
 */
export function parseProviderList(stdout: string): {active: string; available: string[]} | null {
  const plain = stdout.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
  const header = /Active provider:\s*([A-Z][A-Z0-9_]*)?\s*\.\s*Available:/.exec(plain);
  if (!header) {
    return null;
  }
  const active = header[1] ?? '';
  const available: string[] = [];
  for (const line of plain.slice(header.index + header[0].length).split(/\r?\n/)) {
    const match = /^\s*(?:→|->|\*)?\s*([A-Z][A-Z0-9_]*)\s*$/.exec(line);
    if (match && !available.includes(match[1])) {
      available.push(match[1]);
    }
  }
  return {active, available};
}

/** What ChatCLI says about the providers it can use: which is in use, with which model, and the models of each. */
export interface ModelCatalog {
  activeProvider: string;
  activeModel: string;
  models: Record<string, string[]>;
}

/** Reads ChatCLI's answer about providers and models, keeping what has the expected shape. */
export function parseModelCatalog(result: unknown): ModelCatalog | null {
  if (typeof result !== 'object' || result === null) {
    return null;
  }
  const raw = result as {active_provider?: unknown; active_model?: unknown; providers?: unknown};
  const models: Record<string, string[]> = {};
  if (Array.isArray(raw.providers)) {
    for (const entry of raw.providers) {
      const {name, models: list} = (entry ?? {}) as {name?: unknown; models?: unknown};
      if (typeof name === 'string' && Array.isArray(list)) {
        models[name.toUpperCase()] = list.filter((m): m is string => typeof m === 'string' && isModelName(m));
      }
    }
  }
  return {
    activeProvider: typeof raw.active_provider === 'string' ? raw.active_provider.toUpperCase() : '',
    activeModel: typeof raw.active_model === 'string' ? raw.active_model : '',
    models
  };
}
