import { afterEach, describe, expect, it } from 'vitest';
import { cleanupMounted, renderComponent } from './motion.test-helpers';
import BlurText from './BlurText.svelte';

afterEach(() => {
  cleanupMounted();
});

describe('BlurText', () => {
  it('renders static text with accessible label and no per-unit spans', () => {
    const host = renderComponent(BlurText, {
      text: 'Hello brave world',
      label: '欢迎回到 Learning OS'
    });
    const root = host.querySelector<HTMLElement>('[data-motion="blur-text"]');
    expect(root?.getAttribute('role')).toBe('group');
    expect(root?.getAttribute('aria-label')).toBe('欢迎回到 Learning OS');
    expect(host.querySelectorAll('[data-motion-unit]').length).toBe(0);
    expect(root?.textContent).toBe('Hello brave world');
  });

  it('renders CJK text directly without splitting characters', () => {
    const host = renderComponent(BlurText, { text: '一段新的回答' });
    const root = host.querySelector<HTMLElement>('[data-motion="blur-text"]');
    expect(root?.textContent).toBe('一段新的回答');
    expect(root?.children.length).toBe(0);
  });
});
