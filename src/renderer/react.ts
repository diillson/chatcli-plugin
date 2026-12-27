// Hyper hands its own React to plugins. Components here must use that copy,
// never a bundled one: two Reacts in one tree break hooks.

import type * as ReactNS from 'react';

type ReactModule = typeof ReactNS;

let instance: ReactModule | null = null;

export function setReact(react: ReactModule): void {
  instance = react;
}

export function R(): ReactModule {
  if (!instance) {
    throw new Error('chatcli-plugin: React was used before Hyper provided it');
  }
  return instance;
}

export type Child = ReactNS.ReactNode;
export type Props = Record<string, unknown> | null;

/** createElement on the host's React. */
export function h(type: string | ReactNS.ComponentType<never>, props?: Props, ...children: Child[]): ReactNS.ReactElement {
  return R().createElement(type as string, props as never, ...children);
}
