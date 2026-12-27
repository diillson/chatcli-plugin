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
}

const key = (env: string): ProviderField => ({env, secret: true, required: true});

export const PROVIDERS: readonly ProviderSpec[] = [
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

export function findProvider(id: string): ProviderSpec | undefined {
  return PROVIDERS.find((p) => p.id === id);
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
 */
export function providerChoice(spec: ProviderSpec, input: Record<string, string>, login: boolean): ProviderChoice {
  const values: Record<string, string> = {LLM_PROVIDER: spec.id, ...(spec.fixed ?? {})};
  const missing: string[] = [];
  const invalid: string[] = [];
  if (!(login && spec.login)) {
    for (const field of spec.fields) {
      const value = (input[field.env] ?? '').trim();
      if (value === '') {
        if (field.required) {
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
