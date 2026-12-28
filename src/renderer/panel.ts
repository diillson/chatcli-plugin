// Everything the plugin draws outside the terminal grid: the side panel, the
// floating button, the progress toast and the description box.

import type * as ReactNS from 'react';

import {t} from '../shared/i18n.ts';

import {PROVIDERS, findProvider} from '../shared/providers.ts';

import {controller, setupErrorText, statusText} from './controller.ts';
import {setupGuide} from './setup.ts';
import type {PermissionPrompt, State} from './controller.ts';
import type {CommandInfo, Item, ModeInfo} from './conversation.ts';
import {Markdown} from './markdown-view.ts';
import type {MarkdownActions} from './markdown-view.ts';
import {R, h} from './react.ts';
import type {Child} from './react.ts';

function useControllerState(): State {
  return R().useSyncExternalStore(controller.subscribe, controller.getState);
}

function ItemView(props: {item: Item; actions: MarkdownActions}): ReactNS.ReactElement | null {
  const {item, actions} = props;
  switch (item.kind) {
    case 'user':
      return h(
        'div',
        {className: 'chatcli-item chatcli-user'},
        item.text,
        item.command || item.attachments.length > 0
          ? h(
              'div',
              {className: 'chatcli-user-attachments'},
              item.command ? h('span', {key: 'command', className: 'chatcli-tag'}, t('nl.title')) : null,
              ...item.attachments.map((label, i) => h('span', {key: i, className: 'chatcli-tag'}, `$ ${label}`))
            )
          : null
      );
    case 'agent':
      return h('div', {className: 'chatcli-item'}, h(Markdown as never, {text: item.text, actions}));
    case 'thought':
      return h(
        'details',
        {className: 'chatcli-item chatcli-fold'},
        h('summary', null, h('span', {className: 'chatcli-fold-title'}, t('panel.thinking'))),
        h('div', {className: 'chatcli-fold-body'}, item.text)
      );
    case 'tool': {
      const known = ['pending', 'in_progress', 'completed', 'failed'].includes(item.status);
      const label = known ? t(`tool.${item.status}` as 'tool.pending') : item.status;
      const body = [item.locations.join('\n'), item.output].filter((s) => s !== '').join('\n\n');
      return h(
        'details',
        {className: 'chatcli-item chatcli-fold'},
        h(
          'summary',
          null,
          h('span', {className: 'chatcli-fold-title', title: item.title}, item.title),
          h('span', {className: `chatcli-tool-status chatcli-tool-${known ? item.status : 'pending'}`}, label)
        ),
        body !== '' ? h('div', {className: 'chatcli-fold-body'}, body) : null
      );
    }
    case 'plan':
      return h(
        'div',
        {className: 'chatcli-item chatcli-plan'},
        h('span', {className: 'chatcli-label'}, t('panel.plan')),
        h(
          'ul',
          null,
          ...item.entries.map((entry, i) =>
            h(
              'li',
              {
                key: i,
                className: entry.status === 'completed' ? 'chatcli-done' : entry.status === 'in_progress' ? 'chatcli-doing' : ''
              },
              h('span', null, entry.status === 'completed' ? '✓' : entry.status === 'in_progress' ? '●' : '○'),
              h('span', null, entry.content)
            )
          )
        )
      );
    case 'notice':
      return h('div', {className: `chatcli-item chatcli-notice ${item.tone === 'error' ? 'chatcli-error' : ''}`}, item.text);
  }
}

function PermissionCard(props: {prompt: PermissionPrompt}) {
  const {prompt} = props;
  return h(
    'div',
    {className: 'chatcli-perm'},
    h('span', {className: 'chatcli-label'}, t('perm.title')),
    h('div', {className: 'chatcli-perm-title'}, prompt.title),
    prompt.detail !== '' ? h('div', {className: 'chatcli-perm-detail'}, prompt.detail) : null,
    h(
      'div',
      {className: 'chatcli-perm-actions'},
      ...prompt.options.map((option) =>
        h(
          'button',
          {
            key: option.optionId,
            type: 'button',
            className: `chatcli-btn ${option.kind.startsWith('allow') ? 'chatcli-allow' : 'chatcli-reject'}`,
            onClick: () => controller.replyPermission(option.optionId)
          },
          option.name
        )
      ),
      h('button', {type: 'button', className: 'chatcli-btn', onClick: () => controller.replyPermission(null)}, t('perm.cancel'))
    )
  );
}

