// Renders the Markdown tree as React elements. Text only ever becomes text
// nodes; links open in the system browser and only for http(s)/mailto.

import {t} from '../shared/i18n.ts';

import {isShellLang, parseMarkdown} from './markdown.ts';
import type {BlockNode, Inline, ListItem} from './markdown.ts';
import {R, h} from './react.ts';
import type {Child} from './react.ts';

export interface MarkdownActions {
  openLink(href: string): void;
  copy(text: string): void;
  insert(text: string): void;
  run(text: string): void;
}

function inline(nodes: Inline[], actions: MarkdownActions): Child[] {
  return nodes.map((node, index): Child => {
    switch (node.type) {
      case 'text':
        return node.text;
      case 'code':
        return h('code', {key: index}, node.text);
      case 'strong':
        return h('strong', {key: index}, ...inline(node.children, actions));
      case 'em':
        return h('em', {key: index}, ...inline(node.children, actions));
      case 'link':
        return h(
          'a',
          {
            key: index,
            title: node.href,
            onClick: (event: MouseEvent) => {
              event.preventDefault();
              actions.openLink(node.href);
            }
          },
          ...inline(node.children, actions)
        );
    }
  });
}

/** Turns the flat, indented item list into nested lists. */
function list(ordered: boolean, start: number, items: ListItem[], actions: MarkdownActions, key: number): Child {
  const children: Child[] = [];
  let i = 0;
  while (i < items.length) {
    const item = items[i];
    let j = i + 1;
    while (j < items.length && items[j].indent > item.indent) {
      j++;
    }
    const nested = items.slice(i + 1, j);
    children.push(
      h(
        'li',
        {key: i},
        ...inline(item.content, actions),
        nested.length > 0 ? list(ordered, 1, nested, actions, 0) : null
      )
    );
    i = j;
  }
  return h(ordered ? 'ol' : 'ul', {key, start: ordered && start !== 1 ? start : undefined}, ...children);
}

function CodeBlock(props: {lang: string; text: string; actions: MarkdownActions}) {
  const [copied, setCopied] = R().useState(false);
  const {lang, text, actions} = props;
  const shell = isShellLang(lang) && text.trim() !== '';
  return h(
    'div',
    {className: 'chatcli-code'},
    h(
      'div',
      {className: 'chatcli-code-head'},
      h('span', {className: 'chatcli-label'}, lang || 'shell'),
      h(
        'button',
        {
          type: 'button',
          onClick: () => {
            actions.copy(text);
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
          }
        },
        copied ? t('code.copied') : t('code.copy')
      ),
      shell ? h('button', {type: 'button', onClick: () => actions.insert(text.trim())}, t('code.insert')) : null,
      shell
        ? h('button', {type: 'button', className: 'chatcli-primary', onClick: () => actions.run(text.trim())}, t('code.run'))
        : null
    ),
    h('pre', null, text)
  );
}

function block(node: BlockNode, key: number, actions: MarkdownActions): Child {
  switch (node.type) {
    case 'heading':
      return h(`h${Math.min(4, node.level)}`, {key}, ...inline(node.content, actions));
    case 'paragraph':
      return h('p', {key}, ...inline(node.content, actions));
    case 'code':
      return h(CodeBlock as never, {key, lang: node.lang, text: node.text, actions});
    case 'list':
      return list(node.ordered, node.start, node.items, actions, key);
    case 'quote':
      return h('blockquote', {key}, ...inline(node.content, actions));
    case 'rule':
      return h('hr', {key});
    case 'table':
      return h(
        'table',
        {key},
        h('thead', null, h('tr', null, ...node.header.map((cell, i) => h('th', {key: i}, ...inline(cell, actions))))),
        h(
          'tbody',
          null,
          ...node.rows.map((row, r) => h('tr', {key: r}, ...row.map((cell, c) => h('td', {key: c}, ...inline(cell, actions)))))
        )
      );
  }
}

export function Markdown(props: {text: string; actions: MarkdownActions}) {
  const tree = R().useMemo(() => parseMarkdown(props.text), [props.text]);
  return h('div', {className: 'chatcli-md'}, ...tree.map((node, index) => block(node, index, props.actions)));
}
