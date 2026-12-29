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
  if (originalWidth) Object.defineProperty(window, 'innerWidth', originalWidth);
  if (originalHeight) Object.defineProperty(window, 'innerHeight', originalHeight);
  vi.restoreAllMocks();
});

describe('MobileReaderIceDock', () => {
  it('默认半隐藏在屏幕右侧，轻点直接唤起 Ice', () => {
    const onTap = vi.fn();
    const target = mountDock(onTap);
    const dock = target.querySelector<HTMLElement>('[data-region="reader-ice-dock"]')!;
    expect(dock.dataset.side).toBe('right');
    const pos = parseTransform(dock);
    expect(pos.x).toBe(356);
    expect(pos.x + 60).toBeGreaterThan(390);
    expect(pos.x).toBeLessThan(390);

    const orb = setupOrb(target);
    firePointer(orb, 'pointerdown', 372, 350);
    firePointer(orb, 'pointerup', 372, 350);
    flushSync();
    expect(onTap).toHaveBeenCalledTimes(1);
  });

  it('轻点时有手指小幅抖动仍一次打开聊天框并带上冰球位置，不改变停靠状态', () => {
    const onTap = vi.fn();
    const target = mountDock(onTap);
    const dock = target.querySelector<HTMLElement>('[data-region="reader-ice-dock"]')!;
    const before = parseTransform(dock);
    const orb = setupOrb(target);

    // 6px 以内：IceFloatingOrb 直接按轻点处理。
    firePointer(orb, 'pointerdown', 372, 350);
    firePointer(orb, 'pointermove', 368, 354);
    firePointer(orb, 'pointerup', 368, 354);
    flushSync();
    expect(onTap).toHaveBeenCalledTimes(1);
    expect(onTap.mock.calls[0]?.[0]).toMatchObject({ x: 386, y: expect.any(Number) });
    expect(parseTransform(dock)).toEqual(before);

    // 12–16px：已进入拖动判定，但仍在轻点容差内，同样一次打开。
    firePointer(orb, 'pointerdown', 372, 350);
    firePointer(orb, 'pointermove', 360, 354);
    firePointer(orb, 'pointerup', 360, 354);
    flushSync();
    expect(onTap).toHaveBeenCalledTimes(2);
    expect(parseTransform(dock)).toEqual(before);
    expect(localStorage.getItem('lo.mobile.reader.iceDock.v1')).toBeNull();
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

    expect(target.querySelector('[data-region="reader-ice-dock"]')).not.toBeNull();
    expect(target.querySelector('.m-tablet-orb-corner')?.classList.contains('is-hidden')).toBe(true);

    const orb = setupOrb(target);
    firePointer(orb, 'pointerdown', 1010, 340);
    firePointer(orb, 'pointerup', 1010, 340);
    flushSync();
    expect(onIceTap).toHaveBeenCalledTimes(1);
  });
});
