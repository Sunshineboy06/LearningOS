import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { cleanupMounted, installMatchMedia, renderComponent } from './motion.test-helpers';
import SegmentedTabs from './SegmentedTabs.svelte';

let restoreMedia: (() => void) | null = null;

afterEach(() => {
  restoreMedia?.();
  restoreMedia = null;
  cleanupMounted();
});

const items = [
  { key: 'shelf', label: '书架' },
  { key: 'daily', label: '今日推送', count: 2 },
  { key: 'discover', label: '发现', count: 0 }
];

describe('SegmentedTabs', () => {
  it('renders Android-style segmented tabs with a spring thumb and roving tabindex', () => {
    restoreMedia = installMatchMedia(false);
    const onSelect = vi.fn();
    const host = renderComponent(SegmentedTabs, {
      items,
      value: 'daily',
      ariaLabel: '阅读空间分区',
      dataKey: 'tab',
      onSelect
    });

    const root = host.querySelector<HTMLElement>('[data-motion="segmented-tabs"]');
    expect(root?.getAttribute('role')).toBe('tablist');
    expect(root?.getAttribute('aria-label')).toBe('阅读空间分区');
    const buttons = Array.from(host.querySelectorAll<HTMLButtonElement>('.motion-seg-btn'));
    expect(buttons).toHaveLength(3);
    expect(buttons[1].getAttribute('role')).toBe('tab');
    expect(buttons[1].getAttribute('aria-selected')).toBe('true');
    expect(buttons[1].getAttribute('data-tab')).toBe('daily');
    expect(buttons[1].getAttribute('tabindex')).toBe('0');
    expect(buttons[0].getAttribute('tabindex')).toBe('-1');
    expect(buttons[1].querySelector('.motion-seg-count')?.textContent).toBe('2');
    expect(buttons[2].querySelector('.motion-seg-count')?.classList.contains('is-zero')).toBe(true);

    const thumb = host.querySelector<HTMLElement>('.motion-seg-thumb')!;
    // 滑块宽度需扣除两侧内边距与列间距，位移按「自身宽度 + 列间距」步进，才能与激活按钮像素对齐。
    expect(thumb.getAttribute('style')).toContain('--motion-seg-gap');
    expect(thumb.getAttribute('style')).toContain('2 * var(--motion-seg-pad, 4px) - (3 - 1) * var(--motion-seg-gap, 0px)');
    expect(thumb.getAttribute('style')).toContain('translateX(calc(1 * (100% + var(--motion-seg-gap, 0px))))');
    expect(thumb.getAttribute('aria-hidden')).toBe('true');
    expect(root?.getAttribute('data-reduced')).toBe('false');

    buttons[2].click();
    flushSync();
    expect(onSelect).toHaveBeenCalledWith('discover');
  });

  it('supports keyboard switching and honours reduced motion', () => {
    restoreMedia = installMatchMedia(true);
    const onSelect = vi.fn();
    const host = renderComponent(SegmentedTabs, {
      items,
      value: 'shelf',
      ariaLabel: '分区',
      onSelect
    });
    const root = host.querySelector<HTMLElement>('[data-motion="segmented-tabs"]')!;
    expect(root.getAttribute('data-reduced')).toBe('true');
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    flushSync();
    expect(onSelect).toHaveBeenLastCalledWith('daily');
    root.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }));
    flushSync();
    expect(onSelect).toHaveBeenLastCalledWith('discover');

    const thumb = host.querySelector<HTMLElement>('.motion-seg-thumb')!;
    expect(thumb.getAttribute('style')).toContain('translateX(calc(0 * (100% + var(--motion-seg-gap, 0px))))');
  });

  it('renders link tabs for navigation groups and hides the thumb when nothing is active', () => {
    restoreMedia = installMatchMedia(false);
    const onItemClick = vi.fn();
    const host = renderComponent(SegmentedTabs, {
      items: [
        { key: 'learn', label: '今日背词', href: '#/review' },
        { key: 'saved', label: '生词本', href: '#/words' }
      ],
      value: '',
      ariaLabel: '词汇学习',
      role: 'navigation' as const,
      onItemClick
    });

    const nav = host.querySelector<HTMLElement>('nav[data-motion="segmented-tabs"]');
    expect(nav).not.toBeNull();
    const links = Array.from(host.querySelectorAll<HTMLAnchorElement>('.motion-seg-btn'));
    expect(links).toHaveLength(2);
    expect(links[0].getAttribute('href')).toBe('#/review');
    expect(links[0].getAttribute('aria-current')).toBeNull();
    const thumb = host.querySelector<HTMLElement>('.motion-seg-thumb')!;
    expect(thumb.classList.contains('is-hidden')).toBe(true);
    links[0].click();
    expect(onItemClick).toHaveBeenCalledTimes(1);
  });
});
