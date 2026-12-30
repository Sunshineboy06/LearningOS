import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { IceDeskIntent, IceDeskPatch, IceDeskSnapshot } from '../../../lib';

const mocks = vi.hoisted(() => ({
  snapshot: null as IceDeskSnapshot | null,
  sent: [] as IceDeskIntent[],
  mainToggled: 0,
  scaleCalls: [] as number[],
  drag: vi.fn(async () => true),
  dragEnd: null as (() => void) | null,
  moved: null as ((x: number, y: number) => void) | null,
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
  listenPetMove: async (fn: (x: number, y: number) => void) => { mocks.moved = fn; return () => { mocks.moved = null; }; },
  listenPetDragEnd: async (fn: () => void) => { mocks.dragEnd = fn; return () => { mocks.dragEnd = null; }; },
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
  setIceDeskPetScale: async (scale: number, options?: { windowScale?: number; persist?: boolean }) => {
    mocks.scaleCalls.push(scale);
    return {
      hidden: false,
      petScale: scale,
      petWindowScale: options?.windowScale ?? scale,
      petAnchorOffsetX: 0,
      petAnchorOffsetY: 0,
      panelOpen: false
    };
  },
  setIceDeskHitRects: async (rects: Array<{ x: number; y: number; width: number; height: number }>) => {
    mocks.hitRects.push(rects);
  },
  startPetDrag: mocks.drag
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
  mocks.scaleCalls = [];
  mocks.hitRects = [];
  mocks.patchHandler = null;
  mocks.hoverHandler = null;
  mocks.dragEnd = null;
  mocks.drag.mockReset();
  mocks.drag.mockResolvedValue(true);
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

describe('Cloud Ice interactions', () => {
  const pose = () => document.querySelector('canvas')?.dataset.sprite;
  it('responds to hover, the open panel, approval and errors without masking work', async () => {
    app = mount(IcePet, { target: document.body });
    await settle(40);
    expect(pose()).toBe('idle');
    mocks.hoverHandler?.(true);
    flushSync();
    expect(pose()).toBe('eye');
    for (const [i, motion] of (['idle', 'think', 'tool', 'talk', 'celebrate', 'done', 'idle'] as const).entries()) {
      const seq = i + 2;
      mocks.patchHandler?.({ epoch: 1, seq, kind: 'snapshot', snapshot: {
        ...snapshot(true), seq, motion, notice: i === 6 ? 'error' : undefined
      } });
      flushSync();
      expect(pose()).toBe(['listen', 'think', 'read', 'talk', 'celebrate', 'nod', 'question'][i]);
    }
  });

  it('does not wave when native hover repeats while the pointer is down', async () => {
    vi.useFakeTimers();
    try {
      app = mount(IcePet, { target: document.body });
      await vi.advanceTimersByTimeAsync(80);
      mocks.hoverHandler?.(true);
      document.querySelector('.pet-button')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse', button: 0, buttons: 1, pointerId: 5 }));
      mocks.hoverHandler?.(true);
      await vi.advanceTimersByTimeAsync(500);
      expect(pose()).toBe('idle');
    } finally { vi.useRealTimers(); }
  });

  it('greets once on a deliberate hover and yields to a task', async () => {
    vi.useFakeTimers();
    try {
      app = mount(IcePet, { target: document.body });
      await vi.advanceTimersByTimeAsync(80);
      mocks.hoverHandler?.(true);
      await vi.advanceTimersByTimeAsync(400);
      expect(pose()).toBe('hello');
      await vi.advanceTimersByTimeAsync(3700);
      expect(pose()).toBe('eye');
      mocks.hoverHandler?.(false);
      flushSync();
      mocks.hoverHandler?.(true);
      await vi.advanceTimersByTimeAsync(400);
      expect(pose()).toBe('hello');
      mocks.patchHandler?.({ epoch: 1, seq: 2, kind: 'snapshot', snapshot: {
        ...snapshot(false), seq: 2, motion: 'think'
      } });
      flushSync();
      expect(pose()).toBe('think');
    } finally { vi.useRealTimers(); }
  });

  it('waves a welcome and performs the outfit signature action once on desktop startup', async () => {
    localStorage.setItem('lo.ice.pet.skin', 'bear');
    vi.useFakeTimers();
    try {
      app = mount(IcePet, { target: document.body });
      await vi.advanceTimersByTimeAsync(80);
      expect(pose()).toBe('idle');
      await vi.advanceTimersByTimeAsync(700);
      expect(pose()).toBe('hello');
      await vi.advanceTimersByTimeAsync(3600);
      expect(pose()).toBe('signature');
      await vi.advanceTimersByTimeAsync(3000);
      expect(pose()).toBe('idle');
      await vi.advanceTimersByTimeAsync(5000);
      expect(pose()).toBe('idle');
    } finally { vi.useRealTimers(); }
  });

  it('only waves on startup for the cloud outfit', async () => {
    vi.useFakeTimers();
    try {
      app = mount(IcePet, { target: document.body });
      await vi.advanceTimersByTimeAsync(80);
      await vi.advanceTimersByTimeAsync(700);
      expect(pose()).toBe('hello');
      await vi.advanceTimersByTimeAsync(3600);
      expect(pose()).toBe('idle');
    } finally { vi.useRealTimers(); }
  });

  it('cancels the startup welcome when a task starts and stays idle afterwards', async () => {
    localStorage.setItem('lo.ice.pet.skin', 'sakura');
    vi.useFakeTimers();
    try {
      app = mount(IcePet, { target: document.body });
      await vi.advanceTimersByTimeAsync(80);
      await vi.advanceTimersByTimeAsync(700);
      expect(pose()).toBe('hello');
      mocks.patchHandler?.({ epoch: 1, seq: 2, kind: 'snapshot', snapshot: {
        ...snapshot(false), seq: 2, motion: 'think'
      } });
      flushSync();
      expect(pose()).toBe('think');
      mocks.patchHandler?.({ epoch: 1, seq: 3, kind: 'snapshot', snapshot: {
        ...snapshot(false), seq: 3, motion: 'idle'
      } });
      flushSync();
      expect(pose()).toBe('idle');
      await vi.advanceTimersByTimeAsync(4000);
      expect(pose()).toBe('idle');
    } finally { vi.useRealTimers(); }
  });

  it('does not auto-greet with reduced motion', async () => {
    localStorage.setItem('lo.ice.pet.skin', 'bear');
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      onchange: null,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent() { return false; }
    }));
    vi.useFakeTimers();
    try {
      app = mount(IcePet, { target: document.body });
      await vi.advanceTimersByTimeAsync(80);
      await vi.advanceTimersByTimeAsync(5000);
      expect(pose()).toBe('idle');
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it('settles after one completion and leaves the panel listening', async () => {
    mocks.snapshot = { ...snapshot(true), motion: 'done' };
    vi.useFakeTimers();
    try {
      app = mount(IcePet, { target: document.body });
      await vi.advanceTimersByTimeAsync(80);
      flushSync();
      expect(pose()).toBe('nod');
      await vi.advanceTimersByTimeAsync(2700);
      flushSync();
      expect(pose()).toBe('listen');
    } finally {
      vi.useRealTimers();
    }
  });

  it('unwinds a rejected drag and ignores unrelated window moves', async () => {
    mocks.drag.mockRejectedValueOnce(new Error('unavailable'));
    app = mount(IcePet, { target: document.body });
    await settle(40);
    const button = document.querySelector<HTMLButtonElement>('.pet-button')!;
    for (const [type, clientX] of [['pointerdown', 30], ['pointermove', 10]] as const) {
      button.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, clientX }));
    }
    await settle();
    mocks.moved?.(0, 0);
    mocks.moved?.(120, 0);
    flushSync();
    expect(pose()).toBe('idle');
    expect(mocks.sent).toEqual([]);
  });

  it('uses native movement after capture cancellation and settles on the latest task', async () => {
    app = mount(IcePet, { target: document.body });
    await settle(40);
    const button = document.querySelector<HTMLButtonElement>('.pet-button')!;
    const pointer = (type: string, clientX: number) => {
      button.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 4, clientX }));
      flushSync();
    };
    pointer('pointerdown', 50);
    pointer('pointermove', 54);
    expect(pose()).toBe('idle');
    pointer('pointermove', 62);
    expect(pose()).toBe('walk');
    pointer('pointercancel', 62);
    mocks.moved?.(200, 100);
    mocks.moved?.(140, 110);
    mocks.patchHandler?.({epoch: 1, seq: 2, kind: 'snapshot', snapshot: {...snapshot(false), seq: 2, motion: 'talk'}});
    flushSync();
    expect(pose()).toBe('walk');
    expect(document.querySelector('canvas')?.dataset.direction).toBe('left');
    button.click();
    expect(mocks.sent).toEqual([]);
    await settle(340);
    expect(pose()).toBe('talk');
  });
});

