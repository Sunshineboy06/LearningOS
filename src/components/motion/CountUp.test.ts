import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { cleanupMounted, installMatchMedia, renderComponent } from './motion.test-helpers';
import CountUp from './CountUp.svelte';

let restoreMedia: (() => void) | null = null;

afterEach(() => {
  restoreMedia?.();
  restoreMedia = null;
  vi.unstubAllGlobals();
  cleanupMounted();
});

describe('CountUp', () => {
  it('shows the final value immediately under reduced motion', () => {
    restoreMedia = installMatchMedia(true);
    const host = renderComponent(CountUp, {
      value: 1280,
      from: 0,
      prefix: '',
      suffix: ' 词',
      label: '已背单词 1280'
    });
    const root = host.querySelector<HTMLElement>('[data-motion="count-up"]');
    expect(root?.textContent?.trim()).toBe('1280 词');
    expect(root?.getAttribute('role')).toBe('img');
    expect(root?.getAttribute('aria-label')).toBe('已背单词 1280');
    expect(root?.getAttribute('data-reduced')).toBe('true');
    expect(root?.getAttribute('data-target')).toBe('1280');
  });

  it('animates with requestAnimationFrame and lands on the target value', () => {
    restoreMedia = installMatchMedia(false);
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      frames.push(cb);
      return frames.length;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    const host = renderComponent(CountUp, { value: 100, from: 0, duration: 100 });
    const root = host.querySelector<HTMLElement>('[data-motion="count-up"]');
    expect(root?.getAttribute('data-reduced')).toBe('false');
    expect(frames.length).toBeGreaterThan(0);
    const run = frames[frames.length - 1];
    run(performance.now() + 500);
    flushSync();
    expect(root?.textContent?.trim()).toBe('100');
  });

  it('formats decimals, prefix and suffix', () => {
    restoreMedia = installMatchMedia(true);
    const host = renderComponent(CountUp, {
      value: 42.5,
      decimals: 1,
      prefix: '约 ',
      suffix: ' 分钟',
      duration: 0
    });
    const root = host.querySelector<HTMLElement>('[data-motion="count-up"]');
    expect(root?.textContent?.trim()).toBe('约 42.5 分钟');
  });
});
