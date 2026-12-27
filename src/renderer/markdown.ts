// A small Markdown parser for agent replies. It produces a tree that the view
// turns into React elements, so model output never reaches the DOM as HTML.
// It tolerates text that is still streaming (an open code fence, a half table).

export type Inline =
  | {type: 'text'; text: string}
  | {type: 'code'; text: string}
  | {type: 'strong'; children: Inline[]}
  | {type: 'em'; children: Inline[]}
  | {type: 'link'; href: string; children: Inline[]};

export interface ListItem {
  indent: number;
  content: Inline[];
}

export type BlockNode =
  | {type: 'heading'; level: number; content: Inline[]}
  | {type: 'paragraph'; content: Inline[]}
  | {type: 'code'; lang: string; text: string}
  | {type: 'list'; ordered: boolean; start: number; items: ListItem[]}
  | {type: 'quote'; content: Inline[]}
  | {type: 'rule'}
  | {type: 'table'; header: Inline[][]; rows: Inline[][][]};

const safeHref = /^(https?:\/\/|mailto:)/i;

export function parseInline(source: string): Inline[] {
  const out: Inline[] = [];
  let text = '';
  const flush = () => {
    if (text !== '') {
      out.push({type: 'text', text});
      text = '';
    }
  };
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === '\\' && i + 1 < source.length && /[\\`*_[\]()#+\-.!|>~]/.test(source[i + 1])) {
      text += source[i + 1];
      i += 2;
      continue;
    }
    if (ch === '`') {
      let ticks = 1;
      while (source[i + ticks] === '`') {
        ticks++;
      }
      const fence = '`'.repeat(ticks);
      const end = source.indexOf(fence, i + ticks);
      if (end > 0) {
        flush();
        out.push({type: 'code', text: source.slice(i + ticks, end).replace(/^ (.*) $/, '$1')});
        i = end + ticks;
        continue;
      }
    }
    if ((ch === '*' || ch === '_') && source[i + 1] === ch) {
      const end = source.indexOf(ch + ch, i + 2);
      if (end > i + 2) {
        flush();
        out.push({type: 'strong', children: parseInline(source.slice(i + 2, end))});
        i = end + 2;
        continue;
      }
    }
    if (ch === '*' || ch === '_') {
      // An underscore inside a word (snake_case) is not emphasis.
      const wordBefore = ch === '_' && i > 0 && /\w/.test(source[i - 1]);
      const next = source[i + 1];
      if (!wordBefore && next !== undefined && !/\s/.test(next)) {
        let end = source.indexOf(ch, i + 1);
        while (end > 0 && (source[end + 1] === ch || /\s/.test(source[end - 1]))) {
          end = source.indexOf(ch, end + 2);
        }
        const wordAfter = ch === '_' && end > 0 && end + 1 < source.length && /\w/.test(source[end + 1]);
        if (end > i + 1 && !wordAfter) {
          flush();
          out.push({type: 'em', children: parseInline(source.slice(i + 1, end))});
          i = end + 1;
          continue;
        }
      }
    }
    if (ch === '[') {
      const close = source.indexOf(']', i + 1);
      if (close > i && source[close + 1] === '(') {
        const end = source.indexOf(')', close + 2);
        if (end > 0) {
          const href = source.slice(close + 2, end).trim().split(/\s+/)[0] ?? '';
          const label = source.slice(i + 1, close);
          flush();
          if (safeHref.test(href)) {
            out.push({type: 'link', href, children: parseInline(label)});
          } else {
            out.push(...parseInline(label));
          }
          i = end + 1;
          continue;
        }
      }
    }
    if (ch === 'h' && /^https?:\/\/[^\s<>)\]]+/.test(source.slice(i)) && (i === 0 || /[\s(]/.test(source[i - 1]))) {
      const match = /^https?:\/\/[^\s<>)\]]+/.exec(source.slice(i));
      if (match) {
        const href = match[0].replace(/[.,;:!?]+$/, '');
        flush();
        out.push({type: 'link', href, children: [{type: 'text', text: href}]});
        i += href.length;
        continue;
      }
    }
    text += ch;
    i++;
  }
  flush();
  return out;
}

const fenceRe = /^\s{0,3}(```+|~~~+)\s*([^\s`]*)/;
const headingRe = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const bulletRe = /^(\s*)([-*+])\s+(.*)$/;
const orderedRe = /^(\s*)(\d{1,9})[.)]\s+(.*)$/;
const ruleRe = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const tableDividerRe = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

function tableCells(line: string): string[] {
  let body = line.trim();
  if (body.startsWith('|')) {
    body = body.slice(1);
  }
  if (body.endsWith('|') && !body.endsWith('\\|')) {
    body = body.slice(0, -1);
  }
  return body.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, '|'));
}

