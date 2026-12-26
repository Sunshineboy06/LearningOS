import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { IceDeskStateView } from './deskTauri';

const mocks = vi.hoisted(() => ({
  state: { hidden: false, petScale: 1, panelOpen: false } as IceDeskStateView,
  hiddenCalls: [] as boolean[],
  getCalls: 0,
  failToggle: false,
  stateListener: null as ((state: IceDeskStateView) => void) | null
}));

vi.mock('./deskTauri', () => ({
  getIceDeskState: async () => {
    mocks.getCalls += 1;
    return mocks.state;
  },
  setIceDeskHidden: async (hidden: boolean) => {
    mocks.hiddenCalls.push(hidden);
    if (mocks.failToggle) throw new Error('toggle failed');
    mocks.state = { ...mocks.state, hidden };
    return mocks.state;
  },
  listenDeskState: async (handler: (state: IceDeskStateView) => void) => {
    mocks.stateListener = handler;
    return () => {
      if (mocks.stateListener === handler) mocks.stateListener = null;
    };
  }
}));

import IcePetToggle from './IcePetToggle.svelte';

let app: ReturnType<typeof mount> | null = null;

function setDesktopShell(enabled: boolean) {
  if (enabled) {
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {};
  } else {
    delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  }
}

async function waitForListener() {
  await vi.waitFor(() => expect(mocks.stateListener).toBeTypeOf('function'), {
    timeout: 3000,
    interval: 10
  });
  flushSync();
}

function switchButton(): HTMLButtonElement {
  const node = document.querySelector<HTMLButtonElement>('.ice-pet-toggle button[role="switch"]');
  if (!node) throw new Error('找不到 Ice 形象开关');
  return node;
}

beforeEach(() => {
  mocks.state = { hidden: false, petScale: 1, panelOpen: false };
  mocks.hiddenCalls = [];
  mocks.getCalls = 0;
  mocks.failToggle = false;
  mocks.stateListener = null;
  setDesktopShell(false);
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  setDesktopShell(false);
});

describe('IcePetToggle', () => {
  it('offers only the default and four general outfits in the wardrobe', async () => {
    setDesktopShell(true);
    app = mount(IcePetToggle, { target: document.body });
    flushSync();
    const dialog = document.querySelector('dialog')!;
    dialog.showModal = vi.fn();
    document.querySelector<HTMLButtonElement>('.wardrobe')!.click();
    flushSync();
    expect(dialog.showModal).toHaveBeenCalledOnce();
    const options = [...dialog.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')];
    expect(options.map(b => b.textContent?.trim())).toEqual(['云朵奶娃','小熊冰','企鹅冰','樱花冰','太空冰']);
    options[2].click();
    flushSync();
    expect(options[2].getAttribute('aria-pressed')).toBe('true');
    expect(localStorage.getItem('lo.ice.pet.skin')).toBe('penguin');
    localStorage.removeItem('lo.ice.pet.skin');
  });
  it('renders in the desktop shell, reflects saved state, and toggles the pet window', async () => {
    setDesktopShell(true);
    mocks.state = { hidden: true, petScale: 1, panelOpen: false };
    app = mount(IcePetToggle, { target: document.body });
    flushSync();
    await waitForListener();

    const toggle = switchButton();
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(toggle.closest('.ice-pet-toggle')?.textContent).toContain('Ice 形象');

    toggle.click();
    await vi.waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('true'));
    expect(mocks.hiddenCalls).toEqual([false]);

    toggle.click();
    await vi.waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('false'));
    expect(mocks.hiddenCalls).toEqual([false, true]);
  });

  it('stays in sync when the pet is hidden or shown outside the home page', async () => {
    setDesktopShell(true);
    app = mount(IcePetToggle, { target: document.body });
    flushSync();
    await waitForListener();

    const toggle = switchButton();
    expect(toggle.getAttribute('aria-checked')).toBe('true');

    mocks.stateListener?.({ hidden: true, petScale: 1, panelOpen: false });
    flushSync();
    expect(toggle.getAttribute('aria-checked')).toBe('false');

    mocks.stateListener?.({ hidden: false, petScale: 1, panelOpen: false });
    flushSync();
    expect(toggle.getAttribute('aria-checked')).toBe('true');
  });

  it('rolls back the switch when hiding or showing fails', async () => {
    setDesktopShell(true);
    app = mount(IcePetToggle, { target: document.body });
    flushSync();
    await waitForListener();

    const toggle = switchButton();
    mocks.failToggle = true;
    toggle.click();
    await vi.waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('true'));
    expect(mocks.hiddenCalls).toEqual([true]);
  });

  it('does not render in the plain browser build', async () => {
    app = mount(IcePetToggle, { target: document.body });
    flushSync();
    await new Promise((resolve) => setTimeout(resolve, 20));
    flushSync();

    expect(document.querySelector('.ice-pet-toggle')).toBeNull();
    expect(mocks.getCalls).toBe(0);
  });
});
