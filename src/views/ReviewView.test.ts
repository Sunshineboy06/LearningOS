import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { DictEntry, Rating, SavedWord } from '../lib';

const mocks = vi.hoisted(() => ({
  dueWords: vi.fn(),
  listSavedWords: vi.fn(),
  lookupLearnerExtension: vi.fn(async () => null),
  matchContextSense: vi.fn(async () => null),
  previewIntervals: vi.fn(() => ({ 1: '1m', 2: '6m', 3: '10m', 4: '4d' })),
  reviewWord: vi.fn(),
  speakWord: vi.fn(),
  stopSpeaking: vi.fn()
}));

vi.mock('../lib', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib')>();
  return {
    ...actual,
    ...mocks,
    ttsSupported: () => true
  };
});

import ReviewView from './ReviewView.svelte';

function makeEntry(word: string, phonetic: string, meaning: string): DictEntry {
  return {
    word,
    phonetic,
    senses: [{ pos: 'v.', meaning }],
    tags: ['cet4'],
    collins: 4,
    oxford: true,
    forms: [word]
  };
}

function makeSaved(word: string, meaning: string): SavedWord {
  return {
    word,
    entry: makeEntry(word, '', meaning),
    contexts: [
      {
        articleId: 'article-1',
        articleTitle: '阅读文章',
        sentence: `We should ${word} the old plan.`,
        addedAt: 1000
      }
    ],
    savedAt: 1000,
    srs: {
      due: 1000,
      stability: 1,
      difficulty: 4,
      elapsedDays: 0,
      scheduledDays: 0,
      reps: 1,
      lapses: 0,
      state: 1
    }
  };
}

const ALL_WORDS = [makeSaved('abandon', '放弃；抛弃'), makeSaved('brisk', '轻快的；兴旺的')];

let due: SavedWord[] = [];
let app: ReturnType<typeof mount> | null = null;

function render(words: SavedWord[] = ALL_WORDS, onReviewed = vi.fn(), extra: Record<string, unknown> = {}) {
  due = words.map((word) => ({ ...word }));
  mocks.dueWords.mockImplementation(async () => due.map((word) => ({ ...word })));
  mocks.listSavedWords.mockImplementation(async () => ALL_WORDS.map((word) => ({ ...word })));
  mocks.reviewWord.mockImplementation(async (word: string) => {
    due = due.filter((item) => item.word !== word);
  });
  mocks.previewIntervals.mockReturnValue({ 1: '1m', 2: '6m', 3: '10m', 4: '4d' });
  if (app) {
    unmount(app);
    app = null;
  }
  document.body.innerHTML = '';
  app = mount(ReviewView, {
    target: document.body,
    props: {
      onOpenArticle: vi.fn(),
      onGoLibrary: vi.fn(),
      onReviewed,
      ...extra
    }
  });
  flushSync();
  return onReviewed;
}

function click(el: Element) {
  (el as HTMLElement).click();
  flushSync();
}

function button(root: ParentNode, text: string): HTMLButtonElement {
  const found = [...root.querySelectorAll<HTMLButtonElement>('button')].find((node) =>
    node.textContent?.includes(text)
  );
  if (!found) throw new Error(`找不到按钮：${text}`);
  return found;
}

function key(key: string, code = key) {
  window.dispatchEvent(new KeyboardEvent('keydown', { key, code, bubbles: true }));
  flushSync();
}

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  document.body.style.overflow = '';
  vi.clearAllMocks();
  mocks.lookupLearnerExtension.mockResolvedValue(null);
  mocks.matchContextSense.mockResolvedValue(null);
});