interface Suggestion {
  name: string;
  description: string;
}

function suggestions(text: string, commands: CommandInfo[], modes: ModeInfo[]): Suggestion[] {
  if (!/^\/[^\s]*$/.test(text)) {
    return [];
  }
  const typed = text.slice(1).toLowerCase();
  const all: Suggestion[] = [
    ...modes.map((m) => ({name: m.id, description: m.description})),
    ...commands.map((c) => ({name: c.name, description: c.description}))
  ];
  const seen = new Set<string>();
  return all
    .filter((s) => {
      if (seen.has(s.name) || !s.name.toLowerCase().startsWith(typed)) {
        return false;
      }
      seen.add(s.name);
      return true;
    })
    .slice(0, 40);
}

function Composer(props: {state: State}) {
  const {state} = props;
  const react = R();
  const [text, setText] = react.useState('');
  const [selected, setSelected] = react.useState(0);
  const ref = react.useRef<HTMLTextAreaElement | null>(null);

  react.useEffect(() => {
    if (state.focusToken > 0) {
      ref.current?.focus();
    }
  }, [state.focusToken]);

  react.useLayoutEffect(() => {
    const el = ref.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = `${Math.min(160, el.scrollHeight)}px`;
    }
  }, [text]);

  const list = suggestions(text, state.conversation.commands, state.conversation.modes);
  const active = Math.min(selected, Math.max(0, list.length - 1));

  const submit = () => {
    // A lone slash is a command still being typed, never a message.
    if (text.trim() === '' || text.trim() === '/' || state.busy) {
      return;
    }
    void controller.send(text);
    setText('');
  };
  const complete = (name: string) => {
    setText(`/${name} `);
    setSelected(0);
    ref.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    // Hyper binds keys on the window; what is typed here stays here.
    event.stopPropagation();
    if (list.length > 0) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        setSelected((active + step + list.length) % list.length);
        return;
      }
      if (event.key === 'Tab' || (event.key === 'Enter' && !event.shiftKey && `/${list[active].name}` !== text.trim())) {
        event.preventDefault();
        complete(list[active].name);
        return;
      }
    }
    if (event.key === 'Enter' && !event.shiftKey && !(event as KeyboardEvent & {isComposing?: boolean}).isComposing) {
      event.preventDefault();
      submit();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      if (state.busy) {
        controller.cancel();
      } else {
        controller.close();
      }
    }
  };

  return h(
    'div',
    {className: 'chatcli-composer'},
    list.length > 0
      ? h(
          'div',
          {className: 'chatcli-suggest'},
          ...list.map((s, i) =>
            h(
              'div',
              {
                key: s.name,
                className: `chatcli-suggest-item ${i === active ? 'chatcli-active' : ''}`,
                onMouseDown: (event: MouseEvent) => {
                  event.preventDefault();
                  complete(s.name);
                }
              },
              h('b', null, `/${s.name}`),
              h('span', null, s.description)
            )
          )
        )
      : null,
    state.attachments.length > 0
      ? h(
          'div',
          {className: 'chatcli-attachments'},
          ...state.attachments.map((a) =>
            h(
              'span',
              {key: a.id, className: 'chatcli-tag', title: a.text.slice(0, 600)},
              `$ ${a.label}`,
              h('button', {type: 'button', title: t('panel.detach'), onClick: () => controller.detach(a.id)}, '×')
            )
          )
        )
      : null,
    h(
      'div',
      {className: 'chatcli-input'},
      h('textarea', {
        ref,
        rows: 1,
        value: text,
        placeholder: t('panel.placeholder'),
        spellCheck: false,
        onChange: (event: {target: HTMLTextAreaElement}) => {
          setText(event.target.value);
          setSelected(0);
        },
        onKeyDown,
        onKeyUp: (event: KeyboardEvent) => event.stopPropagation(),
        onKeyPress: (event: KeyboardEvent) => event.stopPropagation()
      }),
      state.busy
        ? h(
            'button',
            {type: 'button', className: 'chatcli-send chatcli-stop', title: t('panel.stop'), onClick: () => controller.cancel()},
            '■'
          )
        : h(
            'button',
            {type: 'button', className: 'chatcli-send', title: t('panel.send'), disabled: text.trim() === '', onClick: submit},
            '↵'
          )
    )
  );
}

