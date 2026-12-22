import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { createArticle, importText, listArticles, updateArticleMeta } from '../lib';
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

  it('filters the English shelf by reading namespace so general reading articles do not mix in', async () => {
    const general = await createArticle({
      title: '通用阅读命名空间文章不应混入',
      kind: 'text',
      blocks: [{ type: 'p', text: '这是属于通用阅读空间的正文。' }],
      readingNamespace: 'reading'
    });
    const explicitEnglish = await importText(
      'An explicit English namespace article for the shelf.',
      '英语命名空间显式文章',
      { readingNamespace: 'english' }
    );
    const groupedEnglish = await importText(
      'Another English article grouped by its material role.',
      '英语角色分组文章'
    );
    await updateArticleMeta(groupedEnglish.id, { roleOverride: 'english-reading' });
    const unattached = await importText(
      '这是一份未归属课程的普通材料。',
      '未归属资料不应出现在英语书架'
    );

    const all = await listArticles();
    expect(all.find((item) => item.id === general.id)?.role).toBe('course-material');
    expect(all.find((item) => item.id === explicitEnglish.id)?.readingNamespace).toBe('english');
    expect(all.find((item) => item.id === unattached.id)?.role).toBe('course-material');

    app = mount(LibraryView, {
      target: document.body,
      props: {
        namespace: 'english',
        onOpenArticle: vi.fn(),
        onGoReview: vi.fn(),
        onGoSettings: vi.fn()
      }
    });
    flushSync();

    await vi.waitFor(
      () => expect(document.body.textContent).toContain('英语命名空间显式文章'),
      { timeout: 8000 }
    );
    await vi.waitFor(
      () => expect(document.body.textContent).toContain('英语角色分组文章'),
      { timeout: 8000 }
    );
    expect(document.body.textContent).not.toContain('通用阅读命名空间文章不应混入');
    expect(document.body.textContent).not.toContain('未归属资料不应出现在英语书架');
    expect(document.body.textContent).not.toContain('中文未归属材料');
  });

  it('filters the reading namespace symmetrically when namespace is reading', async () => {
    const general = await createArticle({
      title: '通用阅读命名空间文章可见',
      kind: 'text',
      blocks: [{ type: 'p', text: '这是属于通用阅读空间的另一篇正文。' }],
      readingNamespace: 'reading'
    });
    const english = await importText(
      'An English reading article hidden from the general shelf.',
      '英语命名空间文章不应出现在通用阅读'
    );
    await updateArticleMeta(english.id, { roleOverride: 'english-reading' });

    app = mount(LibraryView, {
      target: document.body,
      props: {
        namespace: 'reading',
        onOpenArticle: vi.fn(),
        onGoReview: vi.fn(),
        onGoSettings: vi.fn()
      }
    });
    flushSync();

    await vi.waitFor(
      () =>
        expect(document.querySelector('section[aria-label="其他资料"]')?.textContent).toContain(
          '通用阅读命名空间文章可见'
        ),
      { timeout: 8000 }
    );
    expect(document.body.textContent).not.toContain('英语命名空间文章不应出现在通用阅读');
    const stored = (await listArticles()).find((item) => item.id === general.id);
    expect(stored?.readingNamespace).toBe('reading');
  });
});
