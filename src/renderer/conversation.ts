// The conversation shown in the panel, as a pure function of the ACP
// session/update notifications the agent sends.

export interface ToolItem {
  kind: 'tool';
  id: number;
  toolCallId: string;
  title: string;
  toolKind: string;
  status: string;
  output: string;
  locations: string[];
}

export interface PlanEntry {
  content: string;
  status: string;
  priority: string;
}

export type Item =
  | {kind: 'user'; id: number; text: string; attachments: string[]; /** A description to write a command from. */ command?: boolean}
  | {kind: 'agent'; id: number; text: string}
  | {kind: 'thought'; id: number; text: string}
  | ToolItem
  | {kind: 'plan'; id: number; entries: PlanEntry[]}
  | {kind: 'notice'; id: number; text: string; tone: 'info' | 'error'};

export interface ModeInfo {
  id: string;
  name: string;
  description: string;
}

export interface CommandInfo {
  name: string;
  description: string;
  hint: string;
}

export interface Conversation {
  items: Item[];
  mode: string;
  modes: ModeInfo[];
  commands: CommandInfo[];
  nextId: number;
}

export function emptyConversation(): Conversation {
  return {items: [], mode: '', modes: [], commands: [], nextId: 1};
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

function contentText(content: unknown): string {
  if (isRecord(content) && content.type === 'text') {
    return str(content.text);
  }
  return '';
}

/** Text of a tool call's `content` array (ACP ToolCallContent). */
function toolOutput(content: unknown): string | null {
  if (!Array.isArray(content)) {
    return null;
  }
  const parts: string[] = [];
  for (const entry of content) {
    if (!isRecord(entry)) {
      continue;
    }
    if (entry.type === 'content') {
      parts.push(contentText(entry.content));
    } else if (entry.type === 'diff') {
      parts.push(`${str(entry.path)}\n${str(entry.newText)}`);
    }
  }
  return parts.filter((p) => p !== '').join('\n');
}

function locations(value: unknown): string[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  return value
    .filter(isRecord)
    .map((l) => (typeof l.line === 'number' ? `${str(l.path)}:${l.line}` : str(l.path)))
    .filter((l) => l !== '');
}

export function addItem(conv: Conversation, item: Item extends infer T ? (T extends Item ? Omit<T, 'id'> : never) : never): Conversation {
  return {...conv, items: [...conv.items, {...item, id: conv.nextId} as Item], nextId: conv.nextId + 1};
}

function appendText(conv: Conversation, kind: 'agent' | 'thought', text: string): Conversation {
  if (text === '') {
    return conv;
  }
  const last = conv.items[conv.items.length - 1];
  if (last && last.kind === kind) {
    const items = conv.items.slice(0, -1);
    items.push({...last, text: last.text + text});
    return {...conv, items};
  }
  return addItem(conv, {kind, text});
}

/** Applies one `update` object of a session/update notification. */
export function applyUpdate(conv: Conversation, update: unknown): Conversation {
  if (!isRecord(update)) {
    return conv;
  }
  switch (update.sessionUpdate) {
    case 'agent_message_chunk':
      return appendText(conv, 'agent', contentText(update.content));
    case 'agent_thought_chunk':
      return appendText(conv, 'thought', contentText(update.content));
    case 'user_message_chunk': {
      const text = contentText(update.content);
      return text === '' ? conv : addItem(conv, {kind: 'user', text, attachments: []});
    }
    case 'tool_call':
    case 'tool_call_update': {
      const toolCallId = str(update.toolCallId);
      if (toolCallId === '') {
        return conv;
      }
      const index = conv.items.findIndex((i) => i.kind === 'tool' && i.toolCallId === toolCallId);
      const output = toolOutput(update.content);
      const locs = locations(update.locations);
      if (index < 0) {
        return addItem(conv, {
          kind: 'tool',
          toolCallId,
          title: str(update.title) || toolCallId,
          toolKind: str(update.kind) || 'other',
          status: str(update.status) || 'pending',
          output: output ?? '',
          locations: locs ?? []
        });
      }
      const existing = conv.items[index] as ToolItem;
      const merged: ToolItem = {
        ...existing,
        title: str(update.title) || existing.title,
        toolKind: str(update.kind) || existing.toolKind,
        status: str(update.status) || existing.status,
        output: output ?? existing.output,
        locations: locs ?? existing.locations
      };
      const items = conv.items.slice();
      items[index] = merged;
      return {...conv, items};
    }
    case 'plan': {
      const entries: PlanEntry[] = Array.isArray(update.entries)
        ? update.entries.filter(isRecord).map((e) => ({
            content: str(e.content),
            status: str(e.status) || 'pending',
            priority: str(e.priority)
          }))
        : [];
      const index = conv.items.findIndex((i) => i.kind === 'plan');
      if (index < 0) {
        return addItem(conv, {kind: 'plan', entries});
      }
      const items = conv.items.slice();
      items[index] = {...items[index], kind: 'plan', entries} as Item;
      return {...conv, items};
    }
    case 'current_mode_update':
      return {...conv, mode: str(update.currentModeId) || conv.mode};
    case 'available_commands_update': {
      const commands: CommandInfo[] = Array.isArray(update.availableCommands)
        ? update.availableCommands.filter(isRecord).map((c) => ({
            name: str(c.name),
            description: str(c.description),
            hint: isRecord(c.input) ? str(c.input.hint) : ''
          }))
        : [];
      return {...conv, commands: commands.filter((c) => c.name !== '')};
    }
    default:
      return conv;
  }
}

/** Reads the `modes` object of a session/new or session/load result. */
export function applyModes(conv: Conversation, modes: unknown): Conversation {
  if (!isRecord(modes)) {
    return conv;
  }
  const available: ModeInfo[] = Array.isArray(modes.availableModes)
    ? modes.availableModes.filter(isRecord).map((m) => ({
        id: str(m.id),
        name: str(m.name) || str(m.id),
        description: str(m.description)
      }))
    : [];
  return {...conv, modes: available.filter((m) => m.id !== ''), mode: str(modes.currentModeId) || conv.mode};
}

/**
 * Pulls the shell command out of a model reply that was asked for exactly one
 * command: a fenced block wins, otherwise the text itself with any prompt
 * sign or backticks removed.
 */
export function extractCommand(reply: string): string {
  const fence = /```[^\n]*\n([\s\S]*?)```/.exec(reply);
  let text = (fence ? fence[1] : reply).trim();
  if (!fence) {
    const single = /^`([^`\n]+)`$/.exec(text);
    if (single) {
      text = single[1];
    }
  }
  return text
    .split('\n')
    .map((line) => line.replace(/^\s*[$❯➜]\s+/, ''))
    .join('\n')
    .trim();
}
