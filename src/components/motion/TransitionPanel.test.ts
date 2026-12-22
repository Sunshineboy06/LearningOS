import { afterEach, describe, expect, it } from 'vitest';
import { createRawSnippet } from 'svelte';
import { cleanupMounted, installMatchMedia, renderComponent } from './motion.test-helpers';
import TransitionPanel from './TransitionPanel.svelte';

let restoreMedia: (() => void) | null = null;

const children = createRawSnippet(() => ({
  render: () => '<p class="panel-body">课堂内容</p>'
}));

afterEach(() => {
  restoreMedia?.();
  restoreMedia = null;
  cleanupMounted();
});

describe('TransitionPanel', () => {
  it('renders the active panel with a key marker and accessible label', () => {
    restoreMedia = installMatchMedia(false);
    const host = renderComponent(TransitionPanel, {
      panelKey: 'lesson',
      children,
      label: '课堂内容面板'
    });
    const root = host.querySelector<HTMLElement>('[data-motion="transition-panel"]');
    expect(root?.getAttribute('role')).toBe('region');
    expect(root?.getAttribute('aria-label')).toBe('课堂内容面板');
    expect(root?.getAttribute('data-panel-key')).toBe('lesson');
    expect(root?.getAttribute('data-reduced')).toBe('false');
    expect(root?.classList.contains('is-animating')).toBe(true);
    expect(host.querySelector('.panel-body')?.textContent).toBe('课堂内容');
  });

  it('skips the entrance transition under reduced motion', () => {
    restoreMedia = installMatchMedia(true);
    const host = renderComponent(TransitionPanel, { panelKey: 2, children });
    const root = host.querySelector<HTMLElement>('[data-motion="transition-panel"]');
    expect(root?.getAttribute('data-reduced')).toBe('true');
    expect(root?.classList.contains('is-animating')).toBe(false);
    expect(host.querySelector('.panel-body')).toBeTruthy();
  });
});
