import { afterEach, describe, expect, it } from 'vitest';
import { cleanupMounted, installMatchMedia, renderComponent } from './motion.test-helpers';
import BlurText, { splitBlurWords } from './BlurText.svelte';

let restoreMedia: (() => void) | null = null;

afterEach(() => {
  restoreMedia?.();
  restoreMedia = null;
  cleanupMounted();
});

describe('splitBlurWords', () => {
  it('splits whitespace words and unspaced CJK into units', () => {
    expect(splitBlurWords('Hello brave world')).toEqual(['Hello', 'brave', 'world']);
    expect(splitBlurWords('你好世界')).toEqual(['你', '好', '世', '界']);
    expect(splitBlurWords('  ')).toEqual([]);
  });
});

describe('BlurText', () => {
  it('renders stagger units with accessible label', () => {
    restoreMedia = installMatchMedia(false);
    const host = renderComponent(BlurText, {
      text: 'Hello brave world',
      label: '欢迎回到 Learning OS'
    });
    const root = host.querySelector<HTMLElement>('[data-motion="blur-text"]');
    expect(root?.getAttribute('role')).toBe('group');
    expect(root?.getAttribute('aria-label')).toBe('欢迎回到 Learning OS');
    expect(root?.getAttribute('data-animate')).toBe('true');
    expect(root?.getAttribute('data-reduced')).toBe('false');
    const units = host.querySelectorAll('[data-motion-unit]');
    expect(units.length).toBe(3);
    expect(units[0].textContent).toBe('Hello');
    expect(root?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Hello brave world');
  });

  it('renders plain text when reduced motion is requested', () => {
    restoreMedia = installMatchMedia(true);
    const host = renderComponent(BlurText, { text: 'Hello world' });
    const root = host.querySelector<HTMLElement>('[data-motion="blur-text"]');
    expect(root?.getAttribute('data-reduced')).toBe('true');
    expect(root?.getAttribute('data-animate')).toBe('false');
    expect(root?.classList.contains('is-animating')).toBe(false);
    expect(host.querySelectorAll('[data-motion-unit]').length).toBe(0);
    expect(root?.textContent).toBe('Hello world');
  });

  it('skips the entrance animation while streaming', () => {
    restoreMedia = installMatchMedia(false);
    const host = renderComponent(BlurText, { text: '一段新的回答', animate: false });
    const root = host.querySelector<HTMLElement>('[data-motion="blur-text"]');
    expect(root?.getAttribute('data-animate')).toBe('false');
    expect(root?.textContent).toBe('一段新的回答');
  });
});
