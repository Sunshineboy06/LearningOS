import { afterEach, describe, expect, it } from 'vitest';
import { cleanupMounted, installMatchMedia, renderComponent } from './motion.test-helpers';
import SlidingNumber from './SlidingNumber.svelte';

let restoreMedia: (() => void) | null = null;

afterEach(() => {
  restoreMedia?.();
  restoreMedia = null;
  cleanupMounted();
});

describe('SlidingNumber', () => {
  it('renders scrolling digit columns with an accessible number label', () => {
    restoreMedia = installMatchMedia(false);
    const host = renderComponent(SlidingNumber, { value: 42 });
    const root = host.querySelector<HTMLElement>('[data-motion="sliding-number"]');
    expect(root?.getAttribute('role')).toBe('img');
    expect(root?.getAttribute('aria-label')).toBe('42');
    expect(root?.getAttribute('data-reduced')).toBe('false');
    expect(root?.classList.contains('is-reduced')).toBe(false);
    const strips = host.querySelectorAll<HTMLElement>('.motion-slide-strip');
    expect(strips.length).toBe(2);
    expect(strips[0].getAttribute('style')).toContain('translateY(-4em)');
    expect(strips[1].getAttribute('style')).toContain('translateY(-2em)');
  });

  it('turns off the slide transition under reduced motion', () => {
    restoreMedia = installMatchMedia(true);
    const host = renderComponent(SlidingNumber, { value: 7 });
    const root = host.querySelector<HTMLElement>('[data-motion="sliding-number"]');
    expect(root?.getAttribute('data-reduced')).toBe('true');
    expect(root?.classList.contains('is-reduced')).toBe(true);
  });

  it('handles negatives, decimals and labels', () => {
    restoreMedia = installMatchMedia(true);
    const host = renderComponent(SlidingNumber, {
      value: -3.5,
      decimals: 1,
      label: '剩余 -3.5 分钟'
    });
    const root = host.querySelector<HTMLElement>('[data-motion="sliding-number"]');
    expect(root?.getAttribute('aria-label')).toBe('剩余 -3.5 分钟');
    expect(host.textContent).toContain('.');
  });
});