describe('ReviewView immersive review', () => {
  it('enters card mode directly for due words, and Escape returns to the hub where list mode stays available', async () => {
    render();
    await vi.waitFor(() => expect(document.querySelector('.review-card')).not.toBeNull());
    expect(document.querySelector('.study-launcher')).toBeNull();
    expect(document.querySelector('.hw')?.textContent).toBe('abandon');
    expect(document.querySelector('.vocab-immersive')).not.toBeNull();
    expect(document.body.textContent).toContain('剩余 2 词');
    expect(mocks.speakWord).toHaveBeenCalledWith('abandon');

    key('Escape');
    expect(document.querySelector('.vocab-immersive')).toBeNull();
    expect(document.querySelector('.study-launcher')).not.toBeNull();

    click(button(document, '列表背诵'));
    expect(document.querySelector('.vocab-immersive')).not.toBeNull();
    expect(document.querySelector('.list-study')).not.toBeNull();
    expect(document.querySelectorAll('.word-row')).toHaveLength(2);
    expect(document.body.style.overflow).toBe('hidden');
    expect(document.querySelector('.imm-progress-text')?.textContent).toContain('剩余 2 词');

    key('Escape');
    expect(document.querySelector('.vocab-immersive')).toBeNull();
    expect(document.querySelector('.study-launcher')).not.toBeNull();
    expect(document.body.style.overflow).toBe('');
  });

  it('runs card review inside the immersive layer with Space and 1–4 shortcuts', async () => {
    const onReviewed = render();
    await vi.waitFor(() => expect(document.querySelector('.vocab-immersive .hw')).not.toBeNull());
    expect(document.querySelector('.hw')?.textContent).toBe('abandon');
    await vi.waitFor(() => expect(mocks.speakWord).toHaveBeenCalledWith('abandon'));
    expect(mocks.speakWord).toHaveBeenCalledTimes(1);

    key(' ', 'Space');
    expect(document.body.textContent).toContain('放弃；抛弃');
    expect(document.body.textContent).not.toContain('轻快的');

    key('3');
    await vi.waitFor(() => expect(mocks.reviewWord).toHaveBeenCalledWith('abandon', 3));
    await vi.waitFor(() => expect(document.querySelector('.hw')?.textContent).toBe('brisk'));
    expect(mocks.speakWord).toHaveBeenLastCalledWith('brisk');
    expect(document.querySelector('.vocab-immersive')).not.toBeNull();
    expect(document.querySelector('.imm-progress-text')?.textContent).toContain('剩余 1 词');

    key(' ', 'Space');
    key('4');
    await vi.waitFor(() => expect(mocks.reviewWord).toHaveBeenCalledWith('brisk', 4));
    await vi.waitFor(() => expect(document.querySelector('.vocab-immersive')).toBeNull());
    expect(document.body.textContent).toContain('本轮已完成，复习了 2 个词');
    expect(document.body.style.overflow).toBe('');
    expect(onReviewed).toHaveBeenCalledTimes(2);
  });

  it('rates a revealed word in immersive list mode and stays until the queue is empty', async () => {
    render();
    await vi.waitFor(() => expect(document.querySelector('.vocab-immersive .hw')).not.toBeNull());
    const listMode = [...document.querySelectorAll<HTMLButtonElement>('.imm-mode-btn')].find(
      (node) => node.textContent?.trim() === '列表'
    )!;
    click(listMode);
    expect(document.querySelector('.list-study')).not.toBeNull();
    click(document.querySelector('.word-row .mask-cover')!);
    const good = [...document.querySelectorAll<HTMLButtonElement>('.rate-btn')].find(
      (node) => node.textContent?.trim() === '良好'
    )!;
    click(good);
    await vi.waitFor(() => expect(mocks.reviewWord).toHaveBeenCalledWith('abandon', 3 as Rating));
    await vi.waitFor(() => expect(document.querySelectorAll('.word-row')).toHaveLength(1));
    expect(document.querySelector('.vocab-immersive')).not.toBeNull();
    expect(document.querySelector('.imm-progress-text')?.textContent).toContain('剩余 1 词');
  });

  it('shows a retryable error state when loading due words fails', async () => {
    mocks.dueWords.mockRejectedValueOnce(new Error('读取待复习单词失败'));
    render();
    await vi.waitFor(() => expect(document.body.textContent).toContain('复习内容加载失败'));
    expect(document.body.textContent).toContain('读取待复习单词失败');
    expect(document.body.textContent).not.toContain('词本里还没有单词');

    click(button(document, '重试'));
    await vi.waitFor(() => expect(document.querySelector('.vocab-immersive .hw')).not.toBeNull());
    expect(document.body.textContent).not.toContain('复习内容加载失败');
  });

  it('offers returning to the origin after finishing when onGoDone is provided', async () => {
    const onGoDone = vi.fn();
    render(ALL_WORDS, vi.fn(), { onGoDone, doneBackLabel: '返回今天' });
    await vi.waitFor(() => expect(document.querySelector('.vocab-immersive .hw')).not.toBeNull());
    key(' ', 'Space');
    key('3');
    await vi.waitFor(() => expect(document.querySelector('.hw')?.textContent).toBe('brisk'));
    key(' ', 'Space');
    key('4');
    await vi.waitFor(() => expect(document.body.textContent).toContain('本轮已完成，复习了 2 个词'));
    click(button(document, '返回今天'));
    expect(onGoDone).toHaveBeenCalledTimes(1);
  });
});