function EmptyState(props: {prefix: string}) {
  const hint = t('panel.empty.hint1', '\u0000').split('\u0000');
  return h(
    'div',
    {className: 'chatcli-empty'},
    h('h3', null, h('span', {className: 'chatcli-mark'}), t('panel.empty.title')),
    h(
      'ul',
      null,
      props.prefix !== '' ? h('li', null, hint[0], h('code', null, props.prefix.trim()), hint[1] ?? '') : null,
      h('li', null, t('panel.empty.hint2')),
      h('li', null, t('panel.empty.hint3'))
    )
  );
}

function SetupGuide(props: {actions: MarkdownActions; setup: State['setup']}) {
  const react = R();
  const ref = react.useRef<HTMLDivElement | null>(null);
  // A guide is read from its first line, unlike a conversation.
  react.useEffect(() => {
    ref.current?.scrollIntoView({block: 'start'});
  }, []);
  return h(
    'div',
    {className: 'chatcli-item chatcli-setup', ref},
    h('h3', null, h('span', {className: 'chatcli-mark'}), t('setup.title')),
    h('p', null, t('setup.intro')),
    h(InstallCard as never, {setup: props.setup}),
    h('h4', null, t('setup.other')),
    h(Markdown as never, {text: setupGuide(controller.platform()), actions: props.actions}),
    h('button', {type: 'button', className: 'chatcli-btn', onClick: () => controller.recheck()}, t('setup.check'))
  );
}

/** One click: the release binary, verified, in the user's own directory. */
function InstallCard(props: {setup: State['setup']}) {
  const {setup} = props;
  if (setup.info && !setup.info.canInstall) {
    return h('p', {className: 'chatcli-notice'}, setupErrorText('unsupported', controller.platform()));
  }
  const running = setup.install === 'running';
  return h(
    'div',
    {className: 'chatcli-card'},
    h(
      'button',
      {type: 'button', className: 'chatcli-btn chatcli-primary', disabled: running, onClick: () => void controller.installChatcli()},
      running ? t('setup.installing', setup.percent) : setup.install === 'failed' ? t('setup.retry') : t('setup.installNow')
    ),
    running ? h('div', {className: 'chatcli-progress'}, h('span', {style: {width: `${setup.percent}%`}})) : null,
    setup.install === 'failed' ? h('p', {className: 'chatcli-notice chatcli-error'}, setupErrorText(setup.error, setup.errorDetail)) : null,
    setup.info ? h('p', {className: 'chatcli-hint'}, t('setup.installNowBody', setup.info.installPath)) : null
  );
}

/** Keys typed in a form field are the field's, not the terminal's. */
const ownKeys = {
  onKeyDown: (event: KeyboardEvent) => event.stopPropagation(),
  onKeyUp: (event: KeyboardEvent) => event.stopPropagation(),
  onKeyPress: (event: KeyboardEvent) => event.stopPropagation()
};

