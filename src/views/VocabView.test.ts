import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount, type ComponentProps } from 'svelte';
import type {
  DictEntry,
  Rating,
  SavedWord,
  VocabBookStatus,
  VocabBookToday,
  VocabBookWord,
  VocabGoal
} from '../lib';

const mocks = vi.hoisted(() => ({
  getVocabGoalState: vi.fn(),
  chooseVocabGoals: vi.fn(),
  listVocabBooks: vi.fn(),
  listMyVocabBooks: vi.fn(),
  addVocabBook: vi.fn(),
  removeVocabBook: vi.fn(),
  setActiveVocabBook: vi.fn(),
  setVocabDailyNew: vi.fn(),
  getVocabBookToday: vi.fn(),
  getVocabBookWords: vi.fn(),
  learnVocabBookWord: vi.fn(),
  speakWord: vi.fn(),
  stopSpeaking: vi.fn(),
  dueWords: vi.fn(),
  dueFlashcards: vi.fn(),
  dueFlashcardCount: vi.fn(),
  listSavedWords: vi.fn(),
  previewIntervals: vi.fn(),
  previewFlashcardIntervals: vi.fn(),
  reviewWord: vi.fn(),
  reviewFlashcard: vi.fn()
}));

vi.mock('../lib', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib')>();
  return {
    ...actual,
    ...mocks,
    ttsSupported: () => true
  };
});

import VocabView from './VocabView.svelte';
import VocabViewRouteHarness from './VocabViewRouteHarness.svelte';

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

const WORDS: VocabBookWord[] = [
  {
    word: 'abandon',
    entry: makeEntry('abandon', 'əˈbændən', '放弃；抛弃'),
    order: 1,
    meta: { word: 'abandon', rank: 812, cefr: 'B2', difficulty: 'core', examFrequency: 12 },
    example: 'They had to abandon the plan.'
  },
  {
    word: 'brisk',
    entry: makeEntry('brisk', 'brɪsk', '轻快的；兴旺的'),
    order: 2,
    meta: { word: 'brisk', difficulty: 'advanced' }
  }
];

function baseBooks(): VocabBookStatus[] {
  return [
    {
      id: 'cet4-frequency',
      goal: 'cet4',
      title: '四级真题高频词',
      subtitle: '按真题考频排序',
      description: '四级真题里最常出现的核心词。',
      wordCount: 100,
      frequencyLabel: '真题考频（76 套四级真题）',
      difficultyLabel: '基础 / 核心',
      sourceNote: '来源：四级真题语料',
      recommendedOrder: 1,
      added: true,
      active: true,
      memorizedCount: 20,
      progress: 0.2
    },
    {
      id: 'cet4-syllabus',
      goal: 'cet4',
      title: '四级大纲词',
      subtitle: '完整覆盖四级大纲',
      description: '四级考试大纲要求的完整词表。',
      wordCount: 200,
      frequencyLabel: '通用词频排序',
      difficultyLabel: '基础 / 核心 / 进阶',
      sourceNote: '来源：四级考试大纲',
      recommendedOrder: 2,
      added: false,
      active: false,
      memorizedCount: 30,
      progress: 0.15
    },
    {
      id: 'cet6-frequency',
      goal: 'cet6',
      title: '六级真题高频词',
      subtitle: '按真题考频排序',
      description: '六级真题里最常出现的核心词。',
      wordCount: 150,
      frequencyLabel: '真题考频（60 套六级真题）',
      difficultyLabel: '核心 / 进阶',
      sourceNote: '来源：六级真题语料',
      recommendedOrder: 3,
      added: false,
      active: false,
      memorizedCount: 0,
      progress: 0
    },
    {
      id: 'kaoyan-frequency',
      goal: 'kaoyan',
      title: '考研高频词',
      subtitle: '考研英语高频词',
      description: '考研英语一 / 二的高频词。',
      wordCount: 180,
      frequencyLabel: '真题考频',
      difficultyLabel: '核心 / 高阶',
      sourceNote: '来源：考研英语真题',
      recommendedOrder: 4,
      added: false,
      active: false,
      memorizedCount: 0,
      progress: 0
    },
    {
      id: 'ielts-core',
      goal: 'ielts',
      title: '雅思核心高频词',
      subtitle: '雅思高频核心词',
      description: '雅思阅读与写作常见核心词。',
      wordCount: 220,
      frequencyLabel: '通用词频排序',
      difficultyLabel: '进阶 / 高阶',
      sourceNote: '来源：雅思语料',
      recommendedOrder: 5,
      added: false,
      active: false,
      memorizedCount: 0,
      progress: 0
    },
    {
      id: 'toefl-core',
      goal: 'toefl',
      title: '托福核心高频词',
      subtitle: '托福高频核心词',
      description: '托福阅读与听力常见核心词。',
      wordCount: 240,
      frequencyLabel: '通用词频排序',
      difficultyLabel: '进阶 / 高阶',
      sourceNote: '来源：托福语料',
      recommendedOrder: 6,
      added: false,
      active: false,
      memorizedCount: 0,
      progress: 0
    }
  ];
}

