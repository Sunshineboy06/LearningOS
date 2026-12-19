import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { importText, listArticles, updateArticleMeta } from '../lib';
import { countHanChars, setReadRatioV2 } from '../components/reader/materialText';
import LibraryView from './LibraryView.svelte';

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

describe('LibraryView reading record and display counts', () => {
  it('labels reading position separately from manual completion and counts Chinese by characters', async () => {
    const chineseText = '这是一段纯中文短文，用来检查字数显示。';
    const chinese = await importText(chineseText, '纯中文短文');
    await updateArticleMeta(chinese.id, { roleOverride: 'english-reading' });
    setReadRatioV2(chinese.id, 1);
    const english = await importText(
      'A short English article for the library shelf.',
      'English Shelf Article'
    );
    expect(english.wordCount).toBeGreaterThan(0);
    expect(chinese.wordCount).toBe(0);

    app = mount(LibraryView, {
      target: document.body,
      props: {
        onOpenArticle: vi.fn(),
        onGoReview: vi.fn(),
        onGoSettings: vi.fn()
      }
    });
    flushSync();

    await vi.waitFor(() => expect(document.querySelectorAll('.book').length).toBe(2), {
      timeout: 8000
    });
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain(
        `${countHanChars(chineseText).toLocaleString()} 字`
      )
    );

    const cards = Array.from(document.querySelectorAll('.book'));
    const chineseCard = cards.find((card) => card.textContent?.includes('纯中文短文'))!;
    const englishCard = cards.find((card) => card.textContent?.includes('English Shelf Article'))!;

    expect(chineseCard.textContent).toContain('阅读位置：已读完');
    expect(chineseCard.querySelector('.badge')?.textContent).toBe('未标记');
    expect(chineseCard.textContent).not.toContain('0 词');
    expect(englishCard.textContent).toContain(' 词');
    expect(englishCard.textContent).toContain('阅读位置：未读');

    // Marking completion manually changes only the status badge, not the reading record.
    await updateArticleMeta(chinese.id, { studyStatus: 'completed' });
    await vi.waitFor(() => {
      const card = Array.from(document.querySelectorAll('.book')).find((item) =>
        item.textContent?.includes('纯中文短文')
      );
      expect(card?.textContent).toContain('已学习');
      expect(card?.textContent).toContain('阅读位置：已读完');
    });

    const stored = (await listArticles()).find((item) => item.id === chinese.id);
    expect(stored?.wordCount).toBe(0);
  });

  it('keeps non-English materials that are not attached to a course visible under 其他资料', async () => {
    const material = await importText('这是一份暂未归属任何课程的中文材料。', '中文未归属材料');
    expect((await listArticles()).find((item) => item.id === material.id)?.role).toBe('course-material');

    app = mount(LibraryView, {
      target: document.body,
      props: {
        onOpenArticle: vi.fn(),
        onGoReview: vi.fn(),
        onGoSettings: vi.fn()
      }
    });
    flushSync();

    await vi.waitFor(
      () => expect(document.querySelector('section[aria-label="其他资料"]')?.textContent).toContain('中文未归属材料'),
      { timeout: 8000 }
    );
    const other = document.querySelector('section[aria-label="其他资料"]');
    expect(other?.textContent).toContain('中文未归属材料');
    const shelf = document.querySelector('section[aria-label="我的书架"]');
    expect(shelf?.textContent).not.toContain('中文未归属材料');
  });
});
