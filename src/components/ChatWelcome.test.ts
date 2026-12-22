import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';

vi.mock('../lib', () => ({
  classifyMaterial: (a: { spaceId?: string; sourceType?: string; sample?: string }) =>
    a.spaceId || ['textbook', 'slides', 'notes', 'exercise'].includes(a.sourceType ?? '')
      ? 'course-material'
      : /[\u4e00-\u9fff]/.test(a.sample ?? '')
        ? 'course-material'
        : 'english-reading'
}));

import ChatWelcome, {
  buildWelcomeText,
  questionsFor,
  quickGroupForArticle,
  readNickname,
  variantFor,
  type WelcomeSpec
} from './ChatWelcome.svelte';

let app: ReturnType<typeof mount> | null = null;

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('ChatWelcome helpers', () => {
  it('reads lo.nickname directly, trimmed and capped at 12 characters', () => {
    expect(readNickname()).toBe('');
    localStorage.setItem('lo.nickname', '  小田  ');
    expect(readNickname()).toBe('小田');
    localStorage.setItem('lo.nickname', '一二三四五六七八九十十一十二十三');
    expect(readNickname()).toBe('一二三四五六七八九十十一');
  });

  it('maps material types to quick-question groups, falling back to textbook', () => {
    const base = { kind: 'pdf' as const, title: '材料' };
    expect(quickGroupForArticle({ ...base, sourceType: 'exercise' })).toBe('exam');
    expect(quickGroupForArticle({ ...base, sourceType: 'textbook' })).toBe('textbook');
    expect(quickGroupForArticle({ ...base, sourceType: 'slides' })).toBe('textbook');
    expect(quickGroupForArticle({ ...base, sourceType: 'notes' })).toBe('textbook');
    expect(quickGroupForArticle({ ...base, sourceType: 'other' })).toBe('textbook');
    expect(quickGroupForArticle({ ...base, sourceType: 'article' })).toBe('article');
    // No sourceType: an English web article is an English article, Chinese notes count as course material.
    expect(quickGroupForArticle({ kind: 'web', title: 'Reading', blocks: [{ type: 'p', text: 'Hello world' }] })).toBe('article');
    expect(quickGroupForArticle({ kind: 'pdf', title: '讲义', blocks: [{ type: 'p', text: '极限的定义' }] })).toBe('textbook');
    expect(quickGroupForArticle(base)).toBe('textbook');
  });

  it('offers the agreed quick questions per group', () => {
    expect(questionsFor({ kind: 'reader', materialGroup: 'exam' })).toEqual(['带我做第一题', '这页考什么', '先讲讲考点']);
    expect(questionsFor({ kind: 'reader', materialGroup: 'textbook' })).toEqual(['这页讲了什么', '帮我出两道题']);
    expect(questionsFor({ kind: 'reader', materialGroup: 'article' })).toEqual(['这段在说什么', '挑几个生词讲讲']);
    expect(questionsFor({ kind: 'reader', materialGroup: 'free' })).toEqual(['随便问问']);
    expect(questionsFor({ kind: 'reader' })).toEqual(['这页讲了什么', '帮我出两道题']);
    expect(questionsFor({ kind: 'free' })).toEqual(['随便问问']);
    expect(questionsFor({ kind: 'lesson' })).toEqual(['这页讲了什么', '帮我出两道题']);
    expect(questionsFor({ kind: 'exam' })).toEqual(['带我做第一题', '这页考什么', '先讲讲考点']);
  });

  it('composes a reader opening line with nickname, material name, page and type-specific invite', () => {
    const spec: WelcomeSpec = { kind: 'reader', title: '高等数学', page: 3, materialGroup: 'textbook' };
    const variant = variantFor(spec, 42);
    const text = buildWelcomeText(spec, '小田', variant);
    expect(text.startsWith('小田，在看《高等数学》第 3 页呀。')).toBe(true);
    expect(text.length).toBeGreaterThan('小田，在看《高等数学》第 3 页呀。'.length);

    const noPage = buildWelcomeText({ ...spec, page: undefined }, '', variant);
    expect(noPage.startsWith('在看《高等数学》呀。')).toBe(true);
    expect(noPage).not.toContain('同学');
    expect(noPage).not.toContain('小田');

    // Each material group has multiple sentence patterns.
    const texts = new Set<number>();
    for (let v = 0; v < 12; v++) texts.add(v % 3);
    const examVariants = new Set(Array.from({ length: 3 }, (_, v) => buildWelcomeText({ ...spec, materialGroup: 'exam' }, '', v)));
    expect(examVariants.size).toBe(3);
    expect(texts.size).toBe(3);
  });

  it('mentions lesson and exam names in companion scenes', () => {
    const lesson = buildWelcomeText({ kind: 'lesson', title: '第 3 讲 极限' }, '小田', 0);
    expect(lesson.startsWith('小田，')).toBe(true);
    expect(lesson).toContain('《第 3 讲 极限》');

    const exam = buildWelcomeText({ kind: 'exam', title: '高数期末' }, '', 1);
    expect(exam.startsWith('「高数期末」')).toBe(true);
    expect(exam).not.toContain('同学');

    const free = buildWelcomeText({ kind: 'free' }, '', 0);
    expect(free.length).toBeGreaterThan(0);
  });
});