describe('Ice click feedback', () => {
  it('jumps without delaying the intent and lands on the updated state', async () => {
    app = mount(IcePet, { target: document.body });
    await settle(40);
    const button = document.querySelector<HTMLButtonElement>('.pet-button')!;
    button.click();
    expect(mocks.sent).toEqual([{ type: 'open_panel' }]);
    mocks.patchHandler?.({kind: 'snapshot', epoch: 1, seq: 2, snapshot: {...snapshot(true), seq: 2}});
    flushSync();
    expect(document.querySelector('canvas')?.dataset.sprite).toBe('jump');
    await settle(640);
    expect(document.querySelector('canvas')?.dataset.sprite).toBe('listen');
  });

  it('keeps the approval pose and ignores bubble and right clicks for motion feedback', async () => {
    mocks.snapshot = { ...snapshot(false), notice: 'approval' };
    app = mount(IcePet, { target: document.body });
    await settle(40);
    const button = document.querySelector<HTMLButtonElement>('.pet-button')!;
    button.dispatchEvent(new MouseEvent('contextmenu', {bubbles: true}));
    document.querySelector<HTMLButtonElement>('.pet-bubble')!.click();
    flushSync();
    expect(button.classList.contains('is-tapped')).toBe(false);
    button.click();
    flushSync();
    expect(button.classList.contains('is-tapped')).toBe(true);
    expect(document.querySelector('canvas')?.dataset.sprite).toBe('question');
  });

  it('recovers cleanly when native drag returns false or finishes via drag-end, and syncs hover visibility for the hide button', async () => {
    mocks.drag.mockResolvedValueOnce(false);
    app = mount(IcePet, { target: document.body });
    await settle(40);
    const root = document.querySelector<HTMLElement>('[data-ice-pet-window]')!;
    const button = document.querySelector<HTMLButtonElement>('.pet-button')!;

    // Hide button follows explicit native hover state instead of sticky CSS :hover.
    expect(root.classList.contains('is-hovered')).toBe(false);
    mocks.hoverHandler?.(true);
    flushSync();
    expect(root.classList.contains('is-hovered')).toBe(true);
    mocks.hoverHandler?.(false);
    flushSync();
    expect(root.classList.contains('is-hovered')).toBe(false);

    // Quick release before IPC: startPetDrag resolves false -> drag unwinds cleanly.
    button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 7, clientX: 40 }));
    button.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 7, clientX: 60 }));
    await settle();
    expect(mocks.drag).toHaveBeenCalledTimes(1);
    expect(root.classList.contains('is-dragging')).toBe(false);

    // Subsequent drag succeeds and clears dragging state on native drag-end event.
    button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 8, clientX: 40 }));
    button.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerId: 8, clientX: 60 }));
    flushSync();
    expect(mocks.drag).toHaveBeenCalledTimes(2);
    expect(root.classList.contains('is-dragging')).toBe(true);
    mocks.dragEnd?.();
    await settle(300);
    expect(root.classList.contains('is-dragging')).toBe(false);
  });

  it('scales linearly with Ctrl+wheel and resets with Ctrl+0 while ignoring plain wheel events', async () => {
    const makeWheel = (deltaY: number, ctrlKey: boolean) => {
      const event = new WheelEvent('wheel', { deltaY, ctrlKey, cancelable: true, bubbles: true });
      if (event.ctrlKey !== ctrlKey) {
        Object.defineProperty(event, 'ctrlKey', { value: ctrlKey });
      }
      return event;
    };
    app = mount(IcePet, { target: document.body });
    await settle(40);
    const root = document.querySelector<HTMLElement>('[data-ice-pet-window]')!;

    // Plain wheel without Ctrl does not scale the pet.
    const plain = makeWheel(-120, false);
    root.dispatchEvent(plain);
    flushSync();
    expect(plain.defaultPrevented).toBe(false);
    expect(root.style.getPropertyValue('--pet-scale').trim()).toBe('1');
    expect(mocks.scaleCalls).toEqual([]);

    // Ctrl + wheel up grows linearly (no preset snapping) and prevents default webview zoom.
    // Continuous wheel bursts pre-expand once and commit only after scrolling settles.
    const grow = makeWheel(-120, true);
    root.dispatchEvent(grow);
    flushSync();
    expect(grow.defaultPrevented).toBe(true);
    expect(Number(root.style.getPropertyValue('--pet-scale'))).toBeGreaterThan(1);
    expect(document.querySelector('[data-pet-scale-hint]')?.textContent).toContain('%');

    root.dispatchEvent(makeWheel(-120, true));
    root.dispatchEvent(makeWheel(-120, true));
    flushSync();
    // Only the initial pre-expansion IPC fires during the burst; no per-tick window resize spam.
    expect(mocks.scaleCalls.length).toBeLessThanOrEqual(1);

    await settle(320);
    const grew = Number(root.style.getPropertyValue('--pet-scale'));
    expect(grew).toBeGreaterThan(1.1);
    expect(grew).toBeLessThan(1.3);
    expect(mocks.scaleCalls.at(-1)).toBeCloseTo(grew, 2);

    // Ctrl + wheel down shrinks linearly without firing resize spam mid-gesture.
    const callsBeforeShrink = mocks.scaleCalls.length;
    const shrink = makeWheel(200, true);
    root.dispatchEvent(shrink);
    flushSync();
    expect(mocks.scaleCalls.length).toBe(callsBeforeShrink);
    await settle(320);
    const shrunk = Number(root.style.getPropertyValue('--pet-scale'));
    expect(shrunk).toBeLessThan(grew);

    // Ctrl + 0 restores default 100% and persists immediately.
    const reset = new KeyboardEvent('keydown', { key: '0', ctrlKey: true, cancelable: true, bubbles: true });
    if (!reset.ctrlKey) Object.defineProperty(reset, 'ctrlKey', { value: true });
    window.dispatchEvent(reset);
    flushSync();
    expect(reset.defaultPrevented).toBe(true);
    await settle(260);
    expect(Number(root.style.getPropertyValue('--pet-scale'))).toBeCloseTo(1, 2);
    expect(mocks.scaleCalls.at(-1)).toBe(1);
  });
});
