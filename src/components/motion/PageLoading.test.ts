import { afterEach, describe, expect, it } from 'vitest';
import { cleanupMounted, installMatchMedia, renderComponent } from './motion.test-helpers';
import PageLoading from './PageLoading.svelte';

let restoreMedia: (() => void) | null = null;

afterEach(() => {
  restoreMedia?.();
  restoreMedia = null;
  cleanupMounted();
});

describe('PageLoading', () => {
  it('renders an accessible skeleton placeholder with the legacy view-loading hook', () => {
    restoreMedia = installMatchMedia(false);
    const host = renderComponent(PageLoading as never, {});
    const root = host.querySelector<HTMLElement>('.view-loading.motion-page-loading');
    expect(root).not.toBeNull();
    expect(root?.getAttribute('role')).toBe('status');
    expect(root?.getAttribute('aria-live')).toBe('polite');
    expect(root?.textContent).toContain('正在加载页面…');
    expect(root?.querySelectorAll('.pl-card')).toHaveLength(3);
    expect(root?.getAttribute('data-motion')).toBe('page-loading');
  });
});