interface StoreOptions {
  onboarded?: boolean;
  goals?: VocabGoal[];
  myIds?: string[];
  activeId?: string | null;
  todayWords?: VocabBookWord[];
  memorizedCounts?: Record<string, number>;
  dailyNew?: number;
  learnedToday?: number;
}

function createStore(options: StoreOptions = {}) {
  let onboarded = options.onboarded ?? false;
  let goals = [...(options.goals ?? [])];
  const myIds = new Set(options.myIds ?? []);
  let activeId: string | null = options.activeId ?? null;
  let dailyNew = options.dailyNew ?? 10;
  let learnedToday = options.learnedToday ?? 2;
  const learnedByBook: Record<string, number> = {};
  const catalog = baseBooks();
  const memorizedOverrides = options.memorizedCounts ?? {};
  const defaultWords = options.todayWords ?? WORDS;
  let remainingWords: VocabBookWord[] = activeId ? [...defaultWords] : [];
  // Switching to another book starts from the full fresh word list.
  const freshWords = (): VocabBookWord[] => [...WORDS];

  const statusOf = (id: string): VocabBookStatus => {
    const source = catalog.find((book) => book.id === id)!;
    const memorizedCount =
      (memorizedOverrides[id] ?? source.memorizedCount) + (learnedByBook[id] ?? 0);
    return {
      ...source,
      added: myIds.has(id),
      active: activeId === id,
      memorizedCount,
      progress: source.wordCount > 0 ? memorizedCount / source.wordCount : 0
    };
  };

  const today = (): VocabBookToday => ({
    book: activeId ? statusOf(activeId) : null,
    newWords: activeId ? [...remainingWords] : [],
    learnedToday,
    dailyNew,
    dueCount: 5,
    otherBooks: [...myIds]
      .filter((id) => id !== activeId)
      .map((id) => {
        const book = statusOf(id);
        return {
          id,
          title: book.title,
          progress: book.progress,
          remaining: Math.max(0, book.wordCount - book.memorizedCount)
        };
      })
  });

  const setActive = (id: string) => {
    activeId = id;
    remainingWords = freshWords();
  };

  mocks.getVocabGoalState.mockImplementation(async () => ({ onboarded, goals: [...goals] }));
  mocks.listVocabBooks.mockImplementation(async () => catalog.map((book) => statusOf(book.id)));
  mocks.listMyVocabBooks.mockImplementation(async () => [...myIds].map((id) => statusOf(id)));
  mocks.getVocabBookToday.mockImplementation(async () => today());
  mocks.chooseVocabGoals.mockImplementation(async (nextGoals: VocabGoal[]) => {
    onboarded = true;
    goals = [...nextGoals];
    const selected = catalog
      .filter((book) => nextGoals.includes(book.goal))
      .sort((a, b) => a.recommendedOrder - b.recommendedOrder);
    for (const book of selected) myIds.add(book.id);
    if (!activeId && selected.length > 0) setActive(selected[0].id);
  });
  mocks.addVocabBook.mockImplementation(async (id: string) => {
    myIds.add(id);
    if (!activeId) setActive(id);
  });
  mocks.removeVocabBook.mockImplementation(async (id: string) => {
    myIds.delete(id);
    if (activeId === id) {
      const next =
        catalog
          .filter((book) => myIds.has(book.id))
          .sort((a, b) => a.recommendedOrder - b.recommendedOrder)[0]?.id ?? null;
      if (next) setActive(next);
      else {
        activeId = null;
        remainingWords = [];
      }
    }
  });
  mocks.setActiveVocabBook.mockImplementation(async (id: string) => setActive(id));
  mocks.setVocabDailyNew.mockImplementation(async (count: number) => {
    dailyNew = count;
  });
  mocks.learnVocabBookWord.mockImplementation(async (word: string, rating: Rating) => {
    void rating;
    const key = word.toLowerCase();
    const matched = remainingWords.find((item) => item.word.toLowerCase() === key);
    remainingWords = remainingWords.filter((item) => item.word.toLowerCase() !== key);
    learnedToday += 1;
    if (activeId) learnedByBook[activeId] = (learnedByBook[activeId] ?? 0) + 1;
    const saved: SavedWord = {
      word: key,
      entry: matched?.entry ?? makeEntry(key, '', ''),
      contexts: [],
      savedAt: Date.now(),
      srs: {
        due: Date.now() + 10 * 60_000,
        stability: 0,
        difficulty: 0,
        elapsedDays: 0,
        scheduledDays: 0,
        reps: 1,
        lapses: 0,
        state: 1
      },
      memorized: true,
      memorizedAt: Date.now()
    };
    return saved;
  });

  return { statusOf, setActive };
}

