import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { DictEntry, SavedWord } from '../lib';

const mocks = vi.hoisted(() => ({
  listSavedWords: vi.fn(),
  onWordsChanged: vi.fn(),
  saveWord: vi.fn(),
  setWordMemorized: vi.fn(),
  speakWord: vi.fn(),
  unsaveWord: vi.fn(),
  listDictionaryWords: vi.fn()
}));

vi.mock('../lib', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib')>();
  return {
    ...actual,
    ...mocks,
    ttsSupported: () => true
  };
});

import WordsView from './WordsView.svelte';
import { readEnglishCoachHandoff } from '../components/english/coach/handoff';

function makeEntry(word: string, phonetic: string, meaning: string, tags: DictEntry['tags']): DictEntry {
  return {
    word,
    phonetic,
    senses: [{ pos: 'v.', meaning }],
    tags,
    collins: 4,
    oxford: true,
    forms: [word]
  };
}

function makeWord(
  word: string,
  phonetic: string,
  meaning: string,
  tags: DictEntry['tags'],
  memorized?: boolean
): SavedWord {
  return {
    word,
    entry: makeEntry(word, phonetic, meaning, tags),
    contexts: [
      {
        articleId: 'a1',
        articleTitle: '测试文章',
        sentence: `We saw ${word} in the text.`,
        addedAt: 100
      }
    ],
    savedAt: 100,
    srs: {
      due: 1_000_000,
      stability: 0,
      difficulty: 0,
      elapsedDays: 0,
      scheduledDays: 0,
      reps: 0,
      lapses: 0,
      state: 0
    },
    ...(memorized === undefined ? {} : { memorized, memorizedAt: memorized ? 200 : undefined })
  };
}

let savedWords: SavedWord[] = [];
const listeners = new Set<() => void>();

function emitWordsChanged() {
  for (const listener of [...listeners]) listener();
}

function resetWords() {
  savedWords = [
    makeWord('abandon', 'əˈbændən', '放弃；抛弃', ['cet4'], false),
    makeWord('brisk', 'brɪsk', '轻快的；兴旺的', ['cet6'], true),
    makeWord('calm', 'kɑːm', '平静的', ['cet4'], undefined)
  ];
}

let app: ReturnType<typeof mount> | null = null;

function mountView(extra: Record<string, unknown> = {}) {
  if (app) {
    unmount(app);
    app = null;
  }
  document.body.innerHTML = '';
  app = mount(WordsView, {
    target: document.body,
    props: { onOpenArticle: vi.fn(), ...extra }
  });
  flushSync();
}

function click(el: Element) {
  (el as HTMLElement).click();
  flushSync();
}

function text(): string {
  return document.body.textContent ?? '';
}

function button(root: ParentNode, label: string): HTMLButtonElement {
  const found = [...root.querySelectorAll<HTMLButtonElement>('button')].find((node) =>
    node.textContent?.includes(label)
  );
  if (!found) throw new Error(`找不到按钮：${label}`);
  return found;
}

function card(word: string): HTMLElement {
  const found = [...document.querySelectorAll<HTMLElement>('.word-card')].find((node) =>
    node.textContent?.includes(word)
  );
  if (!found) throw new Error(`找不到单词卡：${word}`);
  return found;
}

beforeEach(() => {
  vi.clearAllMocks();
  listeners.clear();
  resetWords();

  mocks.listSavedWords.mockImplementation(async () => savedWords.map((word) => ({ ...word })));
  mocks.onWordsChanged.mockImplementation((callback: () => void) => {
    listeners.add(callback);
    return () => listeners.delete(callback);
  });
  mocks.setWordMemorized.mockImplementation(async (word: string, memorized: boolean) => {
    const found = savedWords.find((item) => item.word.toLowerCase() === word.toLowerCase());
    if (!found) return undefined;
    found.memorized = memorized;
    found.memorizedAt = memorized ? 300 : undefined;
    emitWordsChanged();
    return { ...found };
  });
  mocks.saveWord.mockResolvedValue(undefined);
  mocks.unsaveWord.mockImplementation(async (word: string) => {
    savedWords = savedWords.filter((item) => item.word.toLowerCase() !== word.toLowerCase());
    emitWordsChanged();
  });
  mocks.listDictionaryWords.mockResolvedValue({
    items: [],
    total: 0,
    offset: 0,
    page: 1,
    pageCount: 1,
    grouped: true,
    groups: []
  });
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  sessionStorage.clear();
  history.replaceState(null, '', '#/');
});

