// Agent Client Protocol over a child process: newline-delimited JSON-RPC 2.0
// on the child's stdin/stdout. This is the client half; ChatCLI (`chatcli acp`)
// is the agent.

import type {ChildProcess} from 'node:child_process';
import {EventEmitter} from 'node:events';

export interface RpcError {
  code: number;
  message: string;
}

type Callback = (error: RpcError | null, result: unknown) => void;

const stderrLinesKept = 20;

/**
 * Events:
 *  - `notification` (method, params): a notification from the agent
 *  - `request` (id, method, params): a request from the agent; answer with respond()/respondError()
 *  - `exit` (code, signal, stderrTail)
 */
export class AcpClient extends EventEmitter {
  private readonly child: ChildProcess;
  private nextId = 1;
  private readonly pending = new Map<number, Callback>();
  private buffer = '';
  private stderrBuffer = '';
  private readonly stderrTail: string[] = [];
  private closed = false;

  constructor(child: ChildProcess) {
    super();
    this.child = child;
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => this.onStdout(chunk));
    child.stderr?.setEncoding('utf8');
    child.stderr?.on('data', (chunk: string) => this.onStderr(chunk));
    // A write to a dead child surfaces here; the exit handler reports it.
    child.stdin?.on('error', () => {});
    child.on('error', (err) => this.finish(null, null, err.message));
    child.on('exit', (code, signal) => this.finish(code, signal));
  }

  get isClosed(): boolean {
    return this.closed;
  }

  /**
   * Sends a request. The callback runs synchronously while the agent's output
   * is parsed, so a caller that relays messages keeps them in wire order: a
   * response is never overtaken by the notification that follows it.
   */
  call(method: string, params: unknown, callback: Callback): void {
    if (this.closed) {
      callback({code: -32000, message: 'agent is not running'}, undefined);
      return;
    }
    const id = this.nextId++;
    this.pending.set(id, callback);
    this.write({jsonrpc: '2.0', id, method, params});
  }

  request(method: string, params: unknown): Promise<unknown> {
    return new Promise((resolve, reject) => {
      this.call(method, params, (error, result) => (error ? reject(error) : resolve(result)));
    });
  }

  notify(method: string, params: unknown): void {
    if (!this.closed) {
      this.write({jsonrpc: '2.0', method, params});
    }
  }

  respond(id: unknown, result: unknown): void {
    if (!this.closed) {
      this.write({jsonrpc: '2.0', id, result});
    }
  }

  respondError(id: unknown, error: RpcError): void {
    if (!this.closed) {
      this.write({jsonrpc: '2.0', id, error});
    }
  }

  /** Stops the agent: closing stdin ends its serve loop; a kill follows. */
  close(): void {
    if (this.closed) {
      return;
    }
    try {
      this.child.stdin?.end();
    } catch {
      // already gone
    }
    const timer = setTimeout(() => {
      if (!this.closed) {
        this.child.kill('SIGKILL');
      }
    }, 2000);
    timer.unref?.();
    this.child.kill('SIGTERM');
  }

  private write(message: unknown): void {
    try {
      this.child.stdin?.write(JSON.stringify(message) + '\n');
    } catch {
      // The exit handler rejects whatever was pending.
    }
  }

  private onStdout(chunk: string): void {
    this.buffer += chunk;
    let newline = this.buffer.indexOf('\n');
    while (newline >= 0) {
      const line = this.buffer.slice(0, newline).trim();
      this.buffer = this.buffer.slice(newline + 1);
      if (line !== '') {
        this.onLine(line);
      }
      newline = this.buffer.indexOf('\n');
    }
  }

  private onLine(line: string): void {
    let message: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(line);
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        return;
      }
      message = parsed as Record<string, unknown>;
    } catch {
      // Not protocol: a stray line printed by the agent's environment.
      return;
    }
    const hasId = message.id !== undefined && message.id !== null;
    if (typeof message.method === 'string') {
      if (hasId) {
        this.emit('request', message.id, message.method, message.params);
      } else {
        this.emit('notification', message.method, message.params);
      }
      return;
    }
    if (hasId && typeof message.id === 'number') {
      const waiter = this.pending.get(message.id);
      if (!waiter) {
        return;
      }
      this.pending.delete(message.id);
      if (message.error !== undefined && message.error !== null) {
        const err = message.error as Partial<RpcError>;
        waiter({code: Number(err.code ?? -32603), message: String(err.message ?? 'unknown error')}, undefined);
      } else {
        waiter(null, message.result);
      }
    }
  }

  private onStderr(chunk: string): void {
    this.stderrBuffer += chunk;
    const lines = this.stderrBuffer.split('\n');
    this.stderrBuffer = lines.pop() ?? '';
    for (const line of lines) {
      if (line.trim() !== '') {
        this.stderrTail.push(line);
      }
    }
    while (this.stderrTail.length > stderrLinesKept) {
      this.stderrTail.shift();
    }
  }

  private finish(code: number | null, signal: NodeJS.Signals | null, spawnError?: string): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    const tail = spawnError ?? this.stderrTail.join('\n');
    const waiters = [...this.pending.values()];
    this.pending.clear();
    // The exit is announced first: whoever listens learns that the agent is
    // gone before the requests it left unanswered fail.
    this.emit('exit', code, signal, tail);
    for (const waiter of waiters) {
      waiter({code: -32000, message: 'agent exited'}, undefined);
    }
  }
}
