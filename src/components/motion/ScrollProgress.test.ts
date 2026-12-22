import { afterEach, describe, expect, it } from 'vitest';
import { cleanupMounted, installMatchMedia, renderComponent } from './motion.test-helpers';
import ScrollProgress, {
  clampProgress,
  computeScrollProgress
} from './ScrollProgress.svelte';

let restoreMedia: (() => void) | null = null;

afterEach(() => {
  restoreMedia?.();
  restoreMedia = null;
  cleanupMounted();
});

describe('ScrollProgress', () => {
  it('renders an accessible progressbar driven by the value prop', () => {
    restoreMedia = installMatchMedia(false);
    const host = renderComponent(ScrollProgress, { value: 0.5, label: '学习进度' });
    const root = host.querySelector<HTMLElement>('[data-motion="scroll-progress"]');
    const bar = host.querySelector<HTMLElement>('.motion-scroll-bar');
    expect(root?.getAttribute('role')).toBe('progressbar');
    expect(root?.getAttribute('aria-label')).toBe('学习进度');
    expect(root?.getAttribute('aria-valuemin')).toBe('0');
    expect(root?.getAttribute('aria-valuemax')).toBe('100');
    expect(root?.getAttribute('aria-valuenow')).toBe('50');
    expect(bar?.getAttribute('style')).toContain('scaleX(0.5)');
    expect(bar?.getAttribute('aria-hidden')).toBe('true');
    expect(root?.getAttribute('data-reduced')).toBe('false');
  });

  it('clamps out-of-range and invalid values', () => {
    restoreMedia = installMatchMedia(false);
    const host = renderComponent(ScrollProgress, { value: 2 });
    const root = host.querySelector<HTMLElement>('[data-motion="scroll-progress"]');
    expect(root?.getAttribute('aria-valuenow')).toBe('100');
    expect(clampProgress(-1)).toBe(0);
    expect(clampProgress(Number.NaN)).toBe(0);
  });

  it('marks reduced motion and measures a scroll container', () => {
    restoreMedia = installMatchMedia(true);
    const host = renderComponent(ScrollProgress, { value: 0.25 });
    const root = host.querySelector<HTMLElement>('[data-motion="scroll-progress"]');
    expect(root?.getAttribute('data-reduced')).toBe('true');
    expect(root?.getAttribute('aria-valuenow')).toBe('25');

    const scroller = document.createElement('div');
    Object.defineProperty(scroller, 'scrollHeight', { configurable: true, value: 1000 });
    Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 200 });
    Object.defineProperty(scroller, 'scrollTop', { configurable: true, value: 400 });
    expect(computeScrollProgress(scroller)).toBe(0.5);
  });
});
