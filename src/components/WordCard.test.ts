import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { DictEntry } from '../lib';
import WordCard from './WordCard.svelte';

let app: ReturnType<typeof mount> | null = null;

const entry: DictEntry = {
  word: 'test',
  phonetic: 'test',
  senses: [{ pos: 'n.', meaning: '测试' }],
  tags: [],
  collins: 1,
  oxford: false,
  forms: ['test', 'tests']
};

function baseProps(overrides: Record<string, unknown> = {}) {
  return {
    query: 'test',
    result: { query: 'test', entry, via: 'exact' as const },
    loading: false,
    anchorRect: { left: 80, right: 110, top: 120, bottom: 142 },
    sentence: 'This is a test sentence.',
    articleId: 'article-1',
    articleTitle: 'Test Article',
    saved: false,
    onSavedChange: vi.fn(),
    onClose: vi.fn(),
    onGoSettings: vi.fn(),
    ...overrides
  };
}

beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = '';
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('WordCard', () => {
  it('shows one AI setup prompt when AI is not configured', () => {
    const props = baseProps();
    app = mount(WordCard, { target: document.body, props });
    flushSync();

    const setupButtons = Array.from(document.querySelectorAll('button')).filter(
      (button) => button.textContent?.trim() === '去设置'
    );
    expect(setupButtons).toHaveLength(1);
    const text = document.body.textContent ?? '';
    expect(text.match(/还没配好 AI/g) ?? []).toHaveLength(1);
    expect(document.querySelector('.simple-en-box')).toBeNull();

    setupButtons[0].click();
    expect(props.onGoSettings).toHaveBeenCalledTimes(1);
  });

  it('shows a 去词本 link after saving a word', async () => {
    const props = baseProps();
    app = mount(WordCard, { target: document.body, props });
    flushSync();

    const saveButton = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((button) =>
      button.textContent?.includes('收入词本')
    )!;
    saveButton.click();

    await vi.waitFor(() => expect(props.onSavedChange).toHaveBeenCalledWith(true));

    unmount(app);
    app = mount(WordCard, { target: document.body, props: baseProps({ saved: true }) });
    flushSync();
    const link = document.querySelector<HTMLAnchorElement>('.card-vocab-link');
    expect(link).not.toBeNull();
    expect(link?.textContent?.trim()).toBe('去词本');
    expect(link?.getAttribute('href')).toBe('#/words');
    expect(document.querySelector('.card-save-btn')?.textContent).toContain('已收藏');
  });
});