export function parseMarkdown(source: string): BlockNode[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const blocks: BlockNode[] = [];
  let i = 0;

  const startsBlock = (line: string): boolean =>
    fenceRe.test(line) || headingRe.test(line) || bulletRe.test(line) || orderedRe.test(line) || ruleRe.test(line) || /^\s{0,3}>/.test(line);

  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === '') {
      i++;
      continue;
    }

    const fence = fenceRe.exec(line);
    if (fence) {
      const marker = fence[1];
      const body: string[] = [];
      i++;
      while (i < lines.length && !(lines[i].trim().startsWith(marker) && lines[i].trim().replace(/[`~]/g, '') === '')) {
        body.push(lines[i]);
        i++;
      }
      i++; // the closing fence, or past the end while streaming
      blocks.push({type: 'code', lang: fence[2].toLowerCase(), text: body.join('\n')});
      continue;
    }

    if (ruleRe.test(line)) {
      blocks.push({type: 'rule'});
      i++;
      continue;
    }

    const heading = headingRe.exec(line);
    if (heading) {
      blocks.push({type: 'heading', level: heading[1].length, content: parseInline(heading[2])});
      i++;
      continue;
    }

    if (/^\s{0,3}>/.test(line)) {
      const body: string[] = [];
      while (i < lines.length && /^\s{0,3}>/.test(lines[i])) {
        body.push(lines[i].replace(/^\s{0,3}>\s?/, ''));
        i++;
      }
      blocks.push({type: 'quote', content: parseInline(body.join(' '))});
      continue;
    }

    const bullet = bulletRe.exec(line);
    const ordered = orderedRe.exec(line);
    if (bullet || ordered) {
      const isOrdered = !bullet;
      const items: ListItem[] = [];
      const start = ordered && isOrdered ? Number(ordered[2]) : 1;
      const firstIndent = (bullet ?? ordered)![1].length;
      // A top-level item of the other kind starts a new list.
      const belongs = (text: string): RegExpExecArray | null => {
        const b = bulletRe.exec(text);
        const o = orderedRe.exec(text);
        const match = b ?? o;
        if (!match) {
          return null;
        }
        return match[1].length > firstIndent || (b ? !isOrdered : isOrdered) ? match : null;
      };
      while (i < lines.length) {
        const match = belongs(lines[i]);
        if (match) {
          items.push({indent: Math.floor(match[1].replace(/\t/g, '    ').length / 2), content: parseInline(match[3])});
          i++;
          continue;
        }
        if (bulletRe.test(lines[i]) || orderedRe.test(lines[i])) {
          break;
        }
        // An indented line continues the item above it.
        if (lines[i].trim() !== '' && /^\s+/.test(lines[i]) && items.length > 0 && !fenceRe.test(lines[i])) {
          const last = items[items.length - 1];
          last.content = [...last.content, {type: 'text', text: ' '}, ...parseInline(lines[i].trim())];
          i++;
          continue;
        }
        // One blank line between items does not end the list.
        if (lines[i].trim() === '' && i + 1 < lines.length && belongs(lines[i + 1])) {
          i++;
          continue;
        }
        break;
      }
      const base = Math.min(...items.map((item) => item.indent));
      blocks.push({
        type: 'list',
        ordered: isOrdered,
        start,
        items: items.map((item) => ({...item, indent: item.indent - base}))
      });
      continue;
    }

    if (line.includes('|') && i + 1 < lines.length && tableDividerRe.test(lines[i + 1])) {
      const header = tableCells(line).map(parseInline);
      const rows: Inline[][][] = [];
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        rows.push(tableCells(lines[i]).map(parseInline));
        i++;
      }
      blocks.push({type: 'table', header, rows});
      continue;
    }

    const paragraph: string[] = [line.trim()];
    i++;
    while (i < lines.length && lines[i].trim() !== '' && !startsBlock(lines[i])) {
      if (lines[i].includes('|') && i + 1 < lines.length && tableDividerRe.test(lines[i + 1])) {
        break;
      }
      paragraph.push(lines[i].trim());
      i++;
    }
    blocks.push({type: 'paragraph', content: parseInline(paragraph.join('\n'))});
  }
  return blocks;
}

const shellLangs = new Set(['', 'sh', 'bash', 'zsh', 'shell', 'console', 'fish', 'terminal', 'shellscript']);

/** Whether a fenced block's language makes it a candidate to run in the terminal. */
export function isShellLang(lang: string): boolean {
  return shellLangs.has(lang.toLowerCase());
}
