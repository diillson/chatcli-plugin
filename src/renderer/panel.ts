// Everything the plugin draws outside the terminal grid: the side panel, the
// floating button, the progress toast and the description box.

import type * as ReactNS from 'react';

import {t} from '../shared/i18n.ts';

import {PROVIDERS, findProvider} from '../shared/providers.ts';

import {controller, setupErrorText, statusText} from './controller.ts';
import {setupGuide} from './setup.ts';
import type {PermissionPrompt, State} from './controller.ts';
import {applySuggestion, hintSuggestions, isTyped, narrow, noCompletion, rootSuggestions, wantsCompletion} from './completion.ts';
import type {Tuning} from '../shared/protocol.ts';
import type {Completion} from './completion.ts';
import type {Item} from './conversation.ts';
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

/** Suggestions answered by ChatCLI for a line; `line` says which one. */
interface Answered {
  line: string;
  completion: Completion;
}

function Composer(props: {state: State}) {
  const {state} = props;
  const react = R();
  const [text, setText] = react.useState('');
  /** Where the caret is: what is completed is the text before it. */
  const [caret, setCaret] = react.useState(0);
  const [selected, setSelected] = react.useState(0);
  /** The arrows were used on the list, so Enter is about the list. */
  const [navigated, setNavigated] = react.useState(false);
  const [answered, setAnswered] = react.useState<Answered | null>(null);
  const ref = react.useRef<HTMLTextAreaElement | null>(null);
  const placeCaret = react.useRef<number | null>(null);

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
      if (placeCaret.current !== null) {
        el.setSelectionRange(placeCaret.current, placeCaret.current);
        placeCaret.current = null;
      }
    }
  }, [text]);

  const head = text.slice(0, caret);
  const remote = state.status.state === 'ready' && state.status.extensions?.complete === true && state.hasSession;

  // ChatCLI completes the whole line; it is asked once typing pauses.
  react.useEffect(() => {
    if (!remote || !wantsCompletion(head)) {
      return;
    }
    let current = true;
    const timer = setTimeout(() => {
      void controller.complete(head).then((completion) => {
        if (current) {
          setAnswered({line: head, completion});
        }
      });
    }, 80);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [head, remote]);

  const {commands, modes} = state.conversation;
  let completion: Completion = noCompletion;
  if (remote && answered && wantsCompletion(head) && (answered.line === head || narrow(answered.line, answered.completion, head).items.length > 0)) {
    completion = answered.line === head ? answered.completion : narrow(answered.line, answered.completion, head);
  } else {
    // At once, from what the session already said; all there is with a ChatCLI that does not complete.
    const root = rootSuggestions(head, commands, modes);
    completion = root.items.length > 0 || remote ? root : hintSuggestions(head, commands);
  }
  const list = completion.items;
  const active = Math.min(selected, Math.max(0, list.length - 1));
  const rootLine = /^\/[^\s]*$/.test(head);

  const submit = () => {
    // A lone slash is a command still being typed, never a message.
    if (text.trim() === '' || text.trim() === '/' || state.busy) {
      return;
    }
    void controller.send(text);
    setText('');
    setCaret(0);
    setAnswered(null);
  };
  const complete = (index: number) => {
    const item = list[index];
    if (!item) {
      return;
    }
    const next = applySuggestion(head, completion.word, item.text);
    placeCaret.current = next.length;
    setText(next + text.slice(caret));
    setCaret(next.length);
    setSelected(0);
    setNavigated(false);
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
        setNavigated(true);
        return;
      }
      // Tab always completes. Enter completes a command name, as it always
      // did, and anything chosen with the arrows; otherwise it sends, so that
      // a list of what could follow never stands between Enter and a message.
      const enterCompletes = navigated || (rootLine && !isTyped(completion, active));
      if (event.key === 'Tab' || (event.key === 'Enter' && !event.shiftKey && enterCompletes)) {
        event.preventDefault();
        complete(active);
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

  const follow = (target: HTMLTextAreaElement) => {
    const position = target.selectionStart ?? target.value.length;
    if (position !== caret) {
      setCaret(position);
      setSelected(0);
      setNavigated(false);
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
                key: s.text,
                className: `chatcli-suggest-item ${i === active ? 'chatcli-active' : ''}`,
                onMouseDown: (event: MouseEvent) => {
                  event.preventDefault();
                  complete(i);
                }
              },
              h('b', null, s.text),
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
          setCaret(event.target.selectionStart ?? event.target.value.length);
          setSelected(0);
          setNavigated(false);
        },
        onSelect: (event: {target: HTMLTextAreaElement}) => follow(event.target),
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
  const {stored, models} = setup;
  const pinned = controller.pinned();
  const available = setup.providers?.available ?? [];
  /** Null until a provider is picked by hand: until then the card follows what is stored and in use. */
  const [picked, setPicked] = react.useState<string | null>(null);
  const [loginPicked, setLoginPicked] = react.useState<boolean | null>(null);
  const [values, setValues] = react.useState<Record<string, string>>({});
  const [model, setModel] = react.useState<string | null>(null);
  const [maxTokens, setMaxTokens] = react.useState<string | null>(null);
  const ref = react.useRef<HTMLDivElement | null>(null);
  react.useEffect(() => {
    ref.current?.scrollIntoView({block: 'start'});
  }, []);
  const following = [pinned.provider, stored?.provider ?? '', models?.activeProvider ?? '', setup.providers?.active ?? ''];
  const id = picked ?? following.find((candidate) => findProvider(candidate) !== undefined) ?? PROVIDERS[0].id;
  const spec = findProvider(id) ?? PROVIDERS[0];
  const has = (env: string) => stored?.set.includes(env) === true;
  const exported = (env: string | undefined) => env !== undefined && stored?.exported.includes(env) === true;
  // An account sign-in is the suggestion until a key is stored for the provider.
  const byLogin = loginPicked ?? !spec.fields.some((field) => field.secret && (has(field.env) || exported(field.env)));
  const login = spec.login !== undefined && byLogin;
  const command = setup.info?.command ?? 'chatcli';

  const modelValue = pinned.model !== '' ? pinned.model : (model ?? (spec.modelEnv ? (stored?.values[spec.modelEnv] ?? '') : ''));
  const maxValue = pinned.maxTokens > 0 ? String(pinned.maxTokens) : (maxTokens ?? (spec.maxTokensEnv ? (stored?.values[spec.maxTokensEnv] ?? '') : ''));
  const known = models?.models[spec.id] ?? [];
  const inUse = models && models.activeProvider === spec.id ? models.activeModel : '';
  // For ChatCLI what the shell exports wins over the file. That is said where
  // it changes the outcome: the shell names another provider, exports the
  // model or the limit this card would set, or a value the file contradicts.
  const outside = stored?.exportedValues ?? {};
  const shadowed = [
    ...(outside.LLM_PROVIDER !== undefined && outside.LLM_PROVIDER.toUpperCase() !== spec.id && pinned.provider === '' ? ['LLM_PROVIDER'] : []),
    ...[spec.modelEnv, spec.maxTokensEnv].filter((name): name is string => exported(name)).filter((name) => (name === spec.modelEnv ? pinned.model === '' : pinned.maxTokens === 0)),
    ...spec.fields.map((field) => field.env).filter((name) => stored?.shadowed.includes(name) === true)
  ];

  const save = () => {
    // What was neither read from the file nor typed is left as it is there.
    const tuning: Tuning = {};
    if (spec.modelEnv && (stored !== null || model !== null || pinned.model !== '')) {
      tuning.model = modelValue.trim();
    }
    if (spec.maxTokensEnv && (stored !== null || maxTokens !== null || pinned.maxTokens > 0)) {
      const typed = maxValue.trim();
      tuning.maxTokens = typed === '' ? 0 : /^\d{1,8}$/.test(typed) ? Number(typed) : -1;
    }
    const sent: Record<string, string> = {};
    for (const field of spec.fields) {
      sent[field.env] = values[field.env] ?? (field.secret ? '' : (stored?.values[field.env] ?? ''));
    }
    void controller.saveProvider(spec.id, sent, login, tuning);
  };

  const pinnedNote = (key: string) => h(Markdown as never, {text: t('providers.pinned', `config.chatcli.${key}`), actions: props.actions});

  return h(
    'div',
    {className: 'chatcli-item chatcli-setup', ref},
    h('h3', null, h('span', {className: 'chatcli-mark'}), t('providers.title')),
    h('p', null, t('providers.intro')),
    models && models.activeProvider !== ''
      ? h('p', {className: 'chatcli-hint'}, t('providers.inUse', findProvider(models.activeProvider)?.label ?? models.activeProvider, models.activeModel))
      : null,
    h(
      'select',
      {
        className: 'chatcli-field',
        value: id,
        disabled: pinned.provider !== '',
        ...ownKeys,
        onChange: (event: {target: HTMLSelectElement}) => {
          setPicked(event.target.value);
          setLoginPicked(null);
          setValues({});
          setModel(null);
          setMaxTokens(null);
        }
      },
      ...PROVIDERS.map((p) => h('option', {key: p.id, value: p.id}, available.includes(p.id) ? `${p.label} · ${t('providers.ready')}` : p.label))
    ),
    pinned.provider !== '' ? pinnedNote('provider') : null,
    spec.note ? h(Markdown as never, {text: t(`providers.note.${spec.note}`), actions: props.actions}) : null,
    spec.login
      ? h(
          'div',
          {className: 'chatcli-choice'},
          h('label', null, h('input', {type: 'radio', checked: byLogin, onChange: () => setLoginPicked(true)}), t('providers.useLogin')),
          h('label', null, h('input', {type: 'radio', checked: !byLogin, onChange: () => setLoginPicked(false)}), t('providers.useKey'))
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
              // A stored secret never comes back to the panel: the field says it is there.
              placeholder: field.secret && has(field.env) ? t('providers.keep') : field.secret && exported(field.env) ? t('providers.exported') : (field.placeholder ?? ''),
              value: values[field.env] ?? (field.secret ? '' : (stored?.values[field.env] ?? '')),
              ...ownKeys,
              onChange: (event: {target: HTMLInputElement}) => setValues({...values, [field.env]: event.target.value})
            })
          )
        ),
    spec.modelEnv
      ? h(
          'label',
          {key: `${spec.id}:model`, className: 'chatcli-form-row'},
          t('providers.model'),
          h('span', {className: 'chatcli-hint'}, ` ${t('providers.modelHint')}`),
          h('input', {
            className: 'chatcli-field',
            type: 'text',
            list: 'chatcli-models',
            autoComplete: 'off',
            spellCheck: false,
            disabled: pinned.model !== '',
            placeholder: (spec.modelEnv ? outside[spec.modelEnv] : undefined) ?? inUse,
            value: modelValue,
            ...ownKeys,
            onChange: (event: {target: HTMLInputElement}) => setModel(event.target.value)
          }),
          h('datalist', {id: 'chatcli-models'}, ...known.map((name) => h('option', {key: name, value: name}))),
          pinned.model !== '' ? pinnedNote('model') : null
        )
      : null,
    spec.maxTokensEnv
      ? h(
          'label',
          {key: `${spec.id}:max-tokens`, className: 'chatcli-form-row'},
          t('providers.maxTokens'),
          h('span', {className: 'chatcli-hint'}, ` ${t('providers.maxTokensHint')}`),
          h('input', {
            className: 'chatcli-field',
            type: 'text',
            inputMode: 'numeric',
            autoComplete: 'off',
            disabled: pinned.maxTokens > 0,
            value: maxValue,
            ...ownKeys,
            onChange: (event: {target: HTMLInputElement}) => setMaxTokens(event.target.value)
          }),
          pinned.maxTokens > 0 ? pinnedNote('maxTokens') : null
        )
      : null,
    stored?.projectFile ? h('p', {className: 'chatcli-notice chatcli-error'}, t('providers.project', stored.projectFile)) : null,
    shadowed.length > 0 ? h('p', {className: 'chatcli-notice chatcli-error'}, t('providers.shadowed', shadowed.join(', '))) : null,
    setup.error !== '' ? h('p', {className: 'chatcli-notice chatcli-error'}, setupErrorText(setup.error, setup.errorDetail)) : null,
    h(
      'div',
      {className: 'chatcli-actions'},
      h('button', {type: 'button', className: 'chatcli-btn chatcli-primary', disabled: setup.saving, onClick: save}, setup.saving ? t('providers.saving') : t('providers.save')),
      h('button', {type: 'button', className: 'chatcli-btn chatcli-cancel', onClick: () => controller.closeProviders()}, t('providers.cancel'))
    ),
    h('p', {className: 'chatcli-hint'}, t('providers.stored', stored?.file ?? setup.info?.dotenvPath ?? ''))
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
