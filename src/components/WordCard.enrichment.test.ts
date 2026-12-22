import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { DictContextMatch, DictEntry, DictLearnerExtension } from '../lib';

const mocks = vi.hoisted(() => ({
  lookupLearnerExtension: vi.fn(),
  matchContextSense: vi.fn()
}));

vi.mock('../lib', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib')>();
  return { ...actual, ...mocks };
});

import WordCard from './WordCard.svelte';
import { ENGLISH_COACH_HANDOFF_KEY, readEnglishCoachHandoff } from './english/coach/handoff';

const entry: DictEntry = {
  word: 'address',
  phonetic: 'əˈdres',
  senses: [
    { pos: 'n.', meaning: '地址；演说' },
    { pos: 'v.', meaning: '处理，应对；向……讲话' }
  ],
  tags: ['cet4'],
  collins: 5,
  oxford: true,
  forms: ['address', 'addressed', 'addressing']
};

const extension: DictLearnerExtension = {
  word: 'address',
  collocations: [{ phrase: 'address an issue', meaning: '处理一个问题', pos: 'v.' }],
  examples: [{ en: 'We must address this issue.', zh: '我们必须处理这个问题。', source: 'original', sensePos: 'v.' }],
  secondarySenses: [{ pos: 'v.', meaning: '向……讲话', cue: '正式场合' }],
  confusables: [{ word: 'adress', diff: 'adress 是错误拼写。' }],
  derivations: [{ word: 'addressee', pos: 'n.', relation: '派生', meaning: '收件人' }]
};

const match: DictContextMatch = {
  senseIndex: 1,
  sense: { pos: 'v.', meaning: '处理，应对；向……讲话' },
  matchedCollocation: { phrase: 'address an issue', meaning: '处理一个问题' },
  reason: '句中后接 issue，取“处理”义。',
  confidence: 'high'
};

let app: ReturnType<typeof mount> | null = null;

function mountCard(overrides: Record<string, unknown> = {}) {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  app = mount(WordCard, {
    target: document.body,
    props: {
      query: 'address',
      result: { query: 'address', entry, via: 'exact' },
      loading: false,
      anchorRect: { left: 80, right: 110, top: 120, bottom: 142 },
      sentence: 'We must address this issue right away.',
      articleId: 'article-1',
      articleTitle: 'A Study Habit',
      saved: false,
      onSavedChange: vi.fn(),
      onClose: vi.fn(),
      onGoSettings: vi.fn(),
      ...overrides
    }
  });
  flushSync();
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  mocks.lookupLearnerExtension.mockResolvedValue(extension);
  mocks.matchContextSense.mockResolvedValue(match);
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  history.replaceState(null, '', '#/');
});

describe('WordCard dictionary enrichment and Coach handoff', () => {
  it('shows the context-matched sense and extension data for the current sentence', async () => {
    mountCard();
    await vi.waitFor(() => expect(mocks.matchContextSense).toHaveBeenCalledWith(entry, 'We must address this issue right away.', extension));
    await vi.waitFor(() => expect(document.body.textContent).toContain('在当前语境中'));
    const text = document.body.textContent ?? '';
    expect(text).toContain('处理，应对');
    expect(text).toContain('address an issue');
    expect(text).toContain('We must address this issue.');
    expect(text).toContain('熟词僻义');
    expect(text).toContain('易混词辨析');
    expect(text).toContain('派生词');
    expect(text).toContain('addressee');
  });

  it('hands off the word and its sentence to the Coach workspace', () => {
    const onClose = vi.fn();
    mountCard({ onClose });
    const button = [...document.querySelectorAll<HTMLButtonElement>('button')].find((node) =>
      node.textContent?.includes('用 Coach 学这个词')
    )!;
    button.click();
    flushSync();
    expect(onClose).toHaveBeenCalled();
    const handoff = readEnglishCoachHandoff();
    expect(handoff).toEqual(
      expect.objectContaining({
        articleId: 'article-1',
        articleTitle: 'A Study Habit',
        text: 'We must address this issue right away.',
        word: 'address',
        prompt: expect.stringContaining('「address」')
      })
    );
    expect(sessionStorage.getItem(ENGLISH_COACH_HANDOFF_KEY)).not.toBeNull();
    expect(window.location.hash).toBe('#/english?from=read');
  });
});
