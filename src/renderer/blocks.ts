// Command blocks: one per command run at an integrated shell prompt, built
// from the marks the shell hooks emit. This module knows nothing about xterm;
// positions are opaque markers supplied by the caller.

import {parseShellMessage, unescapeShellText} from '../shared/protocol.ts';
import type {ShellKind} from '../shared/protocol.ts';

export interface Marker {
  /** Buffer line the marker sits on; -1 once the line left the scrollback. */
  readonly line: number;
  readonly isDisposed: boolean;
  dispose(): void;
}

export interface Block {
  id: number;
  command: string;
  cwd: string;
  /** Line where the prompt of this command starts. */
  promptMarker: Marker;
  /** First line of the command's output. */
  outputMarker: Marker | null;
  /** Line right after the output. */
  endMarker: Marker | null;
  exitCode: number | null;
  startedAt: number;
  durationMs: number | null;
  state: 'prompt' | 'running' | 'done';
}

export interface TrackerEvents {
  mark: () => Marker | null;
  now?: () => number;
  onReady?: (shell: ShellKind, version: string) => void;
  onBlockStart?: (block: Block) => void;
  onBlockDone?: (block: Block) => void;
  onCwd?: (cwd: string) => void;
  onNaturalLanguage?: (text: string) => void;
}

const maxBlocks = 200;

export class BlockTracker {
  private readonly events: TrackerEvents;
  private nonce: string | null = null;
  /** Messages that arrived before the nonce was known. */
  private queue: string[] = [];
  private nextId = 1;
  private current: Block | null = null;
  private readonly done: Block[] = [];
  cwd = '';
  ready = false;

  constructor(events: TrackerEvents) {
    this.events = events;
  }

  /** The session's nonce; null means the session has no integration. */
  setNonce(nonce: string | null): void {
    if (nonce === null) {
      this.queue = [];
      return;
    }
    this.nonce = nonce;
    const queued = this.queue;
    this.queue = [];
    for (const data of queued) {
      this.handle(data);
    }
  }

  get blocks(): readonly Block[] {
    return this.done;
  }

  get running(): Block | null {
    return this.current?.state === 'running' ? this.current : null;
  }

  lastDone(): Block | null {
    for (let i = this.done.length - 1; i >= 0; i--) {
      if (!this.done[i].promptMarker.isDisposed) {
        return this.done[i];
      }
    }
    return null;
  }

  findBlock(id: number): Block | null {
    return this.done.find((b) => b.id === id) ?? null;
  }

  /** Feeds one OSC payload. Returns true when it was a well-formed message. */
  handle(data: string): boolean {
    const message = parseShellMessage(data);
    if (!message) {
      return false;
    }
    if (this.nonce === null) {
      if (this.queue.length < 64) {
        this.queue.push(data);
      }
      return true;
    }
    if (message.nonce !== this.nonce) {
      // Forged or stale: a program printed a sequence it cannot sign.
      return true;
    }
    const now = this.events.now ?? Date.now;
    switch (message.kind) {
      case 'init': {
        const [shell, version = ''] = message.payload.split(' ');
        if (shell === 'zsh' || shell === 'bash') {
          this.ready = true;
          this.events.onReady?.(shell, version);
        }
        break;
      }
      case 'cwd':
        this.cwd = unescapeShellText(message.payload);
        this.events.onCwd?.(this.cwd);
        break;
      case 'A': {
        // A prompt that never ran a command is replaced by the next one.
        if (this.current && this.current.state === 'prompt') {
          this.current.promptMarker.dispose();
        }
        const marker = this.events.mark();
        this.current = marker
          ? {
              id: this.nextId++,
              command: '',
              cwd: this.cwd,
              promptMarker: marker,
              outputMarker: null,
              endMarker: null,
              exitCode: null,
              startedAt: 0,
              durationMs: null,
              state: 'prompt'
            }
          : null;
        break;
      }
      case 'cmd':
        if (this.current && this.current.state === 'prompt') {
          this.current.command = unescapeShellText(message.payload);
        }
        break;
      case 'C':
        if (this.current && this.current.state === 'prompt') {
          this.current.outputMarker = this.events.mark();
          this.current.startedAt = now();
          this.current.state = 'running';
          this.events.onBlockStart?.(this.current);
        }
        break;
      case 'D': {
        const block = this.current;
        if (block && block.state === 'running') {
          const code = Number.parseInt(message.payload, 10);
          block.exitCode = Number.isFinite(code) ? code : null;
          block.endMarker = this.events.mark();
          block.durationMs = Math.max(0, now() - block.startedAt);
          block.state = 'done';
          this.current = null;
          this.done.push(block);
          while (this.done.length > maxBlocks) {
            const old = this.done.shift();
            old?.promptMarker.dispose();
            old?.outputMarker?.dispose();
            old?.endMarker?.dispose();
          }
          this.events.onBlockDone?.(block);
        }
        break;
      }
      case 'nl': {
        const text = unescapeShellText(message.payload).trim();
        if (text !== '') {
          this.events.onNaturalLanguage?.(text);
        }
        break;
      }
    }
    return true;
  }
}

/** Human-readable run time: 85ms, 1.4s, 2m05s. */
export function formatDuration(ms: number): string {
  if (ms < 1000) {
    return `${Math.round(ms)}ms`;
  }
  if (ms < 60000) {
    return `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0)}s`;
  }
  const minutes = Math.floor(ms / 60000);
  const seconds = Math.floor((ms % 60000) / 1000);
  if (minutes < 60) {
    return `${minutes}m${String(seconds).padStart(2, '0')}s`;
  }
  return `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}m`;
}

/** Keeps the tail of a long output, which is where errors are. */
export function tailLines(lines: string[], max: number): {text: string; omitted: number} {
  // Trailing blank lines carry nothing.
  let end = lines.length;
  while (end > 0 && lines[end - 1].trim() === '') {
    end--;
  }
  const kept = lines.slice(Math.max(0, end - max), end);
  return {text: kept.join('\n'), omitted: Math.max(0, end - max)};
}
