import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import MobileGlassScrollSlider from './MobileGlassScrollSlider.svelte';
import {
  computeScrollSliderGeometry,
  SCROLL_SLIDER_MAX_LENGTH,
  SCROLL_SLIDER_MIN_LENGTH,
  SCROLL_SLIDER_THICKNESS
} from './glassScrollSlider';

const VIEWPORT = { width: 390, height: 844 };

function metrics(overrides: Partial<Record<string, number>> = {}) {
  return {
    scrollTop: 0,
    scrollHeight: 4000,
    clientHeight: 844,
    scrollLeft: 0,
    scrollWidth: 390,
    clientWidth: 390,
    ...overrides
  };
}

describe('液态玻璃滚动滑块几何', () => {
  it('页面纵向滚动时显示贴近右边缘的短小滑块', () => {
    const geometry = computeScrollSliderGeometry(
      'vertical',
      metrics(),
      { top: 0, left: 0, right: 390, bottom: 844 },
      VIEWPORT
    );
    expect(geometry).not.toBeNull();
    expect(geometry!.orientation).toBe('vertical');
    expect(geometry!.length).toBeGreaterThanOrEqual(SCROLL_SLIDER_MIN_LENGTH);
    expect(geometry!.length).toBeLessThanOrEqual(SCROLL_SLIDER_MAX_LENGTH);
    expect(geometry!.thickness).toBe(SCROLL_SLIDER_THICKNESS);
    expect(geometry!.x).toBe(390 - 4 - SCROLL_SLIDER_THICKNESS);
    expect(geometry!.y).toBe(4);
  });

  it('滚动中段和底部时滑块沿轨道推进且停在底边内', () => {
    const rect = { top: 0, left: 0, right: 390, bottom: 844 };
    const middle = computeScrollSliderGeometry(
      'vertical',
      metrics({ scrollTop: 1578, scrollHeight: 4000 }),
      rect,
      VIEWPORT
    );
    const end = computeScrollSliderGeometry(
      'vertical',
      metrics({ scrollTop: 3156, scrollHeight: 4000 }),
      rect,
      VIEWPORT
    );
    expect(middle).not.toBeNull();
    expect(end).not.toBeNull();
    expect(middle!.progress).toBeCloseTo(0.5, 2);
    expect(end!.progress).toBe(1);
    expect(middle!.y).toBeGreaterThan(4);
    expect(end!.y + end!.length).toBe(844 - 4);
  });

  it('内部滚动容器按自身可见边界定位滑块', () => {
    const geometry = computeScrollSliderGeometry(
      'vertical',
      metrics({ scrollHeight: 1200, clientHeight: 400, scrollTop: 0 }),
      { top: 100, left: 20, right: 370, bottom: 500 },
      VIEWPORT
    );
    expect(geometry).not.toBeNull();
    expect(geometry!.x).toBe(370 - 4 - SCROLL_SLIDER_THICKNESS);
    expect(geometry!.y).toBe(100 + 4);
    expect(geometry!.length).toBe(SCROLL_SLIDER_MAX_LENGTH);
  });

  it('横向滚动容器在底边显示短小滑块', () => {
    const geometry = computeScrollSliderGeometry(
      'horizontal',
      metrics({ scrollWidth: 900, clientWidth: 350, scrollLeft: 0 }),
      { top: 700, left: 20, right: 370, bottom: 760 },
      VIEWPORT
    );
    expect(geometry).not.toBeNull();
    expect(geometry!.orientation).toBe('horizontal');
    expect(geometry!.x).toBe(20 + 4);
    expect(geometry!.y).toBe(760 - 4 - SCROLL_SLIDER_THICKNESS);
    expect(geometry!.length).toBe(SCROLL_SLIDER_MAX_LENGTH);
  });

  it('不可滚动或完全移出视口时不显示滑块', () => {
    const rect = { top: 0, left: 0, right: 390, bottom: 844 };
    expect(
      computeScrollSliderGeometry('vertical', metrics({ scrollHeight: 844 }), rect, VIEWPORT)
    ).toBeNull();
    expect(
      computeScrollSliderGeometry(
        'vertical',
        metrics(),
        { top: 900, left: 0, right: 390, bottom: 1200 },
        VIEWPORT
      )
    ).toBeNull();
    expect(
      computeScrollSliderGeometry(
        'horizontal',
        metrics({ scrollWidth: 390 }),
        rect,
        VIEWPORT
      )
    ).toBeNull();
  });
});

let mounted: ReturnType<typeof mount> | null = null;

afterEach(() => {
  if (mounted) {
    unmount(mounted);
    mounted = null;
  }
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('MobileGlassScrollSlider 全局监听', () => {
  it('任意滚动容器滚动时展示液态玻璃滑块，停止滚动后淡出', () => {
    vi.useFakeTimers();
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 });

    const target = document.createElement('div');
    document.body.appendChild(target);
    mounted = mount(MobileGlassScrollSlider, { target, props: { routeKey: 'today' } });
    flushSync();

    const scroller = document.createElement('div');
    scroller.style.overflowY = 'auto';
    Object.defineProperties(scroller, {
      clientHeight: { configurable: true, value: 400 },
      scrollHeight: { configurable: true, value: 1200 },
      clientWidth: { configurable: true, value: 350 },
      scrollWidth: { configurable: true, value: 350 },
      scrollTop: { configurable: true, writable: true, value: 200 },
      scrollLeft: { configurable: true, writable: true, value: 0 }
    });
    scroller.getBoundingClientRect = () =>
      ({
        top: 100,
        left: 20,
        right: 370,
        bottom: 500,
        width: 350,
        height: 400,
        x: 20,
        y: 100,
        toJSON: () => ({})
      }) as DOMRect;
    document.body.appendChild(scroller);

    scroller.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(32);
    flushSync();

    const thumb = target.querySelector<HTMLElement>('[data-scroll-slider="vertical"]');
    expect(thumb).not.toBeNull();
    expect(thumb!.classList.contains('is-visible')).toBe(true);
    expect(thumb!.style.transform).toContain('translate3d(');

    vi.advanceTimersByTime(1100);
    flushSync();
    expect(thumb!.classList.contains('is-visible')).toBe(false);
  });

  it('对话卡内部滚动（如打开时聊天列表自动滚到底部）不显示全局滑块', () => {
    vi.useFakeTimers();
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 844 });

    const target = document.createElement('div');
    document.body.appendChild(target);
    mounted = mount(MobileGlassScrollSlider, { target, props: { routeKey: 'today' } });
    flushSync();

    const sheet = document.createElement('div');
    sheet.className = 'm-sheet';
    const scroller = document.createElement('div');
    scroller.className = 'ice-chat-list';
    Object.defineProperties(scroller, {
      clientHeight: { configurable: true, value: 362 },
      scrollHeight: { configurable: true, value: 1056 },
      clientWidth: { configurable: true, value: 386 },
      scrollWidth: { configurable: true, value: 386 },
      scrollTop: { configurable: true, writable: true, value: 694 },
      scrollLeft: { configurable: true, writable: true, value: 0 }
    });
    scroller.getBoundingClientRect = () =>
      ({
        top: 120,
        left: 760,
        right: 1146,
        bottom: 482,
        width: 386,
        height: 362,
        x: 760,
        y: 120,
        toJSON: () => ({})
      }) as DOMRect;
    sheet.appendChild(scroller);
    document.body.appendChild(sheet);

    scroller.dispatchEvent(new Event('scroll'));
    vi.advanceTimersByTime(32);
    flushSync();

    expect(target.querySelector('[data-scroll-slider]')).toBeNull();
  });
});
