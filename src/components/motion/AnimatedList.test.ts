import { afterEach, describe, expect, it } from 'vitest';
import { createRawSnippet } from 'svelte';
import { cleanupMounted, renderComponent } from './motion.test-helpers';
import AnimatedList from './AnimatedList.svelte';

const children = createRawSnippet((item: () => string, index: () => number) => ({
  render: () => `<span class="row">${index() + 1}. ${item()}</span>`
}));

afterEach(() => {
  cleanupMounted();
});

describe('AnimatedList', () => {
  it('renders items immediately with list semantics and no per-item animation', () => {
    const host = renderComponent(AnimatedList, {
      items: ['极限', '导数', '积分'],
      children,
      label: '复习队列'
    });
    const root = host.querySelector<HTMLElement>('[data-motion="animated-list"]');
    expect(root?.getAttribute('role')).toBe('list');
    expect(root?.getAttribute('aria-label')).toBe('复习队列');
    const rows = host.querySelectorAll<HTMLElement>('.motion-list-item');
    expect(rows.length).toBe(3);
    expect(rows[0].getAttribute('role')).toBe('listitem');
    expect(Array.from(rows).some((row) => row.classList.contains('is-animating'))).toBe(false);
    expect(host.querySelectorAll('.row')[1].textContent).toBe('2. 导数');
  });
});