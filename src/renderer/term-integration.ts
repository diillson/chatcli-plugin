// Binds one xterm instance to a BlockTracker: listens for the shell marks,
// reads a command's output back from the buffer and draws the status chip and
// side bar of each finished command.

import type {IBufferLine, IDecoration, IDisposable, IMarker, Terminal} from '@xterm/xterm';

import {t} from '../shared/i18n.ts';
import {OSC_ID} from '../shared/protocol.ts';
import type {ShellKind} from '../shared/protocol.ts';

import {BlockTracker, formatDuration, tailLines} from './blocks.ts';
import type {Block} from './blocks.ts';

export interface BlockActions {
  explain(integration: TermIntegration, block: Block, intent: 'explain' | 'fix'): void;
  attach(integration: TermIntegration, block: Block): void;
  /** A command finished in this terminal. */
  finished(integration: TermIntegration, block: Block): void;
  copy(text: string): void;
  naturalLanguage(uid: string, text: string): void;
  enabled(): boolean;
  maxLines(): number;
}

export class TermIntegration {
  readonly uid: string;
  readonly xterm: Terminal;
  readonly tracker: BlockTracker;
  shell: ShellKind | '' = '';
  private readonly actions: BlockActions;
  private readonly disposables: IDisposable[] = [];
  private readonly decorations = new Map<number, IDecoration[]>();
  /** Column of the cursor when a command ended: above 0 means the output did not end in a newline. */
  private readonly endColumns = new Map<number, number>();

  constructor(uid: string, xterm: Terminal, actions: BlockActions) {
    this.uid = uid;
    this.xterm = xterm;
    this.actions = actions;
    this.tracker = new BlockTracker({
      mark: () => xterm.registerMarker(0) ?? null,
      onReady: (shell) => {
        this.shell = shell;
      },
      onBlockDone: (block) => {
        this.endColumns.set(block.id, xterm.buffer.active.cursorX);
        this.decorate(block);
        actions.finished(this, block);
      },
      onNaturalLanguage: (text) => actions.naturalLanguage(uid, text)
    });
    this.disposables.push(
      xterm.parser.registerOscHandler(OSC_ID, (data) => {
        this.tracker.handle(data);
        return true;
      })
    );
  }

  dispose(): void {
    for (const d of this.disposables) {
      d.dispose();
    }
    for (const list of this.decorations.values()) {
      list.forEach((d) => d.dispose());
    }
    this.decorations.clear();
  }

  /** Output of a finished command, read back from the scrollback. */
  output(block: Block): {text: string; omitted: number} {
    const start = block.outputMarker;
    const end = block.endMarker;
    if (!start || !end || start.isDisposed || end.isDisposed || start.line < 0 || end.line < start.line) {
      return {text: '', omitted: 0};
    }
    const buffer = this.xterm.buffer.normal;
    const last = (this.endColumns.get(block.id) ?? 0) > 0 ? end.line : end.line - 1;
    const lines: string[] = [];
    for (let y = start.line; y <= last; y++) {
      const line: IBufferLine | undefined = buffer.getLine(y);
      if (!line) {
        continue;
      }
      const text = line.translateToString(true);
      if (line.isWrapped && lines.length > 0) {
        lines[lines.length - 1] += text;
      } else {
        lines.push(text);
      }
    }
    return tailLines(lines, this.actions.maxLines());
  }

  /** A finished command as plain text for the agent: command, status, output. */
  describe(block: Block): string {
    const {text, omitted} = this.output(block);
    const parts = [`$ ${block.command}`];
    const facts = [`exit code: ${block.exitCode ?? 'unknown'}`];
    if (block.cwd) {
      facts.push(`directory: ${block.cwd}`);
    }
    if (block.durationMs !== null) {
      facts.push(`duration: ${formatDuration(block.durationMs)}`);
    }
    parts.push(`[${facts.join(', ')}]`);
    if (omitted > 0) {
      parts.push(`[first ${omitted} output lines omitted]`);
    }
    parts.push(text === '' ? '[no output]' : text);
    return parts.join('\n');
  }

  label(block: Block): string {
    const first = block.command.split('\n')[0].trim();
    return first.length > 40 ? first.slice(0, 39) + '…' : first || `#${block.id}`;
  }

  private decorate(block: Block): void {
    if (!this.actions.enabled() || block.promptMarker.isDisposed) {
      return;
    }
    const marker = block.promptMarker as unknown as IMarker;
    const failed = block.exitCode !== null && block.exitCode !== 0;
    const height = Math.max(1, (block.endMarker?.line ?? marker.line + 1) - marker.line);
    const created: IDecoration[] = [];

    const bar = this.xterm.registerDecoration({marker, anchor: 'left', x: 0, width: 1, height, layer: 'bottom'});
    if (bar) {
      bar.onRender((element) => {
        if (element.dataset.chatcli) {
          return;
        }
        element.dataset.chatcli = '1';
        element.classList.add('chatcli-bar', failed ? 'chatcli-fail' : 'chatcli-ok');
      });
      created.push(bar);
    }

    const chip = this.xterm.registerDecoration({marker, anchor: 'right', x: 0, width: 1, height: 1, layer: 'top'});
    if (chip) {
      chip.onRender((element) => {
        // xterm leaves a right-anchored decoration at offset 0 unpositioned,
        // and resets the style on every render.
        element.style.left = 'auto';
        element.style.right = '0px';
        if (element.dataset.chatcli) {
          return;
        }
        element.dataset.chatcli = '1';
        element.classList.add('chatcli-chip-host');
        element.appendChild(this.chip(block, failed));
      });
      created.push(chip);
    }
    if (created.length > 0) {
      this.decorations.set(block.id, created);
      marker.onDispose(() => {
        this.decorations.delete(block.id);
        this.endColumns.delete(block.id);
      });
    }
  }

  private chip(block: Block, failed: boolean): HTMLElement {
    const chip = document.createElement('div');
    chip.className = `chatcli-chip ${failed ? 'chatcli-fail' : 'chatcli-ok'}`;

    const actions = document.createElement('span');
    actions.className = 'chatcli-chip-actions';
    const button = (label: string, run: () => void) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.textContent = label;
      // Keep the terminal's focus and selection.
      el.addEventListener('mousedown', (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      el.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        run();
      });
      actions.appendChild(el);
    };
    button(t('block.explain'), () => this.actions.explain(this, block, 'explain'));
    if (failed) {
      button(t('block.fix'), () => this.actions.explain(this, block, 'fix'));
    }
    button(t('block.attach'), () => this.actions.attach(this, block));
    button(t('block.copy'), () => this.actions.copy(this.output(block).text));
    chip.appendChild(actions);

    const status = document.createElement('span');
    status.className = 'chatcli-chip-status';
    const duration = block.durationMs !== null ? ` · ${formatDuration(block.durationMs)}` : '';
    status.textContent = failed ? `✗ ${t('block.exit', block.exitCode ?? '?')}${duration}` : `✓${duration}`;
    chip.appendChild(status);
    return chip;
  }
}
