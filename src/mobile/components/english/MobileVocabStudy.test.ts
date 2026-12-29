import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { SavedWord, VocabBookToday } from '../../../lib';
import MobileVocabDeck from './MobileVocabDeck.svelte';
import MobileVocabListStudy from './MobileVocabListStudy.svelte';
import {
  blindZhPrompt,
  buildStudyCards,
  cardFromSavedWord,
  shapeEntry,
  shuffleItems,
  summaryText,
  vocabMetaBadges,
  type VocabDeckCard
} from './mobileVocabStudy';

let app: ReturnType<typeof mount> | null = null;
let hapticSpy: ReturnType<typeof vi.fn>;

function mountComponent(component: Parameters<typeof mount>[0], props: Record<string, unknown>) {
  if (app) {
    unmount(app);
    app = null;
  }
  document.body.innerHTML = '';
  app = mount(component, { target: document.body, props });
  flushSync();
}

function cleanup() {
  if (app) {
    unmount(app);
    app = null;
  }
  document.body.innerHTML = '';
}

function click(element: Element) {
  (element as HTMLElement).click();
  flushSync();
}

function bodyText(): string {
  return document.body.textContent ?? '';
}

beforeEach(() => {
  hapticSpy = vi.fn();
  (window as unknown as { __LO_ANDROID__?: unknown }).__LO_ANDROID__ = { haptic: hapticSpy };
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  delete (window as unknown as { __LO_ANDROID__?: unknown }).__LO_ANDROID__;
  vi.restoreAllMocks();
});

const richCard: VocabDeckCard = {
  id: 'abandon',
  word: 'abandon',
  phonetic: '/əˈbændən/',
  definition: 'v. 放弃；抛弃',
  senses: [
    { pos: 'v.', meaning: '放弃；抛弃' },
    { pos: 'v.', meaning: '离弃' },
    { pos: 'n.', meaning: '放任' },
    { pos: 'n.', meaning: '[计] 丢弃' }
  ],
  example: 'They had to abandon the plan.',
  meta: { word: 'abandon', rank: 1200, cefr: 'B2', difficulty: 'core', examFrequency: 12 },
  kind: 'new'
};