describe('ChatWelcome component', () => {
  it('renders the opening bubble and sends a clicked quick question', async () => {
    localStorage.setItem('lo.nickname', '小田');
    const onAsk = vi.fn();
    app = mount(ChatWelcome, {
      target: document.body,
      props: {
        spec: { kind: 'reader', title: '高数讲义', page: 5, materialGroup: 'textbook' },
        speaker: '伴读助手',
        onAsk
      }
    });
    flushSync();

    const bubble = document.querySelector('.welcome-bubble');
    const text = bubble?.getAttribute('aria-label') ?? '';
    expect(text.startsWith('小田，在看《高数讲义》第 5 页呀。')).toBe(true);
    expect(bubble?.textContent).toBe(text);
    expect(document.querySelectorAll('.tw-char').length).toBe(Array.from(text).length);

    const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('.welcome-chip'));
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(['这页讲了什么', '帮我出两道题']);
    buttons[1].click();
    expect(onAsk).toHaveBeenCalledWith('帮我出两道题');
  });

  it('disables quick questions when asked to', () => {
    app = mount(ChatWelcome, {
      target: document.body,
      props: {
        spec: { kind: 'exam', title: '高数期末' },
        disabled: true,
        onAsk: vi.fn()
      }
    });
    flushSync();
    const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('.welcome-chip'));
    expect(buttons.length).toBe(3);
    expect(buttons.every((b) => b.disabled)).toBe(true);
    expect(document.body.textContent).toContain('高数期末');
  });

  it('opens as Ice by default and mentions Ice in the opening lines', () => {
    const free = buildWelcomeText({ kind: 'free' }, '', 0);
    expect(free).toContain('Ice');
    const lesson = buildWelcomeText({ kind: 'lesson', title: '第 3 讲 极限' }, '', 0);
    expect(lesson).toContain('Ice');
    expect(lesson).toContain('《第 3 讲 极限》');
    const exam = buildWelcomeText({ kind: 'exam', title: '高数期末' }, '', 0);
    expect(exam).toContain('Ice');
    expect(exam).not.toContain('同学');
    const reader = buildWelcomeText({ kind: 'reader', title: '高数讲义', page: 2, materialGroup: 'textbook' }, '', 0);
    expect(reader.startsWith('在看《高数讲义》第 2 页呀。')).toBe(true);
  });

  it('renders the default Ice speaker with a BlurText entrance and honours reduced motion', () => {
    const original = window.matchMedia;
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query: string) => ({
        matches: query.includes('prefers-reduced-motion'),
        media: query,
        onchange: null,
        addEventListener: () => {},
        removeEventListener: () => {},
        addListener: () => {},
        removeListener: () => {},
        dispatchEvent: () => false
      })
    });
    try {
      app = mount(ChatWelcome, {
        target: document.body,
        props: { spec: { kind: 'free' }, onAsk: vi.fn() }
      });
      flushSync();
      const role = document.querySelector('.welcome-role')!;
      expect(role.textContent?.trim()).toBe('Ice');
      const blur = role.querySelector('[data-motion="blur-text"]')!;
      expect(blur).not.toBeNull();
      expect(blur.getAttribute('data-reduced')).toBe('true');
      expect(blur.getAttribute('data-animate')).toBe('false');
      expect(document.querySelector('.welcome-bubble')?.textContent).toContain('Ice');
    } finally {
      Object.defineProperty(window, 'matchMedia', { configurable: true, value: original });
    }
  });

  it('disables per-character welcome animation under prefers-reduced-motion', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/components/ChatWelcome.svelte'), 'utf8');
    expect(source).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)/);
    expect(source).toMatch(/\.tw-char\s*\{[^}]*animation:\s*none/);
  });
});