let app: ReturnType<typeof mount> | null = null;
let onReviewed: ReturnType<typeof vi.fn>;

function mountView(extra: Partial<ComponentProps<typeof VocabView>> = {}) {
  if (app) {
    unmount(app);
    app = null;
  }
  document.body.innerHTML = '';
  onReviewed = vi.fn();
  app = mount(VocabView, {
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

function text(): string {
  return document.body.textContent ?? '';
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mocks.dueWords.mockResolvedValue([]);
  mocks.dueFlashcards.mockResolvedValue([]);
  mocks.dueFlashcardCount.mockResolvedValue(0);
  mocks.listSavedWords.mockResolvedValue([]);
  mocks.previewIntervals.mockReturnValue({});
  mocks.previewFlashcardIntervals.mockReturnValue({});
  mocks.getVocabBookWords.mockImplementation(async (_bookId: string, options: { offset?: number; limit?: number } = {}) => ({
    items: [...WORDS],
    total: WORDS.length,
    offset: options.offset ?? 0,
    limit: options.limit ?? 40
  }));
  mocks.reviewWord.mockImplementation(async (word: string) => ({
    word: word.toLowerCase(),
    entry: makeEntry(word, '', ''),
    contexts: [],
    savedAt: Date.now(),
    srs: {
      due: Date.now() + 10 * 60_000,
      stability: 0,
      difficulty: 0,
      elapsedDays: 0,
      scheduledDays: 0,
      reps: 1,
      lapses: 0,
      state: 1
    },
    memorized: true,
    memorizedAt: Date.now()
  }));
  createStore();
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('VocabView', () => {
  it('first shows the five study goals and adds the chosen book via chooseVocabGoals', async () => {
    createStore({ onboarded: false, myIds: [], activeId: null });
    mountView();

    await vi.waitFor(() => expect(text()).toContain('你主要用英语做什么？'));
    const cards = [...document.querySelectorAll<HTMLButtonElement>('.goal-card')];
    expect(cards).toHaveLength(5);
    expect(cards.map((card) => card.textContent)).toEqual(
      expect.arrayContaining([
        expect.stringContaining('四级'),
        expect.stringContaining('六级'),
        expect.stringContaining('考研'),
        expect.stringContaining('雅思'),
        expect.stringContaining('托福')
      ])
    );
    expect(text()).not.toContain('工作');
    expect(text()).not.toContain('日常');
    const cet4 = cards.find((card) => card.textContent?.includes('四级'))!;
    expect(cet4.textContent).toContain('2 本词书 · 共 300 词');
    expect(cet4.textContent).toContain('四级真题高频词');
    expect(cet4.textContent).toContain('四级大纲词');

    click(cet4);
    await vi.waitFor(() => expect(mocks.chooseVocabGoals).toHaveBeenCalledWith(['cet4']));
    await vi.waitFor(() =>
      expect(document.querySelector('.book-bar-title')?.textContent).toBe('四级真题高频词')
    );
    expect(text()).toContain('已加入背诵 20 / 100');
    expect(text()).not.toContain('你主要用英语做什么？');
    expect(document.querySelector('.study-launcher')).not.toBeNull();
    expect(document.querySelector('.word-title')).toBeNull();
    expect(mocks.speakWord).not.toHaveBeenCalled();
    click(button(document, '卡片背诵'));
    expect(document.querySelector('.vocab-immersive')).not.toBeNull();
    await vi.waitFor(() => expect(document.querySelector('.word-title')?.textContent).toBe('abandon'));
    expect(mocks.speakWord).toHaveBeenCalledWith('abandon');
  });

  it('keeps the ?tab=words deep link on 今日复习 and reviews only English words', async () => {
    createStore({ onboarded: false, myIds: [], activeId: null });
    mountView({ tab: 'words' });

    await vi.waitFor(() =>
      expect(document.querySelector('.word-section[aria-current="page"]')?.textContent).toBe('今日背词')
    );
    expect(
      document.querySelector('.study-mode-label')?.textContent
    ).toContain('今日复习');
    expect(mocks.dueWords).toHaveBeenCalled();
    expect(mocks.dueFlashcards).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(text()).toContain('词本里还没有单词'));
    expect(text()).not.toContain('知识闪卡');
  });

  it('syncs external route tab changes while mounted and reports internal tab switches', async () => {
    createStore({ onboarded: false, myIds: [], activeId: null });
    const harness = mount(VocabViewRouteHarness, {
      target: document.body,
      props: {
        onOpenArticle: vi.fn(),
        onGoLibrary: vi.fn(),
        onReviewed: vi.fn()
      }
    }) as unknown as ReturnType<typeof mount> & {
      setRouteTab: (tab: 'learn' | 'words' | 'books' | 'cards') => void;
      lastTabChange: () => 'learn' | 'words' | 'books' | null;
    };
    app = harness;
    flushSync();
    await vi.waitFor(() => expect(text()).toContain('你主要用英语做什么？'));
    expect(
      [...document.querySelectorAll('.chapter-nav .word-section')].map((node) => node.textContent?.trim())
    ).toEqual(['今日背词', '生词本', '我的词书']);

    // Address-driven change while the component is already mounted, without a remount.
    harness.setRouteTab('words');
    flushSync();
    await vi.waitFor(() =>
      expect(document.querySelector('.word-section[aria-current="page"]')?.textContent).toBe('今日背词')
    );
    expect(
      document.querySelector('.study-mode-label')?.textContent
    ).toContain('今日复习');
    await vi.waitFor(() => expect(text()).toContain('词本里还没有单词'));
    expect(text()).not.toContain('你主要用英语做什么？');

    harness.setRouteTab('books');
    flushSync();
    await vi.waitFor(() =>
      expect(document.querySelector('.word-section[aria-current="page"]')?.textContent).toBe('我的词书')
    );

    // Internal tab clicks report the public address tab back to App.
    const tabButton = (label: string) =>
      [...document.querySelectorAll<HTMLElement>('.word-section, .study-mode-btn')].find((node) =>
        node.textContent?.includes(label)
      )!;
    click(tabButton('今日背词'));
    expect(harness.lastTabChange()).toBe('learn');
    click(tabButton('今日复习'));
    expect(harness.lastTabChange()).toBe('words');
    click(tabButton('我的词书'));
    expect(harness.lastTabChange()).toBe('books');
  });

  it('shows the active book, meta badges and example, then rates a card with learnVocabBookWord', async () => {
    createStore({
      onboarded: true,
      goals: ['cet4'],
      myIds: ['cet4-frequency', 'cet4-syllabus'],
      activeId: 'cet4-frequency'
    });
    mountView();

    await vi.waitFor(() => expect(text()).toContain('四级真题高频词'));
    expect(text()).toContain('已加入背诵 20 / 100');
    expect(text()).toContain('20%');
    expect(text()).toContain('真题考频（76 套四级真题）');
    expect(text()).toContain('基础 / 核心');
    expect(text()).toContain('今日已学 2 词');
    expect(text()).toContain('剩余 2 词');
    expect(text()).toContain('待复习 5 词');
    // Other added books are surfaced as switchable chips.
    expect(text()).toContain('四级大纲词');
    expect(text()).toContain('已加入背诵 15% · 剩 170 词');

    // The hub does not render or read the card; entering immersive card mode does.
    expect(document.querySelector('.study-launcher')).not.toBeNull();
    expect(document.querySelector('.word-title')).toBeNull();
    expect(mocks.speakWord).not.toHaveBeenCalled();
    click(button(document, '卡片背诵'));
    expect(document.querySelector('.vocab-immersive')).not.toBeNull();
    await vi.waitFor(() => expect(mocks.speakWord).toHaveBeenCalledWith('abandon'));
    expect(mocks.speakWord).toHaveBeenCalledTimes(1);

    // Meta badges and example (plain text) are visible on the card.
    expect(text()).toContain('真题 12 次');
    expect(text()).toContain('核心');
    expect(text()).toContain('CEFR B2');
    expect(text()).toContain('词频 #812');
    expect(text()).toContain('They had to abandon the plan.');
    expect(text()).not.toContain('放弃；抛弃');

    click(button(document, '查看释义'));
    expect(text()).toContain('放弃；抛弃');
    for (const label of ['忘了', '困难', '记得', '容易']) {
      expect(button(document, label)).toBeTruthy();
    }

    const remember = button(document, '记得');
    // A rapid double click must not submit twice.
    remember.click();
    remember.click();
    flushSync();

    await vi.waitFor(() => expect(mocks.learnVocabBookWord).toHaveBeenCalledWith('abandon', 3));
    expect(mocks.learnVocabBookWord).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(onReviewed).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(document.querySelector('.word-title')?.textContent).toBe('brisk'));
    await vi.waitFor(() => expect(text()).toContain('已加入背诵 21 / 100'));
    // Rating a new word shows when it will next be reviewed.
    await vi.waitFor(() => expect(document.querySelector('.review-interval-notice')?.textContent).toContain('下次复习：10 分钟后'));
    expect(document.querySelector('.review-interval-notice')?.textContent).toContain('abandon');
    expect(text()).not.toContain('放弃；抛弃');
    expect(mocks.getVocabBookToday.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(mocks.listMyVocabBooks.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(mocks.stopSpeaking).toHaveBeenCalled();
    expect(mocks.speakWord).toHaveBeenLastCalledWith('brisk');
  });

  it('switches to list study, shows meta badges after reveal and rates through learnVocabBookWord', async () => {
    createStore({
      onboarded: true,
      goals: ['cet4'],
      myIds: ['cet4-frequency'],
      activeId: 'cet4-frequency'
    });
    mountView();

    await vi.waitFor(() => expect(document.querySelector('.study-launcher')).not.toBeNull());
    expect(document.querySelector('.word-title')).toBeNull();
    click(button(document, '列表背诵'));
    expect(mocks.stopSpeaking).toHaveBeenCalled();
    expect(document.querySelector('.vocab-immersive')).not.toBeNull();
    expect(document.querySelector('.list-study')).not.toBeNull();
    expect(document.querySelectorAll('.word-row')).toHaveLength(2);
    expect(text()).toContain('放弃；抛弃');
    expect(text()).not.toContain('abandon');

    click(document.querySelector('.word-row .mask-cover')!);
    expect(text()).toContain('abandon');
    expect(text()).toContain('放弃；抛弃');
    expect(text()).toContain('真题 12 次');
    expect(text()).toContain('核心');
    expect(text()).toContain('They had to abandon the plan.');

    const good = [...document.querySelectorAll<HTMLButtonElement>('.rate-btn')].find(
      (node) => node.textContent?.trim() === '良好'
    );
    expect(good).toBeTruthy();
    click(good!);

    await vi.waitFor(() => expect(mocks.learnVocabBookWord).toHaveBeenCalledWith('abandon', 3));
    await vi.waitFor(() => expect(onReviewed).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(document.querySelectorAll('.word-row')).toHaveLength(1));
    await vi.waitFor(() => expect(document.querySelector('.review-interval-notice')?.textContent).toContain('下次复习：10 分钟后'));
    expect(text()).toContain('轻快的；兴旺的');
    expect(text()).not.toContain('brisk');
    expect(mocks.getVocabBookToday.mock.calls.length).toBeGreaterThanOrEqual(2);

    // Switching mode stays inside the immersive layer, and 退出 returns to the hub.
    const cardMode = [...document.querySelectorAll<HTMLButtonElement>('.imm-mode-btn')].find(
      (node) => node.textContent?.trim() === '卡片'
    )!;
    click(cardMode);
    expect(document.querySelector('.word-title')?.textContent).toBe('brisk');
    click(button(document, '退出'));
    expect(document.querySelector('.vocab-immersive')).toBeNull();
    expect(document.querySelector('.study-launcher')).not.toBeNull();
  });

  it('saves daily new count on blur and rejects values outside 1–200', async () => {
    createStore({
      onboarded: true,
      goals: ['cet4'],
      myIds: ['cet4-frequency'],
      activeId: 'cet4-frequency'
    });
    mountView();
    await vi.waitFor(() => expect(document.querySelector('#vocab-daily-new')).not.toBeNull());

    const input = document.querySelector<HTMLInputElement>('#vocab-daily-new')!;
    input.value = '25';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('blur'));
    flushSync();

    await vi.waitFor(() => expect(mocks.setVocabDailyNew).toHaveBeenCalledWith(25));
    await vi.waitFor(() => expect(mocks.getVocabBookToday.mock.calls.length).toBeGreaterThanOrEqual(2));
    await new Promise((resolve) => setTimeout(resolve, 0));
    flushSync();
    expect(input.value).toBe('25');

    input.value = '999';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('blur'));
    flushSync();
    await vi.waitFor(() => expect(text()).toContain('每日新词数量需为 1–200 之间的整数。'));
    expect(mocks.setVocabDailyNew).toHaveBeenCalledTimes(1);
  });

  it('manages my books: filters the catalog, adds, switches active and removes', async () => {
    createStore({
      onboarded: true,
      goals: ['cet4'],
      myIds: ['cet4-frequency'],
      activeId: 'cet4-frequency'
    });
    mountView();
    await vi.waitFor(() => expect(text()).toContain('四级真题高频词'));

    click(document.querySelector('a.word-section[href="#/review?tab=books"]')!);
    await vi.waitFor(() => expect(document.querySelector('.my-books')).not.toBeNull());
    expect(text()).toContain('是否加入背诵全局同步');
    const myBook = document.querySelector('.my-books .my-book')!;
    expect(myBook.textContent).toContain('四级真题高频词');
    expect(myBook.textContent).toContain('当前背诵');
    expect(myBook.textContent).toContain('已加入背诵 20 / 100');
    expect(myBook.textContent).toContain('在学中');
    expect(myBook.textContent).toContain('移除');

    // Catalog filter by goal.
    click(button(document.querySelector('#vocab-book-catalog')!, '六级'));
    expect(document.querySelectorAll('.catalog-book')).toHaveLength(1);
    expect(document.querySelector('.catalog-book')?.textContent).toContain('六级真题高频词');
    click(button(document.querySelector('#vocab-book-catalog')!, '全部'));
    expect(document.querySelectorAll('.catalog-book')).toHaveLength(6);

    // Add an unadded book.
    const syllabusCard = [...document.querySelectorAll<HTMLElement>('.catalog-book')].find((card) =>
      card.textContent?.includes('四级大纲词')
    )!;
    click(button(syllabusCard, '添加'));
    await vi.waitFor(() => expect(mocks.addVocabBook).toHaveBeenCalledWith('cet4-syllabus'));
    await vi.waitFor(() =>
      expect(document.querySelector('.my-books')?.textContent).toContain('四级大纲词')
    );
    const addedCatalogCard = [...document.querySelectorAll<HTMLElement>('.catalog-book')].find(
      (card) => card.textContent?.includes('四级大纲词')
    )!;
    expect(button(addedCatalogCard, '已添加').disabled).toBe(true);

    // Make the added book active and jump to 学新词.
    const syllabusMine = [...document.querySelectorAll<HTMLElement>('.my-book')].find((card) =>
      card.textContent?.includes('四级大纲词')
    )!;
    click(button(syllabusMine, '设为当前'));
    await vi.waitFor(() => expect(mocks.setActiveVocabBook).toHaveBeenCalledWith('cet4-syllabus'));
    await vi.waitFor(() =>
      expect(document.querySelector('.book-bar-title')?.textContent).toBe('四级大纲词')
    );
    expect(document.querySelector('.word-section[aria-current="page"]')?.textContent).toBe('今日背词');
    expect(document.querySelector('.study-mode-label')?.textContent).toContain('学新词');

    // Remove the active book after confirming; core picks the next one.
    click(document.querySelector('a.word-section[href="#/review?tab=books"]')!);
    await vi.waitFor(() => expect(document.querySelector('.my-books')).not.toBeNull());
    const confirmMock = vi.fn((_message: string) => false);
    vi.stubGlobal('confirm', confirmMock);
    const activeMine = [...document.querySelectorAll<HTMLElement>('.my-book')].find((card) =>
      card.textContent?.includes('四级大纲词')
    )!;
    const removeBtn = button(activeMine, '移除');
    click(removeBtn);
    expect(confirmMock).toHaveBeenCalledTimes(1);
    expect(String(confirmMock.mock.calls[0][0])).toContain('不影响总词库中已加入背诵的状态');
    expect(String(confirmMock.mock.calls[0][0])).toContain('不影响其他词书');
    expect(mocks.removeVocabBook).not.toHaveBeenCalled();

    confirmMock.mockReturnValue(true);
    click(removeBtn);
    await vi.waitFor(() => expect(mocks.removeVocabBook).toHaveBeenCalledWith('cet4-syllabus'));
    await vi.waitFor(() =>
      expect(document.querySelector('.my-books')?.textContent).not.toContain('四级大纲词')
    );
  });

  it('prompts to pick an active book when my books exist but none is active', async () => {
    createStore({
      onboarded: true,
      goals: ['cet4'],
      myIds: ['cet4-frequency'],
      activeId: null
    });
    mountView();

    await vi.waitFor(() => expect(text()).toContain('还没有当前词书'));
    expect(text()).toContain('去我的词书选择');
    click(button(document, '去我的词书选择'));
    await vi.waitFor(() =>
      expect(document.querySelector('.word-section[aria-current="page"]')?.textContent).toBe('我的词书')
    );
    await vi.waitFor(() => expect(document.querySelector('.my-books')).not.toBeNull());
  });

  it('shows today done state and recommends the next unfinished book when a book is finished', async () => {
    createStore({
      onboarded: true,
      goals: ['cet4'],
      myIds: ['cet4-frequency'],
      activeId: 'cet4-frequency',
      todayWords: []
    });
    mountView();

    await vi.waitFor(() => expect(text()).toContain('今天的新词已学完'));
    expect(text()).toContain('去复习');

    // Switching to 今日复习 stops audio and renders ReviewView.
    click(button(document, '去复习'));
    await vi.waitFor(() =>
      expect(document.querySelector('.word-section[aria-current="page"]')?.textContent).toBe('今日背词')
    );
    expect(
      document.querySelector('.study-mode-label')?.textContent
    ).toContain('今日复习');
    expect(mocks.stopSpeaking).toHaveBeenCalled();
    await vi.waitFor(() => expect(text()).toContain('词本里还没有单词'));

    // Now a finished book with two other added books: recommend by recommendedOrder.
    createStore({
      onboarded: true,
      goals: ['cet4'],
      myIds: ['cet4-frequency', 'cet6-frequency', 'cet4-syllabus'],
      activeId: 'cet4-frequency',
      todayWords: [],
      memorizedCounts: { 'cet4-frequency': 100 }
    });
    mountView();
    await vi.waitFor(() => expect(text()).toContain('本书已背完'));
    expect(text()).toContain('下一本推荐');
    const nextBox = document.querySelector('.next-book')!;
    expect(nextBox.textContent).toContain('四级大纲词');
    expect(nextBox.textContent).not.toContain('六级真题高频词');

    click(button(document, '开始下一本'));
    await vi.waitFor(() => expect(mocks.setActiveVocabBook).toHaveBeenCalledWith('cet4-syllabus'));
    await vi.waitFor(() =>
      expect(document.querySelector('.book-bar-title')?.textContent).toBe('四级大纲词')
    );
    await vi.waitFor(() => expect(document.querySelector('.study-launcher')).not.toBeNull());
    click(button(document, '卡片背诵'));
    await vi.waitFor(() => expect(document.querySelector('.word-title')?.textContent).toBe('abandon'));
  });

  it('does not suggest raising dailyNew when the 200-word cap is already reached (EN-02)', async () => {
    createStore({
      onboarded: true,
      goals: ['cet4'],
      myIds: ['cet4-frequency'],
      activeId: 'cet4-frequency',
      todayWords: [],
      dailyNew: 200,
      learnedToday: 200
    });
    mountView();

    await vi.waitFor(() => expect(text()).toContain('今天的新词已学完'));
    expect(text()).toContain('已达每日新词上限（200 词）');
    expect(text()).not.toContain('可以调高每日新词数量');

    // Below the cap, the suggestion to raise dailyNew stays available.
    createStore({
      onboarded: true,
      goals: ['cet4'],
      myIds: ['cet4-frequency'],
      activeId: 'cet4-frequency',
      todayWords: [],
      dailyNew: 50,
      learnedToday: 50
    });
    mountView();

    await vi.waitFor(() => expect(text()).toContain('今天的新词已学完'));
    expect(text()).toContain('可以调高每日新词数量');
  });

  it('shuffles the remaining queue with 随机 and remembers the preference', async () => {
    createStore({
      onboarded: true,
      goals: ['cet4'],
      myIds: ['cet4-frequency'],
      activeId: 'cet4-frequency'
    });
    const randomSpy = vi.spyOn(Math, 'random').mockReturnValue(0);
    mountView();
    await vi.waitFor(() => expect(document.querySelector('.study-launcher')).not.toBeNull());

    const shuffleBtn = document.querySelector<HTMLButtonElement>('[data-action="vocab-shuffle"]')!;
    expect(shuffleBtn.getAttribute('aria-pressed')).toBe('false');
    click(shuffleBtn);
    expect(shuffleBtn.getAttribute('aria-pressed')).toBe('true');
    expect(localStorage.getItem('lo.vocab.shuffle.v1')).toBe('1');

    click(button(document, '卡片背诵'));
    await vi.waitFor(() => expect(document.querySelector('.word-title')?.textContent).toBe('brisk'));
    randomSpy.mockRestore();
  });

  it('opens quick picker, filters the book, and studies picked words with review semantics', async () => {
    createStore({
      onboarded: true,
      goals: ['cet4'],
      myIds: ['cet4-frequency'],
      activeId: 'cet4-frequency'
    });
    mocks.listSavedWords.mockResolvedValue([{ word: 'brisk' }] as unknown as SavedWord[]);
    mountView();
    await vi.waitFor(() => expect(document.querySelector('.study-launcher')).not.toBeNull());

    click(document.querySelector('[data-action="vocab-picker"]')!);
    await vi.waitFor(() => expect(document.querySelector('[data-vocab-picker]')).not.toBeNull());
    await vi.waitFor(() => expect(document.querySelectorAll('.picker-row')).toHaveLength(2));
    expect(mocks.getVocabBookWords).toHaveBeenCalledWith('cet4-frequency', {
      query: '',
      status: 'unlearned',
      offset: 0,
      limit: 40
    });

    click(document.querySelector('[data-picker-status="learned"]')!);
    await vi.waitFor(() =>
      expect(mocks.getVocabBookWords).toHaveBeenLastCalledWith('cet4-frequency', {
        query: '',
        status: 'learned',
        offset: 0,
        limit: 40
      })
    );

    const input = document.querySelector<HTMLInputElement>('.picker-search input')!;
    input.value = 'bri';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    await vi.waitFor(() =>
      expect(mocks.getVocabBookWords).toHaveBeenLastCalledWith('cet4-frequency', {
        query: 'bri',
        status: 'learned',
        offset: 0,
        limit: 40
      })
    );

    await vi.waitFor(() =>
      expect(document.querySelector('[data-picker-word="brisk"]')?.textContent).toContain('已学')
    );
    click(document.querySelector('[data-picker-word="brisk"]')!);
    expect(document.querySelector('.picker-selected-count')?.textContent).toContain('已选 1 词');
    click(document.querySelector('[data-picker-speak="brisk"]')!);
    expect(mocks.speakWord).toHaveBeenCalledWith('brisk');
    expect(document.querySelector('.picker-selected-count')?.textContent).toContain('已选 1 词');

    click(document.querySelector('[data-action="start-picked"]')!);
    expect(document.querySelector('[data-vocab-picker]')).toBeNull();
    await vi.waitFor(() => expect(document.querySelector('.vocab-immersive')).not.toBeNull());
    expect(document.querySelector('.word-title')?.textContent).toBe('brisk');

    click(button(document, '查看释义'));
    click(button(document, '记得'));
    await vi.waitFor(() => expect(mocks.reviewWord).toHaveBeenCalledWith('brisk', 3));
    expect(mocks.learnVocabBookWord).not.toHaveBeenCalled();
  });

  it('collects forgotten words in 本轮难词 and retries them through reviewWord', async () => {
    createStore({
      onboarded: true,
      goals: ['cet4'],
      myIds: ['cet4-frequency'],
      activeId: 'cet4-frequency'
    });
    mountView();
    await vi.waitFor(() => expect(document.querySelector('.study-launcher')).not.toBeNull());

    click(button(document, '卡片背诵'));
    await vi.waitFor(() => expect(document.querySelector('.word-title')?.textContent).toBe('abandon'));
    click(button(document, '查看释义'));
    click(button(document, '忘了'));
    await vi.waitFor(() => expect(mocks.learnVocabBookWord).toHaveBeenCalledWith('abandon', 1));
    await vi.waitFor(() => expect(document.querySelector('.word-title')?.textContent).toBe('brisk'));

    click(button(document, '退出'));
    await vi.waitFor(() => expect(document.querySelector('[data-recall-list]')).not.toBeNull());
    const recall = document.querySelector('[data-recall-list]')!;
    expect(recall.textContent).toContain('本轮难词');
    expect(recall.textContent).toContain('1 词');
    expect(recall.textContent).toContain('回背这 1 词');

    click(document.querySelector('[data-recall-word="abandon"]')!);
    expect(document.querySelector('[data-recall-list]')?.textContent).toContain('放弃；抛弃');
    click(document.querySelector('[data-action="retry-difficult"]')!);
    await vi.waitFor(() => expect(document.querySelector('.vocab-immersive')).not.toBeNull());
    await vi.waitFor(() => expect(document.querySelector('.word-title')?.textContent).toBe('abandon'));
    click(button(document, '查看释义'));
    click(button(document, '记得'));
    await vi.waitFor(() => expect(mocks.reviewWord).toHaveBeenCalledWith('abandon', 3));
  });
});
