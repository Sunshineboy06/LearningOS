import { afterEach, describe, expect, it } from 'vitest';
import { createRawSnippet } from 'svelte';
import { cleanupMounted, installMatchMedia, renderComponent } from './motion.test-helpers';
import AnimatedList from './AnimatedList.svelte';

let restoreMedia: (() => void) | null = null;

const children = createRawSnippet((item: () => string, index: () => number) => ({
  render: () => `<span class="row">${index() + 1}. ${item()}</span>`
}));

afterEach(() => {
  restoreMedia?.();
  restoreMedia = null;
  cleanupMounted();
});

describe('AnimatedList', () => {
  it('renders items with list semantics and stagger animation classes', () => {
    restoreMedia = installMatchMedia(false);
    const host = renderComponent(AnimatedList, {
      items: ['极限', '导数', '积分'],
      children,
      label: '复习队列'
    });
    const root = host.querySelector<HTMLElement>('[data-motion="animated-list"]');
    expect(root?.getAttribute('role')).toBe('list');
    expect(root?.getAttribute('aria-label')).toBe('复习队列');
    expect(root?.getAttribute('data-animate')).toBe('true');
    const rows = host.querySelectorAll<HTMLElement>('.motion-list-item');
    expect(rows.length).toBe(3);
    expect(rows[0].getAttribute('role')).toBe('listitem');
    expect(rows[0].classList.contains('is-animating')).toBe(true);
    expect(host.querySelectorAll('.row')[1].textContent).toBe('2. 导数');
  });

  it('does not animate under reduced motion', () => {
    restoreMedia = installMatchMedia(true);
    const host = renderComponent(AnimatedList, { items: ['A', 'B'], children });
    const root = host.querySelector<HTMLElement>('[data-motion="animated-list"]');
    expect(root?.getAttribute('data-reduced')).toBe('true');
    expect(root?.getAttribute('data-animate')).toBe('false');
    const rows = host.querySelectorAll<HTMLElement>('.motion-list-item');
    expect(Array.from(rows).some((row) => row.classList.contains('is-animating'))).toBe(false);
  });
});
