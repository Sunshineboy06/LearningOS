import { afterEach, describe, expect, it } from 'vitest';
import { createRawSnippet } from 'svelte';
import { flushSync } from 'svelte';
import { cleanupMounted, installMatchMedia, renderComponent } from './motion.test-helpers';
import SpotlightCard from './SpotlightCard.svelte';

let restoreMedia: (() => void) | null = null;

const children = createRawSnippet(() => ({
  render: () => '<span class="card-body">高等数学</span>'
}));

afterEach(() => {
  restoreMedia?.();
  restoreMedia = null;
  cleanupMounted();
});

describe('SpotlightCard', () => {
  it('renders slotted content with an accessible group name', () => {
    restoreMedia = installMatchMedia(false);
    const host = renderComponent(SpotlightCard, { children, label: '课程卡片' });
    const root = host.querySelector<HTMLElement>('[data-motion="spotlight-card"]');
    expect(root?.getAttribute('role')).toBe('group');
    expect(root?.getAttribute('aria-label')).toBe('课程卡片');
    expect(host.querySelector('.card-body')?.textContent).toBe('高等数学');
    expect(host.querySelector('.motion-spotlight-glow')?.getAttribute('aria-hidden')).toBe('true');
    expect(root?.getAttribute('data-active')).toBe('false');
  });

  it('activates the spotlight on pointer enter/move and clears on leave', () => {
    restoreMedia = installMatchMedia(false);
    const host = renderComponent(SpotlightCard, { children });
    const root = host.querySelector<HTMLElement>('[data-motion="spotlight-card"]')!;
    root.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100, x: 0, y: 0, toJSON() {} }) as DOMRect;
    root.dispatchEvent(new Event('pointerenter'));
    flushSync();
    expect(root.getAttribute('data-active')).toBe('true');
    root.dispatchEvent(new MouseEvent('pointermove', { clientX: 25, clientY: 75, bubbles: true }));
    flushSync();
    expect(root.getAttribute('style')).toContain('--spot-x: 25%');
    expect(root.getAttribute('style')).toContain('--spot-y: 75%');
    root.dispatchEvent(new Event('pointerleave'));
    flushSync();
    expect(root.getAttribute('data-active')).toBe('false');
  });

  it('disables the spotlight under reduced motion', () => {
    restoreMedia = installMatchMedia(true);
    const host = renderComponent(SpotlightCard, { children });
    const root = host.querySelector<HTMLElement>('[data-motion="spotlight-card"]')!;
    root.dispatchEvent(new Event('pointerenter'));
    flushSync();
    expect(root.getAttribute('data-reduced')).toBe('true');
    expect(root.getAttribute('data-active')).toBe('false');
  });
});