/** Which provider answers, and how ChatCLI reaches it. */
function ProviderCard(props: {setup: State['setup']; actions: MarkdownActions}) {
  const react = R();
  const {setup} = props;
  const available = setup.providers?.available ?? [];
  const [id, setId] = react.useState(() => (findProvider(setup.providers?.active ?? '') ?? PROVIDERS[0]).id);
  const [byLogin, setByLogin] = react.useState(true);
  const [values, setValues] = react.useState<Record<string, string>>({});
  const ref = react.useRef<HTMLDivElement | null>(null);
  react.useEffect(() => {
    ref.current?.scrollIntoView({block: 'start'});
  }, []);
  const spec = findProvider(id) ?? PROVIDERS[0];
  const login = spec.login !== undefined && byLogin;
  const command = setup.info?.command ?? 'chatcli';
  return h(
    'div',
    {className: 'chatcli-item chatcli-setup', ref},
    h('h3', null, h('span', {className: 'chatcli-mark'}), t('providers.title')),
    h('p', null, t('providers.intro')),
    h(
      'select',
      {
        className: 'chatcli-field',
        value: id,
        ...ownKeys,
        onChange: (event: {target: HTMLSelectElement}) => {
          setId(event.target.value);
          setValues({});
        }
      },
      ...PROVIDERS.map((p) => h('option', {key: p.id, value: p.id}, available.includes(p.id) ? `${p.label} · ${t('providers.ready')}` : p.label))
    ),
    spec.note ? h(Markdown as never, {text: t(`providers.note.${spec.note}`), actions: props.actions}) : null,
    spec.login
      ? h(
          'div',
          {className: 'chatcli-choice'},
          h('label', null, h('input', {type: 'radio', checked: byLogin, onChange: () => setByLogin(true)}), t('providers.useLogin')),
          h('label', null, h('input', {type: 'radio', checked: !byLogin, onChange: () => setByLogin(false)}), t('providers.useKey'))
        )
      : null,
    login
      ? h(Markdown as never, {text: t('providers.loginSteps', command, spec.login ?? ''), actions: props.actions})
      : spec.fields.map((field) =>
          h(
            'label',
            {key: `${spec.id}:${field.env}`, className: 'chatcli-form-row'},
            h('code', null, field.env),
            field.required ? null : h('span', {className: 'chatcli-hint'}, ` ${t('providers.optional')}`),
            h('input', {
              className: 'chatcli-field',
              type: field.secret ? 'password' : 'text',
              autoComplete: 'off',
              spellCheck: false,
              placeholder: field.placeholder ?? '',
              value: values[field.env] ?? '',
              ...ownKeys,
              onChange: (event: {target: HTMLInputElement}) => setValues({...values, [field.env]: event.target.value})
            })
          )
        ),
    setup.error !== '' ? h('p', {className: 'chatcli-notice chatcli-error'}, setupErrorText(setup.error, setup.errorDetail)) : null,
    h(
      'div',
      {className: 'chatcli-actions'},
      h(
        'button',
        {
          type: 'button',
          className: 'chatcli-btn chatcli-primary',
          disabled: setup.saving,
          onClick: () => void controller.saveProvider(spec.id, values, login)
        },
        setup.saving ? t('providers.saving') : t('providers.save')
      ),
      h('button', {type: 'button', className: 'chatcli-btn chatcli-cancel', onClick: () => controller.closeProviders()}, t('providers.cancel'))
    ),
    setup.info ? h('p', {className: 'chatcli-hint'}, t('providers.stored', setup.info.dotenvPath)) : null
  );
}

/** A newer ChatCLI: being installed, or waiting for a click. */
function UpdateCard(props: {state: State; actions: MarkdownActions}) {
  const {update, setup} = props.state;
  if (update.state === 'none') {
    return null;
  }
  if (update.state === 'updating') {
    return h('div', {className: 'chatcli-working'}, h('span', {className: 'chatcli-spark'}), t('update.updating', update.latest));
  }
  const command = `${setup.info?.command ?? 'chatcli'} update`;
  return h(
    'div',
    {className: 'chatcli-item chatcli-card'},
    h('p', null, t('update.available', update.latest)),
    update.detail === ''
      ? h('button', {type: 'button', className: 'chatcli-btn chatcli-primary', onClick: () => void controller.updateChatcli()}, t('update.now'))
      : h(Markdown as never, {text: `${t('update.manual')}\n\n\`\`\`sh\n${command}\n\`\`\``, actions: props.actions})
  );
}

