import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { cleanupMounted, installMatchMedia, renderComponent } from './motion.test-helpers';
import AnimatedBackground from './AnimatedBackground.svelte';

let restoreMedia: (() => void) | null = null;

afterEach(() => {
  restoreMedia?.();
  restoreMedia = null;
  cleanupMounted();
});

const items = [
  { key: 'today', label: '今天' },
  { key: 'courses', label: '课程' },
  { key: 'reading', label: '阅读' }
];

describe('AnimatedBackground', () => {
  it('renders nav items with aria-current and moves the indicator', () => {
    restoreMedia = installMatchMedia(false);
    const host = renderComponent(AnimatedBackground, {
      items,
      active: 'courses',
      label: '主导航'
    });
    const nav = host.querySelector<HTMLElement>('[data-motion="animated-background"]');
    expect(nav?.tagName).toBe('NAV');
    expect(nav?.getAttribute('aria-label')).toBe('主导航');
    const buttons = host.querySelectorAll<HTMLButtonElement>('button');
    expect(buttons.length).toBe(3);
    expect(buttons[1].getAttribute('aria-current')).toBe('page');
    expect(buttons[0].getAttribute('aria-current')).toBeNull();
    const indicator = host.querySelector<HTMLElement>('.motion-nav-indicator');
    expect(indicator?.getAttribute('style')).toContain('translateX(100%)');
    expect(indicator?.classList.contains('is-animating')).toBe(true);
    expect(indicator?.getAttribute('aria-hidden')).toBe('true');
  });

  it('notifies selection without stealing native button behavior', () => {
    restoreMedia = installMatchMedia(false);
    const onselect = vi.fn();
    const host = renderComponent(AnimatedBackground, {
      items,
      active: 'today',
      onselect
    });
    const buttons = host.querySelectorAll<HTMLButtonElement>('button');
    buttons[2].click();
    flushSync();
    expect(onselect).toHaveBeenCalledWith('reading');
  });

  it('uses a static indicator under reduced motion', () => {
    restoreMedia = installMatchMedia(true);
    const host = renderComponent(AnimatedBackground, { items, active: 'reading' });
    const nav = host.querySelector<HTMLElement>('[data-motion="animated-background"]');
    const indicator = host.querySelector<HTMLElement>('.motion-nav-indicator');
    expect(nav?.getAttribute('data-reduced')).toBe('true');
    expect(indicator?.classList.contains('is-animating')).toBe(false);
    expect(indicator?.getAttribute('style')).toContain('translateX(200%)');
  });
});
