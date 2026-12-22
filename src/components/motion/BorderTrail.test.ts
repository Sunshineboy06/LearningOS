import { afterEach, describe, expect, it } from 'vitest';
import { createRawSnippet } from 'svelte';
import { cleanupMounted, installMatchMedia, renderComponent } from './motion.test-helpers';
import BorderTrail from './BorderTrail.svelte';

let restoreMedia: (() => void) | null = null;

const children = createRawSnippet(() => ({
  render: () => '<span class="trail-body">输入区域</span>'
}));

afterEach(() => {
  restoreMedia?.();
  restoreMedia = null;
  cleanupMounted();
});

describe('BorderTrail', () => {
  it('shows a decorative ring when active and keeps content accessible', () => {
    restoreMedia = installMatchMedia(false);
    const host = renderComponent(BorderTrail, { children, label: '当前复习卡片' });
    const root = host.querySelector<HTMLElement>('[data-motion="border-trail"]');
    const ring = host.querySelector<HTMLElement>('.motion-trail-ring');
    expect(root?.getAttribute('role')).toBe('region');
    expect(root?.getAttribute('aria-label')).toBe('当前复习卡片');
    expect(root?.getAttribute('data-active')).toBe('true');
    expect(ring?.getAttribute('aria-hidden')).toBe('true');
    expect(host.querySelector('.trail-body')?.textContent).toBe('输入区域');
  });

  it('hides the ring when inactive', () => {
    restoreMedia = installMatchMedia(false);
    const host = renderComponent(BorderTrail, { children, active: false });
    const root = host.querySelector<HTMLElement>('[data-motion="border-trail"]');
    expect(root?.getAttribute('data-active')).toBe('false');
    expect(host.querySelector('.motion-trail-ring')).toBeNull();
  });

  it('marks the ring static under reduced motion', () => {
    restoreMedia = installMatchMedia(true);
    const host = renderComponent(BorderTrail, { children });
    const root = host.querySelector<HTMLElement>('[data-motion="border-trail"]');
    expect(root?.getAttribute('data-reduced')).toBe('true');
    expect(root?.classList.contains('is-reduced')).toBe(true);
    expect(host.querySelector('.motion-trail-ring')).toBeTruthy();
  });
});
