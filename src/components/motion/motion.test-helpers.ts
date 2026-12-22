import { vi } from 'vitest';
import { flushSync, mount, unmount, type Component } from 'svelte';

export function installMatchMedia(reduced: boolean): () => void {
  const original = window.matchMedia;
  const impl = (query: string): MediaQueryList => {
    const matches = query.includes('prefers-reduced-motion') ? reduced : false;
    return {
      matches,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(() => false)
    } as unknown as MediaQueryList;
  };
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: impl
  });
  return () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: original
    });
  };
}

export interface Mounted {
  host: HTMLElement;
  destroy: () => void;
}

const mounted: Array<{ app: Record<string, unknown>; host: HTMLElement }> = [];

export function renderComponent<P extends Record<string, unknown>>(
  component: Component<P, Record<string, never>, string>,
  props: P
): HTMLElement {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = mount(component, { target: host, props });
  flushSync();
  mounted.push({ app: app as unknown as Record<string, unknown>, host });
  return host;
}

export function cleanupMounted(): void {
  while (mounted.length) {
    const entry = mounted.pop();
    if (!entry) continue;
    unmount(entry.app as never);
    entry.host.remove();
  }
  document.body.innerHTML = '';
}