function Panel(props: {state: State; layout: Layout; width: number; actions: MarkdownActions}) {
  const {state, layout, width, actions} = props;
  const react = R();
  const body = react.useRef<HTMLDivElement | null>(null);
  const stick = react.useRef(true);
  const [dragging, setDragging] = react.useState(false);

  // Follow the conversation while the reader is at the bottom.
  react.useLayoutEffect(() => {
    const el = body.current;
    if (el && stick.current) {
      el.scrollTop = el.scrollHeight;
    }
  });

  react.useEffect(() => {
    controller.resume();
  }, []);

  // The handle captures the pointer: the terminal and the window's title bar
  // swallow mouse events on their own, and a release over either of them
  // would otherwise never arrive here.
  const startResize = (event: PointerEvent) => {
    if (event.button !== 0) {
      return;
    }
    event.preventDefault();
    const handle = event.currentTarget as HTMLElement;
    const widthAt = (e: PointerEvent) => window.innerWidth - layout.right - e.clientX;
    let last = state.width;
    const finish = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', finish);
      handle.removeEventListener('pointercancel', finish);
      handle.removeEventListener('lostpointercapture', finish);
      window.removeEventListener('blur', finish);
      if (handle.hasPointerCapture(event.pointerId)) {
        handle.releasePointerCapture(event.pointerId);
      }
      controller.setWidth(last, true);
      setDragging(false);
    };
    const move = (e: PointerEvent) => {
      // The button was let go somewhere that told nobody.
      if (e.buttons === 0) {
        finish();
        return;
      }
      last = widthAt(e);
      controller.setWidth(last, false);
    };
    handle.setPointerCapture(event.pointerId);
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', finish);
    handle.addEventListener('pointercancel', finish);
    handle.addEventListener('lostpointercapture', finish);
    window.addEventListener('blur', finish);
    setDragging(true);
  };

  const {status, conversation} = state;
  const dot = status.state === 'ready' ? 'chatcli-ready' : status.state === 'starting' ? 'chatcli-starting' : status.state === 'error' ? 'chatcli-error' : '';
  const isError = status.state === 'error';
  const setup = controller.needsSetup();

  const items: Child[] = conversation.items.map((item) => h(ItemView as never, {key: item.id, item, actions}));

  return h(
    'div',
    {
      className: 'chatcli-root chatcli-panel',
      style: {top: layout.top, right: layout.right, bottom: layout.bottom, width},
      onMouseUp: (event: MouseEvent) => event.stopPropagation()
    },
    h('div', {className: `chatcli-resize ${dragging ? 'chatcli-dragging' : ''}`, onPointerDown: startResize}),
    h(
      'div',
      {className: 'chatcli-head'},
      h('span', {className: 'chatcli-mark'}),
      h('span', {className: 'chatcli-head-title'}, t('panel.title')),
      h('span', {className: `chatcli-dot ${dot}`}),
      h('span', {className: 'chatcli-status', title: statusText(status)}, isError ? '' : statusText(status)),
      conversation.modes.length > 0
        ? h(
            'select',
            {
              title: t('panel.mode'),
              value: conversation.mode,
              disabled: state.busy,
              onChange: (event: {target: HTMLSelectElement}) => void controller.setMode(event.target.value)
            },
            ...conversation.modes.map((m) => h('option', {key: m.id, value: m.id, title: m.description}, m.name))
          )
        : null,
      setup
        ? null
        : h('button', {type: 'button', className: 'chatcli-icon chatcli-gear', title: t('providers.open'), onClick: () => controller.openProviders()}, '⚙'),
      h('button', {type: 'button', className: 'chatcli-icon', title: t('panel.new'), onClick: () => controller.newChat()}, '＋'),
      h('button', {type: 'button', className: 'chatcli-icon chatcli-close', title: t('panel.close'), onClick: () => controller.close()}, '✕')
    ),
    h(
      'div',
      {
        className: 'chatcli-body',
        ref: body,
        onScroll: () => {
          const el = body.current;
          if (el) {
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
          }
        }
      },
      conversation.items.length === 0 && !isError && !state.setup.providersOpen ? h(EmptyState as never, {prefix: controller.getConfig().nlPrefix}) : null,
      ...items,
      setup ? h(SetupGuide as never, {actions, setup: state.setup}) : null,
      !setup && state.setup.providersOpen ? h(ProviderCard as never, {actions, setup: state.setup}) : null,
      h(UpdateCard as never, {state, actions}),
      isError && !setup && conversation.items.every((i) => i.kind !== 'notice')
        ? h('div', {className: 'chatcli-item chatcli-notice chatcli-error'}, statusText(status))
        : null,
      isError && !setup
        ? h(
            'div',
            {className: 'chatcli-item'},
            h('button', {type: 'button', className: 'chatcli-btn', onClick: () => controller.newChat()}, t('panel.restart'))
          )
        : null,
      state.busy && !state.permission
        ? h('div', {className: 'chatcli-working'}, h('span', {className: 'chatcli-spark'}), t('panel.working'))
        : null
    ),
    state.permission ? h(PermissionCard as never, {prompt: state.permission}) : null,
    h(Composer as never, {state}),
    status.cwd ? h('div', {className: 'chatcli-foot', title: `${t('panel.cwd')}: ${status.cwd}`}, h('bdi', null, status.cwd)) : null
  );
}