describe('移动背词数据整理', () => {
  it('把电脑端释义按词性分组并拆出专业释义', () => {
    const shape = shapeEntry({ senses: richCard.senses ?? [] });
    expect(shape.common).toEqual([
      { pos: 'v.', meanings: ['放弃；抛弃', '离弃'] },
      { pos: 'n.', meanings: ['放任'] }
    ]);
    expect(shape.domain).toEqual([{ label: '计', pos: 'n.', meaning: '丢弃' }]);
    expect(summaryText({ senses: richCard.senses ?? [] })).toBe('v. 放弃；抛弃；离弃；n. 放任');
  });

  it('遮英文时隐藏英文提示，不泄露词头或括号里的英文', () => {
    const card: VocabDeckCard = {
      word: 'run',
      senses: [{ pos: 'v.', meaning: '跑；经营（run a shop）' }],
      definition: 'v. 跑'
    };
    const prompt = blindZhPrompt(card);
    expect(prompt).toContain('跑');
    expect(prompt).not.toContain('run');
    expect(prompt).not.toContain('shop');
  });

  it('合并今日新词与到期复习并去重，保留音标、释义与 Meta', () => {
    const today = {
      book: null,
      newWords: [
        {
          word: 'online',
          order: 1,
          meta: { word: 'online', rank: 2257, cefr: 'A2', difficulty: 'basic', examFrequency: 126 },
          entry: {
            word: 'online',
            phonetic: 'ˌɒnˈlaɪn',
            senses: [{ pos: 'adj.', meaning: '在线的' }],
            tags: ['cet4'],
            collins: 3,
            oxford: true,
            forms: ['online']
          }
        }
      ],
      learnedToday: 0,
      dailyNew: 10,
      dueCount: 2,
      otherBooks: []
    } satisfies VocabBookToday;
    const due: SavedWord[] = [
      {
        word: 'online',
        savedAt: 1,
        contexts: [],
        srs: { due: 1, stability: 1, difficulty: 1, elapsedDays: 0, scheduledDays: 0, reps: 1, lapses: 0, state: 2 },
        entry: { word: 'online', senses: [], tags: [], collins: 0, oxford: false, forms: ['online'] }
      },
      {
        word: 'career',
        savedAt: 1,
        contexts: [{ articleId: 'a', articleTitle: 't', sentence: 'A long career.', addedAt: 1 }],
        srs: { due: 1, stability: 1, difficulty: 1, elapsedDays: 0, scheduledDays: 0, reps: 1, lapses: 0, state: 2 },
        entry: {
          word: 'career',
          phonetic: 'kəˈrɪə',
          senses: [{ pos: 'n.', meaning: '职业' }],
          tags: [],
          collins: 4,
          oxford: true,
          forms: ['career']
        }
      }
    ];

    const cards = buildStudyCards(today, due);
    expect(cards.map((card) => card.word)).toEqual(['online', 'career']);
    expect(cards[0]).toMatchObject({
      phonetic: '/ˌɒnˈlaɪn/',
      definition: 'adj. 在线的',
      kind: 'new',
      meta: today.newWords[0].meta
    });
    expect(cards[1]).toMatchObject({
      phonetic: '/kəˈrɪə/',
      example: 'A long career.',
      kind: 'review'
    });
    expect(cards[1].senses).toEqual([{ pos: 'n.', meaning: '职业' }]);
    expect(cardFromSavedWord(due[1]).kind).toBe('review');
    expect(vocabMetaBadges(today.newWords[0].meta).map((badge) => badge.label)).toEqual([
      '真题 126 次',
      '基础',
      'CEFR A2',
      '词频 #2257'
    ]);
  });

  it('随机打乱返回新数组且保留全部元素', () => {
    const input = ['a', 'b', 'c', 'd'];
    const shuffled = shuffleItems(input, () => 0);
    expect(shuffled).toHaveLength(4);
    expect([...shuffled].sort()).toEqual(['a', 'b', 'c', 'd']);
    expect(shuffled).not.toEqual(input);
    expect(input).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('MobileVocabDeck 丰富词卡', () => {
  it('翻面展示完整词性释义、专业释义、Meta 与词典拓展，并提供朗读', () => {
    const onReveal = vi.fn();
    const onSpeak = vi.fn();
    mountComponent(MobileVocabDeck, {
      cards: [richCard],
      bookTitle: '四级真题高频词',
      extensions: {
        abandon: {
          word: 'abandon',
          collocations: [{ phrase: 'abandon ship', meaning: '弃船', pos: 'v.' }]
        }
      },
      onReveal,
      onSpeak
    });

    expect(bodyText()).toContain('CEFR B2');
    expect(bodyText()).toContain('真题 12 次');
    expect(bodyText()).toContain('核心');
    expect(bodyText()).toContain('词频 #1200');
    expect(bodyText()).not.toContain('弃船');

    click(document.querySelector('.m-vocab-card')!);
    expect(bodyText()).toContain('放弃；抛弃');
    expect(bodyText()).toContain('专业释义 · 1');
    expect(onReveal).toHaveBeenCalledWith(richCard);
    expect(bodyText()).toContain('常见搭配');
    expect(bodyText()).toContain('abandon ship');
    expect(bodyText()).toContain('弃船');

    const speak = document.querySelector<HTMLButtonElement>('.m-vocab-speak')!;
    click(speak);
    expect(onSpeak).toHaveBeenCalledWith('abandon');
    expect(bodyText()).toContain('放弃；抛弃');
  });
});

describe('MobileVocabListStudy 列表背诵', () => {
  const cards: VocabDeckCard[] = [
    richCard,
    {
      id: 'book',
      word: 'book',
      phonetic: '/bʊk/',
      definition: 'n. 书',
      senses: [{ pos: 'n.', meaning: '书' }],
      kind: 'new'
    }
  ];

  it('遮英文、遮中文、对照三种模式与逐词揭示、评分', async () => {
    const onReveal = vi.fn();
    const onRate = vi.fn().mockResolvedValue(undefined);
    mountComponent(MobileVocabListStudy, {
      cards,
      bookTitle: '四级真题高频词',
      onReveal,
      onRate
    });

    let row = document.querySelector<HTMLElement>('[data-vocab-row="abandon"]')!;
    expect(row.textContent).toContain('点击显示英文');
    expect(row.textContent).toContain('放弃');
    expect(row.textContent).not.toContain('abandon');

    click(row.querySelector('.m-vlist-cover')!);
    expect(onReveal).toHaveBeenCalledWith(richCard);
    expect(row.textContent).toContain('abandon');
    expect(row.textContent).toContain('They had to abandon the plan.');
    expect(row.querySelectorAll('[data-list-rating]')).toHaveLength(4);

    click(row.querySelector('[data-list-rating="remembered"]')!);
    await Promise.resolve();
    flushSync();
    expect(onRate).toHaveBeenCalledWith({ card: richCard, rating: 'remembered' });

    click(document.querySelector('[data-mask="zh"]')!);
    row = document.querySelector<HTMLElement>('[data-vocab-row="book"]')!;
    expect(row.textContent).toContain('book');
    expect(row.textContent).toContain('点击显示释义');
    expect(row.textContent).not.toContain('n. 书');
    click(row.querySelector('.m-vlist-cover')!);
    expect(row.textContent).toContain('书');

    click(document.querySelector('[data-mask="none"]')!);
    const bookRow = document.querySelector<HTMLElement>('[data-vocab-row="book"]')!;
    expect(bookRow.textContent).toContain('book');
    expect(bookRow.textContent).toContain('书');
    expect(bookRow.querySelectorAll('[data-list-rating]')).toHaveLength(4);
  });

  it('列表背完显示空态并可回到卡片', () => {
    const onBackToCard = vi.fn();
    mountComponent(MobileVocabListStudy, { cards: [], onBackToCard });
    expect(bodyText()).toContain('列表已背完');
    click(document.querySelector('.m-vlist-empty-btn')!);
    expect(onBackToCard).toHaveBeenCalledTimes(1);
  });
});