describe('WordsView memorized state', () => {
  it('shows memorized counts, filters by memorized state and toggles via setWordMemorized', async () => {
    mountView();
    await vi.waitFor(() => expect(document.querySelectorAll('.word-card')).toHaveLength(3));

    // Undefined memorized is treated as not memorized.
    expect(text()).toContain('3 词 · 已加入背诵 1');
    expect(card('abandon').querySelector('.memorized-btn')?.textContent).toContain('未加入背诵');
    expect(card('brisk').querySelector('.memorized-btn')?.textContent).toContain('已加入背诵');
    expect(card('calm').querySelector('.memorized-btn')?.textContent).toContain('未加入背诵');
    expect(card('brisk').querySelector('.memorized-btn')?.getAttribute('aria-pressed')).toBe('true');
    expect(card('abandon').querySelector('.memorized-btn')?.getAttribute('aria-pressed')).toBe('false');

    const masteryGroup = document.querySelector('[aria-label="按背诵状态筛选"]')!;
    click(button(masteryGroup, '已加入背诵'));
    expect(document.querySelectorAll('.word-card')).toHaveLength(1);
    expect(text()).toContain('brisk');
    expect(text()).not.toContain('abandon');

    click(button(masteryGroup, '未加入背诵'));
    expect(document.querySelectorAll('.word-card')).toHaveLength(2);
    expect(text()).toContain('abandon');
    expect(text()).toContain('calm');
    expect(text()).not.toContain('brisk');

    click(button(masteryGroup, '全部'));
    expect(document.querySelectorAll('.word-card')).toHaveLength(3);

    // Mark an unmemorized word as memorized.
    click(button(card('abandon'), '未加入背诵'));
    await vi.waitFor(() =>
      expect(mocks.setWordMemorized).toHaveBeenCalledWith('abandon', true)
    );
    await vi.waitFor(() =>
      expect(card('abandon').querySelector('.memorized-btn')?.textContent).toContain('已加入背诵')
    );
    await vi.waitFor(() => expect(text()).toContain('3 词 · 已加入背诵 2'));
    expect(card('abandon').querySelector('.memorized-btn')?.getAttribute('aria-pressed')).toBe('true');

    // Cancel the memorized flag globally; the list and count follow.
    click(button(card('brisk'), '已加入背诵'));
    await vi.waitFor(() =>
      expect(mocks.setWordMemorized).toHaveBeenCalledWith('brisk', false)
    );
    await vi.waitFor(() =>
      expect(card('brisk').querySelector('.memorized-btn')?.textContent).toContain('未加入背诵')
    );
    await vi.waitFor(() => expect(text()).toContain('3 词 · 已加入背诵 1'));

    // Search and tag filters still work alongside the memorized filter.
    const search = document.querySelector<HTMLInputElement>('#word-search')!;
    search.value = '平静';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect(document.querySelectorAll('.word-card')).toHaveLength(1);
    expect(text()).toContain('calm');
    search.value = '';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();

    const tagGroup = document.querySelector('[aria-label="按考试标签筛选"]')!;
    click(button(tagGroup, '六级'));
    expect(document.querySelectorAll('.word-card')).toHaveLength(1);
    expect(text()).toContain('brisk');
  });

  it('shows a retryable error state when loading the word list fails', async () => {
    mocks.listSavedWords.mockRejectedValueOnce(new Error('本地数据暂时不可用'));
    mountView();
    await vi.waitFor(() => expect(text()).toContain('读取词本失败'));
    expect(text()).toContain('本地数据暂时不可用');
    expect(text()).not.toContain('词本里还没有单词');
    expect(text()).not.toContain('还没有收藏任何单词');

    click(button(document, '重试'));
    await vi.waitFor(() => expect(document.querySelectorAll('.word-card')).toHaveLength(3));
    expect(text()).not.toContain('读取词本失败');
  });

  it('shows an error and keeps the previous state when setWordMemorized fails', async () => {
    mocks.setWordMemorized.mockRejectedValueOnce(new Error('写入失败，请重试。'));
    mountView();
    await vi.waitFor(() => expect(document.querySelectorAll('.word-card')).toHaveLength(3));

    click(button(card('abandon'), '未加入背诵'));
    await vi.waitFor(() => expect(text()).toContain('写入失败，请重试。'));
    expect(card('abandon').querySelector('.memorized-btn')?.textContent).toContain('未加入背诵');
    expect(text()).toContain('3 词 · 已加入背诵 1');
  });

  it('expands saved snapshots and hands a word with its sentence to Coach', async () => {
    mountView();
    await vi.waitFor(() => expect(document.querySelectorAll('.word-card')).toHaveLength(3));
    click(button(card('abandon'), '语境'));
    expect(card('abandon').textContent).toContain('收藏时保存的释义快照');
    const coachButton = button(card('abandon'), '用 Coach 学这个词');
    click(coachButton);
    expect(window.location.hash).toBe('#/english?from=read');
    expect(readEnglishCoachHandoff()).toEqual(
      expect.objectContaining({
        word: 'abandon',
        sentence: 'We saw abandon in the text.',
        articleId: 'a1',
        articleTitle: '测试文章',
        prompt: expect.stringContaining('「abandon」')
      })
    );
  });

  it('prefills, filters and highlights a deep-linked word, and explains when it is missing', async () => {
    mountView({ initialQuery: 'abandon' });
    await vi.waitFor(() => expect(document.querySelectorAll('.word-card')).toHaveLength(1));
    const input = document.querySelector<HTMLInputElement>('#word-search')!;
    expect(input.value).toBe('abandon');
    expect(card('abandon').classList.contains('is-highlight')).toBe(true);
    expect(document.querySelector('.target-missing')).toBeNull();

    history.replaceState(null, '', '#/words?q=ghost');
    mountView({ initialQuery: 'ghost' });
    await vi.waitFor(() => expect(document.querySelectorAll('.word-card')).toHaveLength(0));
    await vi.waitFor(() => expect(text()).toContain('词本里没有找到「ghost」'));
    const clear = document.querySelector<HTMLButtonElement>('.target-missing button')!;
    click(clear);
    expect(document.querySelector<HTMLInputElement>('#word-search')!.value).toBe('');
    expect(document.querySelectorAll('.word-card')).toHaveLength(3);
    expect(window.location.hash).toBe('#/words');
    expect(document.querySelector('.target-missing')).toBeNull();
  });
});