function AskBox() {
  const react = R();
  const [text, setText] = react.useState('');
  const ref = react.useRef<HTMLInputElement | null>(null);
  react.useEffect(() => {
    ref.current?.focus();
  }, []);
  return h(
    'div',
    {className: 'chatcli-root'},
    h('div', {className: 'chatcli-ask-veil', onMouseDown: () => controller.setAskOpen(false)}),
    h(
      'div',
      {className: 'chatcli-ask'},
      h('span', {className: 'chatcli-label'}, h('span', {className: 'chatcli-mark'}), t('nl.title')),
      h('input', {
        ref,
        value: text,
        placeholder: t('nl.placeholder'),
        spellCheck: false,
        onChange: (event: {target: HTMLInputElement}) => setText(event.target.value),
        onKeyUp: (event: KeyboardEvent) => event.stopPropagation(),
        onKeyPress: (event: KeyboardEvent) => event.stopPropagation(),
        onKeyDown: (event: KeyboardEvent) => {
          event.stopPropagation();
          if (event.key === 'Escape') {
            event.preventDefault();
            controller.setAskOpen(false);
          } else if (event.key === 'Enter' && text.trim() !== '') {
            event.preventDefault();
            controller.setAskOpen(false);
            controller.submitDescription(text);
          }
        }
      })
    )
  );
}

interface Layout {
  /** Insets of the terminal area inside the window, without the panel. */
  top: number;
  right: number;
  bottom: number;
  viewport: number;
}

/**
 * Where the terminal area sits: below Hyper's header and tab bar, and inside
 * whatever other plugins add around it (a border, a status line). The panel
 * takes its room through the area's right margin, which is subtracted here so
 * that the result does not depend on the panel being open.
 */
function measureLayout(): Layout {
  const viewport = window.innerWidth;
  const terms = document.querySelector('.terms_terms');
  if (!terms) {
    return {top: 34, right: 0, bottom: 0, viewport};
  }
  const rect = terms.getBoundingClientRect();
  const margin = parseFloat(getComputedStyle(terms).marginRight) || 0;
  return {
    top: Math.max(0, Math.round(rect.top)),
    right: Math.max(0, Math.round(viewport - rect.right - margin)),
    bottom: Math.max(0, Math.round(window.innerHeight - rect.bottom)),
    viewport
  };
}

/** The panel never takes more than the window can spare. */
function panelWidth(wanted: number, available: number): number {
  return Math.min(wanted, Math.max(280, available - 240));
}

/** Height of the floating button and its distance from the corner, as in the stylesheet. */
const FAB_HEIGHT = 28;
const CORNER_GAP = 14;

