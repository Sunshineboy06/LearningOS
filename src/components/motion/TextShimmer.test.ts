import { afterEach, describe, expect, it } from 'vitest';
import { cleanupMounted, installMatchMedia, renderComponent } from './motion.test-helpers';
import TextShimmer from './TextShimmer.svelte';
import ShinyText from './ShinyText.svelte';

let restoreMedia: (() => void) | null = null;

afterEach(() => {
  restoreMedia?.();
  restoreMedia = null;
  cleanupMounted();
});

describe('TextShimmer', () => {
  it('renders text with an accessible status role and animates when active', () => {
    restoreMedia = installMatchMedia(false);
    const host = renderComponent(TextShimmer, { text: '正在思考…', label: 'Ice 正在思考' });
    const root = host.querySelector<HTMLElement>('[data-motion="text-shimmer"]');
    expect(root).toBeTruthy();
    expect(root?.textContent).toBe('正在思考…');
    expect(root?.getAttribute('role')).toBe('status');
    expect(root?.getAttribute('aria-label')).toBe('Ice 正在思考');
    expect(root?.getAttribute('aria-live')).toBe('polite');
    expect(root?.getAttribute('data-active')).toBe('true');
    expect(root?.getAttribute('data-reduced')).toBe('false');
    expect(root?.classList.contains('is-animating')).toBe(true);
  });

  it('stays static when inactive', () => {
    restoreMedia = installMatchMedia(false);
    const host = renderComponent(TextShimmer, { text: '完成', active: false });
    const root = host.querySelector<HTMLElement>('[data-motion="text-shimmer"]');
    expect(root?.getAttribute('data-active')).toBe('false');
    expect(root?.classList.contains('is-animating')).toBe(false);
  });

  it('disables the sweep under prefers-reduced-motion', () => {
    restoreMedia = installMatchMedia(true);
    const host = renderComponent(TextShimmer, { text: '正在整理回答' });
    const root = host.querySelector<HTMLElement>('[data-motion="text-shimmer"]');
    expect(root?.getAttribute('data-reduced')).toBe('true');
    expect(root?.getAttribute('data-active')).toBe('true');
    expect(root?.classList.contains('is-animating')).toBe(false);
    expect(root?.textContent).toBe('正在整理回答');
  });

  it('exports ShinyText as the same primitive', () => {
    restoreMedia = installMatchMedia(false);
    const host = renderComponent(ShinyText, { text: '生成中', class: 'extra' });
    const root = host.querySelector<HTMLElement>('[data-motion="text-shimmer"]');
    expect(root?.textContent).toBe('生成中');
    expect(root?.classList.contains('motion-shiny')).toBe(true);
    expect(root?.classList.contains('extra')).toBe(true);
    expect(root?.classList.contains('is-animating')).toBe(true);
  });
});
