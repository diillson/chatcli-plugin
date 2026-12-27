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

export function updateDotenv(text: string, values: Record<string, string>): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text === '' ? [] : text.replace(/\r?\n$/, '').split(/\r?\n/);
  const pending = new Map(Object.entries(values));
  const out: string[] = [];
  for (const line of lines) {
    const name = assignment.exec(line)?.[1];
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