/**
 * The terminal shows its own notices (a new version, the window size, the
 * font size) in the bottom right corner of the window, which is where the
 * panel and the floating button live. They are kept over the terminal area
 * instead: beside the panel when it is open, above the button when it is not.
 */
function noticesRule(layout: Layout, panel: number): string {
  const right = layout.right + panel + CORNER_GAP;
  const bottom = layout.bottom + CORNER_GAP + (panel > 0 ? 0 : FAB_HEIGHT + 8);
  return `.notifications_view { right: ${right}px !important; bottom: ${bottom}px !important; }`;
}

export function Overlay(props: {actions: MarkdownActions}) {
  const state = useControllerState();
  const react = R();
  const [layout, setLayout] = react.useState({top: 34, right: 0, bottom: 0, viewport: window.innerWidth} as Layout);

  react.useLayoutEffect(() => {
    const measure = () => {
      const next = measureLayout();
      setLayout((current: Layout) =>
        current.top === next.top &&
        current.right === next.right &&
        current.bottom === next.bottom &&
        current.viewport === next.viewport
          ? current
          : next
      );
    };
    measure();
    // Measuring is cheap, so every change is followed by one more on the next
    // frame: styles injected by other plugins land between the two.
    let frame = requestAnimationFrame(measure);
    const settle = () => {
      measure();
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    window.addEventListener('resize', settle);
    // The area changes size when the window does, and moves when what
    // surrounds it changes: the header and tab bar, bars added by other
    // plugins, or a stylesheet that arrives late.
    const sizes = new ResizeObserver(settle);
    const terms = document.querySelector('.terms_terms');
    for (let el: Element | null = terms; el; el = el.parentElement) {
      sizes.observe(el);
      for (const sibling of Array.from(el.parentElement?.children ?? [])) {
        if (sibling !== el && !sibling.classList.contains('chatcli-root')) {
          sizes.observe(sibling);
        }
      }
      if (el.id === 'hyper') {
        break;
      }
    }
    const sheets = new MutationObserver(settle);
    sheets.observe(document.head, {childList: true, subtree: true, characterData: true});
    // Themes animate the area into place; a position read mid-way is stale
    // by the time the animation ends, and nothing else reports that.
    const animated = (event: Event) => {
      if (!(event.target instanceof Element) || !event.target.closest('.chatcli-root')) {
        settle();
      }
    };
    document.addEventListener('transitionend', animated, true);
    document.addEventListener('transitioncancel', animated, true);
    document.addEventListener('animationend', animated, true);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('transitionend', animated, true);
      document.removeEventListener('transitioncancel', animated, true);
      document.removeEventListener('animationend', animated, true);
      window.removeEventListener('resize', settle);
      sizes.disconnect();
      sheets.disconnect();
    };
  }, [state.open]);

  const width = panelWidth(state.width, layout.viewport - layout.right);
  return h(
    react.Fragment as never,
    null,
    // The terminals give up the panel's width; xterm refits on its own.
    state.open ? h('style', null, `.terms_terms { margin-right: ${width}px !important; }`) : null,
    h('style', null, noticesRule(layout, state.open ? width : 0)),
    state.open ? h(Panel as never, {state, layout, width, actions: props.actions}) : null,
    !state.open
      ? h(
          'button',
          {
            type: 'button',
            className: 'chatcli-root chatcli-fab',
            title: t('fab.open'),
            style: {right: layout.right + 14, bottom: layout.bottom + 14},
            onClick: () => controller.open()
          },
          h('span', {className: 'chatcli-mark'}),
          'chatcli'
        )
      : null,
    state.toast
      ? h(
          'div',
          {className: `chatcli-root chatcli-toast ${state.toast.tone === 'error' ? 'chatcli-error' : ''}`},
          state.toast.tone === 'progress' ? h('span', {className: 'chatcli-spark'}) : null,
          h('span', null, state.toast.text),
          h('button', {type: 'button', className: 'chatcli-icon', onClick: () => controller.dismissToast()}, '✕')
        )
      : null,
    state.askOpen ? h(AskBox as never, null) : null
  );
}
