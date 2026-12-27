import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';

const state = vi.hoisted(() => ({
  status: { kind: 'local-service', serviceAvailable: true } as { kind: string; serviceAvailable: boolean; hydration?: { done: number; total: number } },
  listeners: new Set<() => void>()
}));

vi.mock('../lib/light', () => ({
  getDataBackendStatus: async () => ({ ...state.status }),
  onDataBackendChanged: (fn: () => void) => {
    state.listeners.add(fn);
    return () => state.listeners.delete(fn);
  }
}));

import HydrationBanner from './HydrationBanner.svelte';

const settle = async () => {
  for (let i = 0; i < 3; i++) await Promise.resolve();
  flushSync();
};
const emit = async () => {
  state.listeners.forEach((fn) => fn());
  await settle();
};

describe('HydrationBanner', () => {
  let app: ReturnType<typeof mount> | null = null;
  afterEach(() => {
    if (app) unmount(app);
    app = null;
    state.listeners.clear();
    document.body.innerHTML = '';
  });

  it('renders nothing when no hydration is running', async () => {
    state.status = { kind: 'indexeddb', serviceAvailable: false };
    app = mount(HydrationBanner, { target: document.body });
    await settle();
    expect(document.body.textContent?.trim()).toBe('');
  });

  it('shows progress while hydrating, then a confirmation', async () => {
    state.status = { kind: 'local-service', serviceAvailable: true, hydration: { done: 0, total: 200 } };
    app = mount(HydrationBanner, { target: document.body });
    await settle();
    expect(document.body.textContent).toContain('正在从本地数据目录恢复资料');
    expect(document.body.textContent).toContain('0 / 200 条');

    state.status = { ...state.status, hydration: { done: 120, total: 200 } };
    await emit();
    expect(document.body.textContent).toContain('120 / 200 条');

    state.status = { kind: 'local-service', serviceAvailable: true };
    await emit();
    expect(document.body.textContent).toContain('已从本地数据目录恢复 200 条资料');
    expect(document.body.textContent).not.toContain('正在从本地数据目录恢复资料');
  });
});
