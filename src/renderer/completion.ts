// What the message box offers while a command is being typed: the commands
// themselves, and what comes after one (subcommands, flags, arguments).
//
// A ChatCLI that completes over ACP answers for the whole line. An older one
// only sent, with each command, a hint of what may follow it: that hint
// completes the first word after the command and nothing else.

import type {CommandInfo, ModeInfo} from './conversation.ts';

export interface Suggestion {
  /** What is written in place of the word being typed. */
  text: string;
  description: string;
}

export interface Completion {
  /** The end of the line that a chosen suggestion replaces; may be empty. */
  word: string;
  items: Suggestion[];
}

export const noCompletion: Completion = {word: '', items: []};

const maxItems = 50;

/** The commands and modes whose name starts with what was typed after the slash. */
export function rootSuggestions(line: string, commands: CommandInfo[], modes: ModeInfo[]): Completion {
  if (!/^\/[^\s]*$/.test(line)) {
    return noCompletion;
  }
  const typed = line.slice(1).toLowerCase();
  const seen = new Set<string>();
  const items: Suggestion[] = [];
  const all = [...modes.map((m) => ({name: m.id, description: m.description})), ...commands];
  for (const entry of all) {
    if (seen.has(entry.name) || !entry.name.toLowerCase().startsWith(typed)) {
      continue;
    }
    seen.add(entry.name);
    items.push({text: `/${entry.name}`, description: entry.description});
  }
  return {word: line, items: items.slice(0, maxItems)};
}

/**
 * The words a hint lists: `new | save | load | …` gives `new`, `save`, `load`.
 * A hint that is a sentence about the argument (`optional task to run right
 * away`) lists nothing.
 */
export function hintWords(hint: string): string[] {
  const parts = hint.split('|').map((part) => part.trim());
  const words = parts.filter((part) => part !== '' && part !== '…' && part !== '...' && !/\s/.test(part));
  // One word alone may be a placeholder (`arguments`) as easily as a value.
  return parts.length > 1 ? words : [];
}

/** The first word after a command, from the hint an older ChatCLI sends with it. */
export function hintSuggestions(line: string, commands: CommandInfo[]): Completion {
  const match = /^\/([^\s]+)\s+([^\s]*)$/.exec(line);
  if (!match) {
    return noCompletion;
  }
  const command = commands.find((c) => c.name === match[1]);
  if (!command) {
    return noCompletion;
  }
  const typed = match[2].toLowerCase();
  const items = hintWords(command.hint)
    .filter((word) => word.toLowerCase().startsWith(typed))
    .map((word) => ({text: word, description: ''}));
  return {word: match[2], items};
}

/** Whether a line is worth asking ChatCLI about: a command, or a word that starts with `@`. */
export function wantsCompletion(line: string): boolean {
  if (line.startsWith('/')) {
    return true;
  }
  return /(^|\s)@[^\s]*$/.test(line) || /(^|\s)@(file|command)\s[^\n]*$/.test(line);
}

/** What ChatCLI answered, kept to what the panel can show. */
export function parseCompletion(result: unknown): Completion {
  if (typeof result !== 'object' || result === null) {
    return noCompletion;
  }
  const {word, items} = result as {word?: unknown; items?: unknown};
  if (!Array.isArray(items)) {
    return noCompletion;
  }
  const out: Suggestion[] = [];
  for (const item of items) {
    if (typeof item !== 'object' || item === null) {
      continue;
    }
    const {text, description} = item as {text?: unknown; description?: unknown};
    if (typeof text === 'string' && text !== '') {
      out.push({text, description: typeof description === 'string' ? description : ''});
    }
  }
  return {word: typeof word === 'string' ? word : '', items: out.slice(0, maxItems)};
}

/**
 * The line with the word being typed replaced by a suggestion. A space
 * follows, ready for the next word, unless the suggestion is something to
 * keep typing after: a directory, or a flag that takes its value after `=`.
 */
export function applySuggestion(line: string, word: string, text: string): string {
  const base = word !== '' && line.endsWith(word) ? line.slice(0, line.length - word.length) : line;
  const open = /[/\\=]$/.test(text);
  return `${base}${text}${open ? '' : ' '}`;
}

/** Whether a suggestion is exactly what is already typed, so that Enter sends instead of completing. */
export function isTyped(completion: Completion, index: number): boolean {
  const item = completion.items[index];
  return item !== undefined && item.text === completion.word;
}

/**
 * An answer given for an earlier line, kept to what still fits now that more
 * of the same word was typed. It fills the moment before the next answer
 * arrives, so that the list does not blink at every key.
 */
export function narrow(line: string, completion: Completion, now: string): Completion {
  if (!line.endsWith(completion.word)) {
    return noCompletion;
  }
  const base = line.slice(0, line.length - completion.word.length);
  if (!now.startsWith(base)) {
    return noCompletion;
  }
  const word = now.slice(base.length);
  if (/\s/.test(word)) {
    return noCompletion;
  }
  const typed = word.toLowerCase();
  return {word, items: completion.items.filter((item) => item.text.toLowerCase().startsWith(typed))};
}

/**
 * Whether a message is a command ChatCLI runs by itself, a slash command or
 * `@command`: ChatCLI recognizes one only at the very start of what it
 * receives, so the terminal's context is not sent ahead of it.
 */
export function leadsWithCommand(text: string): boolean {
  return text.startsWith('/') || /^@command(\s|$)/.test(text);
}
