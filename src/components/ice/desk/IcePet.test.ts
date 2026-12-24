import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { IceDeskIntent, IceDeskPatch, IceDeskSnapshot } from '../../../lib';

const mocks = vi.hoisted(() => ({
  snapshot: null as IceDeskSnapshot | null,
  sent: [] as IceDeskIntent[],
  mainToggled: 0,
  hitRects: [] as Array<Array<{ x: number; y: number; width: number; height: number }>>,
  patchHandler: null as ((patch: IceDeskPatch) => void) | null,
  hoverHandler: null as ((hovered: boolean) => void) | null
}));

vi.mock('./deskTauri', () => ({
  isDeskTauriWindow: () => true,
  fetchDeskSnapshot: async () => mocks.snapshot,
  getIceDeskState: async () => ({ hidden: false, petScale: 1, panelOpen: false }),
  listenDeskPatch: async (handler: (patch: IceDeskPatch) => void) => {
    mocks.patchHandler = handler;
    return () => {};
  },
  listenDeskState: async () => () => {},
  listenPetHover: async (handler: (hovered: boolean) => void) => {
    mocks.hoverHandler = handler;
    return () => {};
  },
  sendDeskIntent: async (intent: IceDeskIntent) => {
    mocks.sent.push(intent);
  },
  toggleMainWindow: async () => {
    mocks.mainToggled += 1;
  },
  setIceDeskHidden: async () => ({ hidden: true, petScale: 1, panelOpen: false }),
  setIceDeskHitRects: async (rects: Array<{ x: number; y: number; width: number; height: number }>) => {
    mocks.hitRects.push(rects);
  },
  startDeskWindowDrag: async () => {}
}));

import IcePet from './IcePet.svelte';

let app: ReturnType<typeof mount> | null = null;

async function settle(ms = 20) {
  await new Promise((resolve) => setTimeout(resolve, ms));
  flushSync();
}

function snapshot(panelOpen: boolean): IceDeskSnapshot {
  return { epoch: 1, seq: 1, surface: 'page', panelOpen, motion: 'idle' };
}

beforeEach(() => {
  mocks.sent = [];
  mocks.mainToggled = 0;
  mocks.hitRects = [];
  mocks.patchHandler = null;
  mocks.hoverHandler = null;
  mocks.snapshot = snapshot(false);
  localStorage.clear();
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('IcePet', () => {
  it('toggles the quick panel: click opens it, clicking again collapses it', async () => {
    app = mount(IcePet, { target: document.body });
    await settle(40);
    const button = document.querySelector<HTMLButtonElement>('.pet-button')!;

    button.click();
    await settle();
    expect(mocks.sent).toEqual([{ type: 'open_panel' }]);

    mocks.patchHandler?.({
      epoch: 1,
      seq: 2,
      kind: 'snapshot',
      snapshot: { ...snapshot(true), seq: 2 }
    });
    await settle();
    expect(button.getAttribute('aria-label')).toContain('点击收起');

    button.click();
    await settle();
    expect(mocks.sent).toEqual([{ type: 'open_panel' }, { type: 'close_panel' }]);
  });

  it('toggles left/right hints on each hover without a timer and toggles the main window from the context menu', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      app = mount(IcePet, { target: document.body });
      await settle(40);
      const button = document.querySelector<HTMLButtonElement>('.pet-button')!;
      expect(button.getAttribute('aria-label')).toContain('右键打开或关闭主窗口');
      expect(button.getAttribute('title')).toBeNull();
      const hint = () => document.querySelector<HTMLElement>('.pet-hint');

      button.dispatchEvent(new PointerEvent('pointerenter'));
      flushSync();
      expect(hint()?.textContent).toBe('左键打开快捷对话');
      vi.advanceTimersByTime(5000);
      flushSync();
      expect(hint()?.textContent).toBe('左键打开快捷对话');

      button.dispatchEvent(new PointerEvent('pointerleave'));
      flushSync();
      expect(hint()).toBeNull();
      button.dispatchEvent(new PointerEvent('pointerenter'));
      flushSync();
      expect(hint()?.textContent).toBe('右键打开或关闭 Learning OS');

      // Native hit-test hover state also drives the hint when click-through hides pointer events.
      mocks.hoverHandler?.(false);
      flushSync();
      expect(hint()).toBeNull();
      mocks.hoverHandler?.(true);
      flushSync();
      expect(hint()?.textContent).toBe('左键打开快捷对话');

      const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
      button.dispatchEvent(menu);
      await settle();
      expect(menu.defaultPrevented).toBe(true);
      expect(hint()).toBeNull();
      expect(mocks.mainToggled).toBe(1);
      expect(mocks.sent).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('toggles the main window from the bubble context menu too', async () => {
    mocks.snapshot = { ...snapshot(false), notice: 'done' };
    app = mount(IcePet, { target: document.body });
    await settle(40);
    const bubble = document.querySelector<HTMLButtonElement>('.pet-bubble')!;
    expect(bubble).not.toBeNull();

    const menu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    bubble.dispatchEvent(menu);
    await settle();
    expect(menu.defaultPrevented).toBe(true);
    expect(mocks.mainToggled).toBe(1);
    expect(mocks.sent).toEqual([]);
  });

  it('reports only the interactive pet, bubble and hide regions', async () => {
    const rectsByClass: Record<string, DOMRect> = {
      'pet-button': new DOMRect(40, 54, 84, 160),
      'pet-hide': new DOMRect(114, 60, 20, 20),
      'pet-bubble': new DOMRect(20, 18, 120, 28)
    };
    const original = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      const classList = (this as Element).classList;
      for (const [name, rect] of Object.entries(rectsByClass)) {
        if (classList.contains(name)) return rect;
      }
      return new DOMRect(0, 0, 0, 0);
    };
    try {
      app = mount(IcePet, { target: document.body });
      await settle(40);
      const latest = () => mocks.hitRects.at(-1) ?? [];
      expect(latest()).toEqual([
        { x: 40, y: 54, width: 84, height: 160 },
        { x: 114, y: 60, width: 20, height: 20 }
      ]);

      mocks.patchHandler?.({
        epoch: 1,
        seq: 2,
        kind: 'snapshot',
        snapshot: { ...snapshot(false), seq: 2, notice: 'done' }
      });
      await settle(40);
      expect(latest()).toContainEqual({ x: 20, y: 18, width: 120, height: 28 });

      const bubble = document.querySelector<HTMLElement>('.pet-bubble')!;
      bubble.click();
      await settle();
      expect(mocks.sent).toEqual([{ type: 'open_panel' }]);
    } finally {
      Element.prototype.getBoundingClientRect = original;
    }
  });
});
