import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import MobileReaderIceDock from './MobileReaderIceDock.svelte';
import MobileNav from '../MobileNav.svelte';

let app: ReturnType<typeof mount> | null = null;
const originalWidth = Object.getOwnPropertyDescriptor(window, 'innerWidth');
const originalHeight = Object.getOwnPropertyDescriptor(window, 'innerHeight');

function setViewport(width: number, height: number) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: height });
}

function mountDock(onTap: () => void) {
  if (app) {
    unmount(app);
    app = null;
  }
  document.body.innerHTML = '';
  const target = document.createElement('div');
  document.body.appendChild(target);
  app = mount(MobileReaderIceDock, { target, props: { onTap } });
  flushSync();
  return target;
}

function parseTransform(el: HTMLElement): { x: number; y: number } {
  const match = el.style.transform.match(/translate3d\((-?[\d.]+)px,\s*(-?[\d.]+)px/);
  if (!match) throw new Error(`unexpected transform: ${el.style.transform}`);
  return { x: Number(match[1]), y: Number(match[2]) };
}

function firePointer(orb: HTMLButtonElement, type: string, clientX: number, clientY: number) {
  const event = new Event(type, { bubbles: true });
  Object.assign(event, { pointerId: 7, clientX, clientY });
  orb.dispatchEvent(event);
}

function setupOrb(target: HTMLElement) {
  const orb = target.querySelector<HTMLButtonElement>('.ice-orb')!;
  orb.setPointerCapture = vi.fn();
  return orb;
}

beforeEach(() => {
  localStorage.clear();
  setViewport(390, 844);
});

afterEach(() => {
  if (app) {
    unmount(app);
    app = null;
  }
  document.body.innerHTML = '';
  localStorage.clear();
  delete (window as unknown as { __LO_ANDROID__?: unknown }).__LO_ANDROID__;
  if (originalWidth) Object.defineProperty(window, 'innerWidth', originalWidth);
  if (originalHeight) Object.defineProperty(window, 'innerHeight', originalHeight);
  vi.restoreAllMocks();
});

describe('MobileReaderIceDock', () => {
  it('默认半隐藏在屏幕右侧，轻点先完整露出，再点一次才唤起 Ice', () => {
    const onTap = vi.fn();
    const target = mountDock(onTap);
    const dock = target.querySelector<HTMLElement>('[data-region="reader-ice-dock"]')!;
    expect(dock.dataset.side).toBe('right');
    expect(dock.dataset.revealed).toBe('false');
    const pos = parseTransform(dock);
    expect(pos.x).toBe(356);
    expect(pos.x + 60).toBeGreaterThan(390);
    expect(pos.x).toBeLessThan(390);

    const orb = setupOrb(target);
    firePointer(orb, 'pointerdown', 372, 350);
    firePointer(orb, 'pointerup', 372, 350);
    flushSync();
    expect(onTap).not.toHaveBeenCalled();
    expect(dock.dataset.revealed).toBe('true');
    expect(parseTransform(dock).x).toBe(330);
    expect(orb.getAttribute('aria-label')).toContain('再点一次');

    firePointer(orb, 'pointerdown', 372, 350);
    firePointer(orb, 'pointerup', 372, 350);
    flushSync();
    expect(onTap).toHaveBeenCalledTimes(1);
    expect(onTap.mock.calls[0]?.[0]).toMatchObject({ x: 360, y: expect.any(Number) });
    expect(dock.dataset.revealed).toBe('false');
    expect(parseTransform(dock).x).toBe(356);
  });

  it('轻点时有手指小幅抖动仍按轻点处理，二次确认后才打开聊天框且不改变停靠状态', () => {
    const onTap = vi.fn();
    const target = mountDock(onTap);
    const dock = target.querySelector<HTMLElement>('[data-region="reader-ice-dock"]')!;
    const before = parseTransform(dock);
    const orb = setupOrb(target);

    // 6px 以内：IceFloatingOrb 直接按轻点处理，第一次只展开。
    firePointer(orb, 'pointerdown', 372, 350);
    firePointer(orb, 'pointermove', 368, 354);
    firePointer(orb, 'pointerup', 368, 354);
    flushSync();
    expect(onTap).not.toHaveBeenCalled();
    expect(dock.dataset.revealed).toBe('true');

    // 再点一次才打开，且停靠状态不变。
    firePointer(orb, 'pointerdown', 368, 354);
    firePointer(orb, 'pointermove', 366, 356);
    firePointer(orb, 'pointerup', 366, 356);
    flushSync();
    expect(onTap).toHaveBeenCalledTimes(1);
    expect(onTap.mock.calls[0]?.[0]).toMatchObject({ x: 360, y: expect.any(Number) });
    expect(parseTransform(dock)).toEqual(before);

    // 12–16px：已进入拖动判定，但仍在轻点容差内，同样走二次确认。
    firePointer(orb, 'pointerdown', 372, 350);
    firePointer(orb, 'pointermove', 360, 354);
    firePointer(orb, 'pointerup', 360, 354);
    flushSync();
    expect(onTap).toHaveBeenCalledTimes(1);
    expect(dock.dataset.revealed).toBe('true');

    firePointer(orb, 'pointerdown', 372, 350);
    firePointer(orb, 'pointermove', 360, 354);
    firePointer(orb, 'pointerup', 360, 354);
    flushSync();
    expect(onTap).toHaveBeenCalledTimes(2);
    expect(parseTransform(dock)).toEqual(before);
    expect(localStorage.getItem('lo.mobile.reader.iceDock.v1')).toBeNull();
  });

  it('露出后超过确认时间会自动收回，避免一直挡住正文', () => {
    vi.useFakeTimers();
    try {
      const onTap = vi.fn();
      const target = mountDock(onTap);
      const dock = target.querySelector<HTMLElement>('[data-region="reader-ice-dock"]')!;
      const orb = setupOrb(target);

      firePointer(orb, 'pointerdown', 372, 350);
      firePointer(orb, 'pointerup', 372, 350);
      flushSync();
      expect(dock.dataset.revealed).toBe('true');
      expect(parseTransform(dock).x).toBe(330);

      vi.advanceTimersByTime(3199);
      flushSync();
      expect(dock.dataset.revealed).toBe('true');

      vi.advanceTimersByTime(1);
      flushSync();
      expect(dock.dataset.revealed).toBe('false');
      expect(parseTransform(dock).x).toBe(356);

      // 收回后需要重新两次轻点才能打开。
      firePointer(orb, 'pointerdown', 372, 350);
      firePointer(orb, 'pointerup', 372, 350);
      flushSync();
      expect(onTap).not.toHaveBeenCalled();
      firePointer(orb, 'pointerdown', 372, 350);
      firePointer(orb, 'pointerup', 372, 350);
      flushSync();
      expect(onTap).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('长按半隐藏球不展开也不误开对话框', () => {
    vi.useFakeTimers();
    try {
      const onTap = vi.fn();
      const target = mountDock(onTap);
      const dock = target.querySelector<HTMLElement>('[data-region="reader-ice-dock"]')!;
      const orb = setupOrb(target);

      firePointer(orb, 'pointerdown', 372, 350);
      vi.advanceTimersByTime(600);
      firePointer(orb, 'pointerup', 372, 350);
      flushSync();
      expect(dock.dataset.revealed).toBe('false');
      expect(onTap).not.toHaveBeenCalled();
      expect(parseTransform(dock).x).toBe(356);
    } finally {
      vi.useRealTimers();
    }
  });

  it('垂直拖动后松手仍吸附在最近侧边，并记住高度', () => {
    const onTap = vi.fn();
    const target = mountDock(onTap);
    const dock = target.querySelector<HTMLElement>('[data-region="reader-ice-dock"]')!;
    const before = parseTransform(dock);
    const orb = setupOrb(target);

    firePointer(orb, 'pointerdown', 372, 350);
    firePointer(orb, 'pointermove', 372, 450);
    flushSync();
    expect(dock.classList.contains('is-snapping')).toBe(false);
    expect(parseTransform(dock).y).toBeCloseTo(before.y + 100, 0);

    firePointer(orb, 'pointerup', 372, 450);
    flushSync();
    expect(dock.classList.contains('is-snapping')).toBe(true);
    expect(dock.dataset.side).toBe('right');
    const after = parseTransform(dock);
    expect(after.x).toBe(356);
    expect(after.y).toBeCloseTo(before.y + 100, 0);
    expect(onTap).not.toHaveBeenCalled();
    const saved = JSON.parse(localStorage.getItem('lo.mobile.reader.iceDock.v1') ?? '{}');
    expect(saved.side).toBe('right');
    expect(saved.ratio).toBeGreaterThan(0.42);
  });

  it('拖到另一侧边缘松手只吸附换边，拖出到屏幕中间松手直接打开 Ice', () => {
    const onTap = vi.fn();
    const target = mountDock(onTap);
    const dock = target.querySelector<HTMLElement>('[data-region="reader-ice-dock"]')!;
    const orb = setupOrb(target);

    // 从右侧拖到左侧边缘：吸附到左边且不打开。
    firePointer(orb, 'pointerdown', 372, 350);
    firePointer(orb, 'pointermove', 30, 360);
    firePointer(orb, 'pointerup', 30, 360);
    flushSync();
    expect(dock.dataset.side).toBe('left');
    expect(parseTransform(dock).x).toBe(-26);
    expect(onTap).not.toHaveBeenCalled();

    // 再从左侧拖出到屏幕中间：松手直接唤醒。
    firePointer(orb, 'pointerdown', 10, 360);
    firePointer(orb, 'pointermove', 190, 360);
    firePointer(orb, 'pointerup', 190, 360);
    flushSync();
    expect(onTap).toHaveBeenCalledTimes(1);
  });

  it('把侧边球所在区域同步给原生手势排除区，换边时更新并在卸载时清空', () => {
    const exclusion = vi.fn();
    (window as unknown as { __LO_ANDROID__?: unknown }).__LO_ANDROID__ = {
      setSystemGestureExclusion: exclusion
    };
    const onTap = vi.fn();
    const target = mountDock(onTap);
    const dock = target.querySelector<HTMLElement>('[data-region="reader-ice-dock"]')!;
    const orb = setupOrb(target);

    const rightRects = JSON.parse(String(exclusion.mock.calls.at(-1)?.[0] ?? '[]'));
    expect(rightRects).toHaveLength(1);
    expect(rightRects[0].x).toBeLessThanOrEqual(356);
    expect(rightRects[0].x + rightRects[0].width).toBeGreaterThanOrEqual(390);
    expect(rightRects[0].height).toBeGreaterThanOrEqual(60);

    firePointer(orb, 'pointerdown', 372, 350);
    firePointer(orb, 'pointermove', 30, 360);
    firePointer(orb, 'pointerup', 30, 360);
    flushSync();
    expect(dock.dataset.side).toBe('left');
    const leftRects = JSON.parse(String(exclusion.mock.calls.at(-1)?.[0] ?? '[]'));
    expect(leftRects[0].x).toBe(0);
    expect(leftRects[0].width).toBeGreaterThanOrEqual(34);

    unmount(app!);
    app = null;
    expect(exclusion.mock.calls.at(-1)?.[0]).toBe('[]');
  });
});

describe('MobileNav 阅读页 Ice 圆球', () => {
  it('阅读沉浸时显示侧边半隐藏圆球并隐藏平板右下角原圆球', () => {
    setViewport(1024, 768);
    const onIceTap = vi.fn();
    if (app) {
      unmount(app);
      app = null;
    }
    document.body.innerHTML = '';
    const target = document.createElement('div');
    document.body.appendChild(target);
    app = mount(MobileNav, {
      target,
      props: {
        formFactor: 'tablet-landscape',
        route: 'reading',
        immersive: true,
        onNavigate: vi.fn(),
        onIceTap,
        onIceVoiceStart: vi.fn(),
        onIceVoiceEnd: vi.fn()
      }
    });
    flushSync();

    const dock = target.querySelector<HTMLElement>('[data-region="reader-ice-dock"]')!;
    expect(dock).not.toBeNull();
    expect(target.querySelector('.m-tablet-orb-corner')?.classList.contains('is-hidden')).toBe(true);

    const orb = setupOrb(dock);
    firePointer(orb, 'pointerdown', 1010, 340);
    firePointer(orb, 'pointerup', 1010, 340);
    flushSync();
    expect(onIceTap).not.toHaveBeenCalled();

    firePointer(orb, 'pointerdown', 1010, 340);
    firePointer(orb, 'pointerup', 1010, 340);
    flushSync();
    expect(onIceTap).toHaveBeenCalledTimes(1);
  });
});
