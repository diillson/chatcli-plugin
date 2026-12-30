// Editing a .env file without disturbing what is already there: a variable
// that exists is replaced where it stands, a new one goes at the end, and
// every other line (comments, blank lines, other variables) is kept as is.

/** How a value is written so that the reader gets it back byte for byte. */
export function quoteValue(value: string): string {
  if (/^[A-Za-z0-9_\-./:@+,%=]*$/.test(value)) {
    return value;
  }
  // Single quotes are literal; a value holding one needs double quotes.
  if (!value.includes("'")) {
    return `'${value}'`;
  }
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\$/g, '\\$')}"`;
}

const assignment = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/;

/** `remove` names variables whose lines are taken out. */
export function updateDotenv(text: string, values: Record<string, string>, remove: readonly string[] = []): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text === '' ? [] : text.replace(/\r?\n$/, '').split(/\r?\n/);
  const pending = new Map(Object.entries(values));
  const out: string[] = [];
  for (const line of lines) {
    const name = assignment.exec(line)?.[1];
    if (name !== undefined && values[name] === undefined && remove.includes(name)) {
      continue;
    }
    if (name !== undefined && values[name] !== undefined) {
      // A variable assigned twice keeps one line, the first.
      if (pending.has(name)) {
        out.push(`${name}=${quoteValue(values[name])}`);
        pending.delete(name);
      }
      continue;
    }
    out.push(line);
  }
  for (const [name, value] of pending) {
    out.push(`${name}=${quoteValue(value)}`);
  }
  return out.join(eol) + eol;
}

/**
 * The variables a .env file assigns, as its reader gets them. When a name is
 * assigned more than once the first wins, as it does for the reader.
 */
export function readDotenv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!match || match[1] in out) {
      continue;
    }
    const raw = match[2];
    let value: string;
    if (raw.startsWith("'")) {
      const end = raw.indexOf("'", 1);
      value = end < 0 ? raw.slice(1) : raw.slice(1, end);
    } else if (raw.startsWith('"')) {
      const body = /^"((?:[^"\\]|\\.)*)"/.exec(raw);
      value = (body ? body[1] : raw.slice(1)).replace(/\\(.)/g, (_m, c: string) => (c === 'n' ? '\n' : c === 'r' ? '\r' : c));
    } else {
      value = raw.replace(/\s+#.*$/, '').trim();
    }
    out[match[1]] = value;
  }
  return out;
}
