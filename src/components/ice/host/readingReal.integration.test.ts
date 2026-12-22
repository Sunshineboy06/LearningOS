import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import RealReadingHarness from './RealReadingHarness.svelte';
import type { BookshelfClient } from '../../reading/bookshelfClient';
import type { BookshelfDaily, BookshelfSettings } from '../../../lib';
import type { IceUiEffect, IceUiReceipt } from '../../../lib';

let app: ReturnType<typeof mount> | null = null;

const daily: BookshelfDaily = {
  date: '2026-12-22',
  items: [],
  errors: [],
  enabled: false,
  lastPushDate: ''
};
const settings: BookshelfSettings = {
  enabled: false,
  sources: [],
  dailyLimit: 3
};
const client: BookshelfClient = {
  getDaily: async () => daily,
  getSettings: async () => settings,
  refresh: async () => daily,
  setSettings: async (next) => next
};

async function settle() {
  await Promise.resolve();
  await Promise.resolve();
  flushSync();
}

async function waitFor<T>(fn: () => T, timeout = 2000): Promise<NonNullable<T>> {
  let value: T | null = null;
  await vi.waitFor(
    () => {
      flushSync();
      value = fn();
      expect(value).toBeTruthy();
    },
    { timeout, interval: 20 }
  );
  return value as unknown as NonNullable<T>;
}

function mountReading(lastHandler: {
  handler: ((effect: IceUiEffect, signal?: AbortSignal) => Promise<IceUiReceipt>) | null;
}) {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  app = mount(RealReadingHarness, {
    target: document.body,
    props: {
      initialRoute: { name: 'reading' },
      bookshelfClient: client,
      onHandlerSpy: (next) => {
        lastHandler.handler = next;
      }
    }
  });
  flushSync();
}

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('real ReadingHomeView + IceHost integration', () => {
  it('verifies an Ice navigate receipt against real tab aria-selected state and visible panel', async () => {
    const holder: {
      handler: ((effect: IceUiEffect, signal?: AbortSignal) => Promise<IceUiReceipt>) | null;
    } = { handler: null };
    mountReading(holder);
    await settle();
    const handler = holder.handler!;

    expect(
      document.querySelector('[role="tab"][data-tab="daily"]')!.getAttribute('aria-selected')
    ).toBe('true');

    const receipt = await handler({
      type: 'navigate',
      target: 'reading',
      params: { section: 'shelf' },
      stepLabel: '打开书架',
      waitFor: 'target_visible'
    });
    expect(receipt).toMatchObject({ ok: true, visible: true });
    await waitFor(() =>
      document.querySelector('[role="tab"][data-tab="shelf"]')?.getAttribute('aria-selected') === 'true'
        ? true
        : null
    );
    expect(document.querySelector('[data-panel="shelf"]')).toBeTruthy();
    expect(document.querySelector('[data-panel="daily"]')).toBeFalsy();
  });

  it('runs a reading tab action against the real component and verifies aria-selected + panel', async () => {
    const holder: {
      handler: ((effect: IceUiEffect, signal?: AbortSignal) => Promise<IceUiReceipt>) | null;
    } = { handler: null };
    mountReading(holder);
    await settle();
    const handler = holder.handler!;

    const receipt = await handler({
      type: 'open_panel',
      target: 'open_discover',
      stepLabel: '打开发现',
      waitFor: 'target_visible'
    });
    expect(receipt).toMatchObject({ ok: true, visible: true });
    await waitFor(() =>
      document.querySelector('[role="tab"][data-tab="discover"]')?.getAttribute('aria-selected') === 'true'
        ? true
        : null
    );
    expect(document.querySelector('[data-panel="discover"]')).toBeTruthy();
    expect(document.body.textContent).toContain('发现');
  });

  it('syncs the real tab on browser back/forward style hash changes', async () => {
    window.history.replaceState(null, '', '#/reading?tab=shelf');
    const holder: {
      handler: ((effect: IceUiEffect, signal?: AbortSignal) => Promise<IceUiReceipt>) | null;
    } = { handler: null };
    mountReading(holder);
    await settle();
    await waitFor(() =>
      document.querySelector('[role="tab"][data-tab="shelf"]')?.getAttribute('aria-selected') === 'true'
        ? true
        : null
    );

    window.history.replaceState(null, '', '#/reading?tab=discover');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    flushSync();
    await waitFor(() =>
      document.querySelector('[role="tab"][data-tab="discover"]')?.getAttribute('aria-selected') === 'true'
        ? true
        : null
    );
    expect(document.querySelector('[data-panel="discover"]')).toBeTruthy();

    window.history.replaceState(null, '', '#/reading');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    flushSync();
    await waitFor(() =>
      document.querySelector('[role="tab"][data-tab="daily"]')?.getAttribute('aria-selected') === 'true'
        ? true
        : null
    );
    expect(document.querySelector('[data-panel="daily"]')).toBeTruthy();
  });
});
