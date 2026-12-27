import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import {
  createArticle,
  createSpace,
  importText,
  listReadingArticles,
  updateArticleMeta,
  type BookshelfDaily,
  type BookshelfItem,
  type BookshelfSettings
} from '../lib';
import { db } from '../lib/db';
import ReadingHomeView from './ReadingHomeView.svelte';
import ReadingHomeViewHarness from './ReadingHomeViewHarness.svelte';
import type { BookshelfClient } from '../components/reading/bookshelfClient';
import {
  createCustomFolder,
  readShelfFolderState,
  writeShelfFolderState
} from '../components/reading/shelfFolders';

let app: ReturnType<typeof mount> | null = null;

const body = () => document.body.textContent ?? '';
const wait = (fn: () => void) => vi.waitFor(fn, { timeout: 6000, interval: 20 });

function setInput(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
}

function setSelect(el: HTMLSelectElement, value: string) {
  el.value = value;
  el.dispatchEvent(new Event('change', { bubbles: true }));
  flushSync();
}

function makeItem(id: string, overrides: Partial<BookshelfItem> = {}): BookshelfItem {
  return {
    namespace: 'reading',
    articleId: `article-${id}`,
    title: `今日推送 ${id}`,
    url: `https://example.com/${id}`,
    contentHash: `hash-${id}`,
    date: '2026-12-22',
    source: 'example.com',
    summary: `今日推送 ${id} 的摘要`,
    minutes: 3,
    ...overrides
  };
}

function makeDaily(items: BookshelfItem[], overrides: Partial<BookshelfDaily> = {}): BookshelfDaily {
  return {
    date: '2026-12-22',
    items,
    errors: [],
    enabled: true,
    lastPushDate: '2026-12-22',
    ...overrides
  };
}

function makeClient(daily: BookshelfDaily, settings: BookshelfSettings): BookshelfClient {
  return {
    getDaily: async () => daily,
    getSettings: async () => settings,
    refresh: async () => daily,
    setSettings: async (next) => next
  };
}

function tabButton(id: string): HTMLButtonElement {
  const el = document.querySelector<HTMLButtonElement>(`button[role="tab"][data-tab="${id}"]`);
  if (!el) throw new Error('找不到 tab ' + id);
  return el;
}

beforeEach(async () => {
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  await Promise.all([
    db.articles.clear(),
    db.articleSummaries.clear(),
    db.materialBlobs.clear(),
    db.materialPages.clear(),
    db.metadata.clear(),
    db.spaces.clear()
  ]);
  // Default daily push is enabled; pin this UI test suite offline unless it injects a client.
  vi.stubGlobal('fetch', vi.fn(() => {
    throw new Error('测试不联网');
  }));
  await db.metadata.put({
    key: 'ice.bookshelf.settings.v1',
    value: JSON.stringify({ enabled: false, dailyLimit: 3, sources: ['https://example.com/feed'] })
  });
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  localStorage.clear();
  window.history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
});

describe('ReadingHomeView', () => {
  it('switches between 书架 / 今日推送 / 发现 tabs with roving keyboard focus and opens import from the header button', async () => {
    const onOpenArticle = vi.fn();
    const onTabChange = vi.fn();
    const onNavigate = vi.fn();
    app = mount(ReadingHomeView, {
      target: document.body,
      props: { initialTab: 'daily', onOpenArticle, onTabChange, onNavigate }
    });
    flushSync();

    expect(document.querySelector('[data-panel="daily"]')).toBeTruthy();
    expect(tabButton('daily').getAttribute('aria-selected')).toBe('true');
    expect(tabButton('shelf').getAttribute('tabindex')).toBe('-1');

    tabButton('shelf').click();
    flushSync();
    expect(onTabChange).toHaveBeenLastCalledWith('shelf');
    expect(document.querySelector('[data-panel="shelf"]')).toBeTruthy();
    await wait(() => expect(body()).toContain('阅读空间还是空的'));

    tabButton('discover').click();
    flushSync();
    expect(document.querySelector('[data-panel="discover"]')).toBeTruthy();
    const siteLink = document.querySelector<HTMLAnchorElement>('a.site');
    expect(siteLink).toBeTruthy();
    expect(siteLink?.target).toBe('_blank');
    expect(siteLink?.rel).toContain('noopener');
    expect(siteLink?.rel).toContain('noreferrer');

    // Level filter persists under the same key as the standalone SitesView.
    const levelChip = Array.from(document.querySelectorAll<HTMLButtonElement>('.preset-chip')).find(
      (el) => el.textContent?.trim() === '入门'
    );
    levelChip?.click();
    flushSync();
    expect(localStorage.getItem('lo.sites.level')).toBe('入门');

    // ArrowRight moves to the next tab and focuses it; the last tab wraps back to 书架.
    const tablist = document.querySelector('[role="tablist"]') as HTMLElement;
    tablist.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    flushSync();
    expect(onTabChange).toHaveBeenLastCalledWith('shelf');
    expect(document.querySelector('[data-panel="shelf"]')).toBeTruthy();
    expect(document.activeElement).toBe(tabButton('shelf'));

    // The header 「添加资料」 button is the single import entry; there is no separate 导入 tab.
    expect(document.querySelector('button[role="tab"][data-tab="import"]')).toBeNull();
    const fileClick = vi.spyOn(HTMLInputElement.prototype, 'click');
    const importBtn = document.querySelector('.rh-import-btn') as HTMLButtonElement;
    importBtn.click();
    flushSync();
    expect(onTabChange).toHaveBeenLastCalledWith('import');
    expect(document.querySelector('[data-panel="import"]')).toBeTruthy();
    expect(importBtn.getAttribute('aria-current')).toBe('page');
    const fileInput = document.querySelector<HTMLInputElement>('#reading-import-file');
    expect(fileInput).toBeTruthy();
    expect(fileClick.mock.contexts).not.toContain(fileInput);
    fileClick.mockRestore();

    const englishLink = document.querySelector<HTMLAnchorElement>(
      'a[href="#/reading?tab=shelf&folder=english"]'
    );
    expect(englishLink).toBeTruthy();
    englishLink?.click();
    expect(onNavigate).toHaveBeenCalledWith('/reading?tab=shelf&folder=english');
  });

  it('opens the picker only via the explicit file action, never via the header', async () => {
    const onTabChange = vi.fn();
    const fileClick = vi.spyOn(HTMLInputElement.prototype, 'click');
    app = mount(ReadingHomeView, {
      target: document.body,
      props: { initialTab: 'shelf', onOpenArticle: vi.fn(), onTabChange }
    });
    flushSync();

    const importBtn = document.querySelector('.rh-import-btn') as HTMLButtonElement;
    expect(importBtn.getAttribute('aria-current')).toBeNull();
    importBtn.click();
    flushSync();
    expect(document.querySelector('[data-panel="import"]')).toBeTruthy();
    expect(importBtn.getAttribute('aria-current')).toBe('page');
    expect(importBtn.classList.contains('is-active')).toBe(true);
    const fileInput = document.querySelector<HTMLInputElement>('#reading-import-file');
    expect(fileClick.mock.contexts).not.toContain(fileInput);

    fileClick.mockClear();
    importBtn.click();
    flushSync();
    expect(onTabChange).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-panel="import"]')).toBeTruthy();
    expect(fileClick.mock.contexts).not.toContain(fileInput);

    Array.from(document.querySelectorAll<HTMLButtonElement>('.import-panel button')).find(b => b.textContent?.includes('导入文件'))!.click();
    expect(fileClick.mock.contexts).toContain(fileInput);
    // A later deep link back to the import panel must not replay the picker request.
    fileClick.mockClear();
    tabButton('shelf').click();
    flushSync();
    window.history.replaceState(null, '', '#/reading?tab=import');
    window.dispatchEvent(new Event('hashchange'));
    flushSync();
    expect(document.querySelector('[data-panel="import"]')).toBeTruthy();
    expect(fileClick).not.toHaveBeenCalled();
    fileClick.mockRestore();
  });

  it('syncs the active tab when initialTab changes while mounted without re-emitting onTabChange', async () => {
    const onTabChange = vi.fn();
    const harness = mount(ReadingHomeViewHarness, {
      target: document.body,
      props: {
        initialTab: 'daily',
        onOpenArticle: vi.fn(),
        onTabChange,
        onNavigate: vi.fn()
      }
    }) as unknown as ReturnType<typeof mount> & {
      setInitialTab: (tab: 'daily' | 'shelf' | 'discover' | 'import' | undefined) => void;
    };
    app = harness;
    flushSync();

    expect(tabButton('daily').getAttribute('aria-selected')).toBe('true');
    expect(document.querySelector('[data-panel="daily"]')).toBeTruthy();

    harness.setInitialTab('shelf');
    flushSync();
    expect(tabButton('shelf').getAttribute('aria-selected')).toBe('true');
    expect(tabButton('daily').getAttribute('aria-selected')).toBe('false');
    expect(document.querySelector('[data-panel="shelf"]')).toBeTruthy();
    expect(document.querySelector('[data-panel="daily"]')).toBeNull();
    expect(onTabChange).not.toHaveBeenCalled();

    // undefined / invalid external values must not reset the current tab.
    harness.setInitialTab(undefined);
    flushSync();
    expect(tabButton('shelf').getAttribute('aria-selected')).toBe('true');
    expect(document.querySelector('[data-panel="shelf"]')).toBeTruthy();
    expect(onTabChange).not.toHaveBeenCalled();

    // User clicks still emit exactly one onTabChange.
    (document.querySelector('.rh-import-btn') as HTMLButtonElement).click();
    flushSync();
    expect(onTabChange).toHaveBeenCalledTimes(1);
    expect(onTabChange).toHaveBeenLastCalledWith('import');
    expect(document.querySelector('[data-panel="import"]')).toBeTruthy();
  });

  it('defaults to the bookshelf on a bare reading route and follows hash/history tab changes', async () => {
    const onTabChange = vi.fn();
    app = mount(ReadingHomeView, {
      target: document.body,
      props: { onOpenArticle: vi.fn(), onTabChange }
    });
    flushSync();
    expect(tabButton('shelf').getAttribute('aria-selected')).toBe('true');
    expect(document.querySelector('[data-panel="shelf"]')).toBeTruthy();
    expect(document.querySelector('[data-panel="daily"]')).toBeNull();

    const go = (hash: string, eventName: 'hashchange' | 'popstate' = 'hashchange') => {
      window.history.replaceState(null, '', hash);
      window.dispatchEvent(new Event(eventName));
      flushSync();
    };

    go('#/reading?tab=daily');
    expect(tabButton('daily').getAttribute('aria-selected')).toBe('true');
    expect(tabButton('shelf').getAttribute('aria-selected')).toBe('false');
    expect(document.querySelector('[data-panel="daily"]')).toBeTruthy();
    expect(document.querySelector('[data-panel="shelf"]')).toBeNull();
    expect(onTabChange).not.toHaveBeenCalled();

    go('#/reading?tab=shelf');
    expect(tabButton('shelf').getAttribute('aria-selected')).toBe('true');

    // Browser back to bare #/reading resets to 书架.
    go('#/reading', 'popstate');
    expect(tabButton('shelf').getAttribute('aria-selected')).toBe('true');
    expect(document.querySelector('[data-panel="shelf"]')).toBeTruthy();
    expect(document.querySelector('[data-panel="daily"]')).toBeNull();
    expect(onTabChange).not.toHaveBeenCalled();

    // Legacy /library deep links still resolve; import has no tab button of its own.
    go('#/library?tab=import');
    expect(document.querySelector('button[role="tab"][aria-selected="true"]')).toBeNull();
    expect(document.querySelector('[data-panel="import"]')).toBeTruthy();

    // Unrelated routes must never hijack the active tab.
    go('#/english?tab=read');
    expect(document.querySelector('[data-panel="import"]')).toBeTruthy();
    expect(onTabChange).not.toHaveBeenCalled();

    // Unknown tab values fall back to 书架 only on reading routes.
    go('#/reading?tab=nope');
    expect(tabButton('shelf').getAttribute('aria-selected')).toBe('true');
    expect(document.querySelector('[data-panel="shelf"]')).toBeTruthy();
    expect(onTabChange).not.toHaveBeenCalled();

    // Clicking a tab afterwards still reports exactly once.
    tabButton('discover').click();
    flushSync();
    expect(onTabChange).toHaveBeenCalledTimes(1);
    expect(onTabChange).toHaveBeenLastCalledWith('discover');
    expect(tabButton('discover').getAttribute('aria-selected')).toBe('true');
    expect(document.querySelector('[data-panel="discover"]')).toBeTruthy();
  });

  it('shows import guidance only once and remembers it', async () => {
    app = mount(ReadingHomeView, {
      target: document.body,
      props: { initialTab: 'import', onOpenArticle: vi.fn() }
    });
    flushSync();

    const hint = () => document.querySelector<HTMLElement>('[data-import-hint]');
    expect(hint()?.textContent).toContain('导入文件');
    expect(localStorage.getItem('lo.reading.importHint.v1')).toBe('1');

    (hint()!.querySelector('button') as HTMLButtonElement).click();
    flushSync();
    expect(hint()).toBeNull();

    unmount(app);
    app = mount(ReadingHomeView, {
      target: document.body,
      props: { initialTab: 'import', onOpenArticle: vi.fn() }
    });
    flushSync();
    expect(hint()).toBeNull();
  });

  it('honours the hash ?tab= query for deep links when initialTab is omitted', async () => {
    window.history.replaceState(null, '', '#/reading?tab=import');
    app = mount(ReadingHomeView, {
      target: document.body,
      props: { onOpenArticle: vi.fn() }
    });
    flushSync();
    expect(document.querySelector('[data-panel="import"]')).toBeTruthy();
  });

  it('groups course materials into one folder per course, English into its own folder, and keeps others as cards', async () => {
    const analysis = await createSpace({ name: '数学分析', category: 'math' });
    const linear = await createSpace({ name: '线性代数', category: 'math' });
    const course = await createArticle({
      title: '课程课件',
      kind: 'text',
      blocks: [{ type: 'p', text: '课程资料正文。' }],
      spaceId: analysis.id,
      sourceType: 'slides'
    });
    const linearCourse = await createArticle({
      title: '线代讲义',
      kind: 'text',
      blocks: [{ type: 'p', text: '线性代数课程资料正文。' }],
      spaceId: linear.id,
      sourceType: 'textbook'
    });
    const reading = await createArticle({
      title: '通用阅读书',
      kind: 'text',
      blocks: [{ type: 'p', text: '这是一本放进阅读空间的书的正文。' }],
      readingNamespace: 'reading'
    });
    const english = await importText(
      'A short English article that belongs to the English reading folder.',
      'English Only Shelf Item'
    );
    await updateArticleMeta(english.id, { roleOverride: 'english-reading' });

    const onOpenArticle = vi.fn();
    const onFolderChange = vi.fn();
    app = mount(ReadingHomeView, {
      target: document.body,
      props: { initialTab: 'shelf', onOpenArticle, onFolderChange }
    });
    flushSync();

    await wait(() => expect(document.querySelectorAll('.book').length).toBe(1));
    expect(body()).toContain('通用阅读书');
    expect(body()).not.toContain('English Only Shelf Item');
    expect(body()).not.toContain('课程课件');
    expect(document.querySelector('.book .badge')?.textContent).toContain('文本');
    const analysisFolder = document.querySelector(
      `.folder-card[data-folder="course-${analysis.id}"]`
    );
    const linearFolder = document.querySelector(
      `.folder-card[data-folder="course-${linear.id}"]`
    );
    expect(analysisFolder?.textContent).toContain('数学分析');
    expect(analysisFolder?.textContent).toContain('1 份');
    expect(linearFolder?.textContent).toContain('线性代数');
    expect(linearFolder?.textContent).toContain('1 份');
    expect(document.querySelector('.folder-card[data-folder="course"]')).toBeNull();
    expect(document.querySelector('.folder-card[data-folder="english"]')?.textContent).toContain('1 份');

    (document.querySelector('.book .cover') as HTMLButtonElement).click();
    expect(onOpenArticle).toHaveBeenCalledWith(reading.id, undefined);
    expect(course.id).toBeTruthy();
    expect(linearCourse.id).toBeTruthy();

    (analysisFolder as HTMLButtonElement).click();
    flushSync();
    expect(onFolderChange).toHaveBeenLastCalledWith(`course-${analysis.id}`);
    await wait(() => expect(body()).toContain('课程课件'));
    expect(body()).toContain('数学分析');
    expect(body()).not.toContain('线代讲义');
    expect(body()).not.toContain('通用阅读书');
    (document.querySelector('.folder-back') as HTMLButtonElement).click();
    flushSync();

    (document.querySelector('.folder-card[data-folder="english"]') as HTMLButtonElement).click();
    flushSync();
    expect(onFolderChange).toHaveBeenLastCalledWith('english');
    await wait(() => expect(body()).toContain('English Only Shelf Item'));
    expect(body()).not.toContain('通用阅读书');
    expect(document.querySelector('.book .badge')?.textContent).toContain('文本');
  });

  it('creates a custom folder, moves an unclassified item into it, persists, renames and deletes', async () => {
    const other = await createArticle({
      title: '待分类的文章',
      kind: 'text',
      blocks: [{ type: 'p', text: '正文内容。' }],
      readingNamespace: 'reading'
    });
    const onFolderChange = vi.fn();
    app = mount(ReadingHomeView, {
      target: document.body,
      props: { initialTab: 'shelf', onOpenArticle: vi.fn(), onFolderChange }
    });
    flushSync();
    await wait(() => expect(body()).toContain('待分类的文章'));

    (Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((btn) =>
      btn.textContent?.includes('新建文件夹')
    ))!.click();
    flushSync();
    const nameInput = document.querySelector<HTMLInputElement>('#reading-shelf-folder-name')!;
    nameInput.value = '论文写作';
    nameInput.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    (document.querySelector('form[aria-label="新建书架文件夹"]') as HTMLFormElement).dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true })
    );
    flushSync();

    const customCard = Array.from(document.querySelectorAll<HTMLButtonElement>('.folder-card')).find(
      (card) => card.textContent?.includes('论文写作')
    )!;
    expect(customCard).toBeTruthy();
    const customId = customCard.dataset.folder!;
    expect(customId).toMatch(/^f-/);

    const select = document.querySelector<HTMLSelectElement>(
      'select[aria-label="归入文件夹：待分类的文章"]'
    )!;
    select.value = customId;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();

    await wait(() =>
      expect(customCard.textContent).toContain('1 份')
    );
    expect(document.querySelector('.book')).toBeNull();
    expect(localStorage.getItem('lo.reading.shelf.folders.v1')).toContain('论文写作');

    customCard.click();
    flushSync();
    expect(onFolderChange).toHaveBeenLastCalledWith(customId);
    await wait(() => expect(body()).toContain('待分类的文章'));

    (Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((btn) =>
      btn.textContent?.includes('重命名')
    ))!.click();
    flushSync();
    const renameInput = document.querySelector<HTMLInputElement>('#reading-shelf-rename-folder')!;
    renameInput.value = '期末论文';
    renameInput.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    (document.querySelector('form[aria-label="重命名文件夹"]') as HTMLFormElement).dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true })
    );
    flushSync();
    expect(body()).toContain('期末论文');
    expect(localStorage.getItem('lo.reading.shelf.folders.v1')).toContain('期末论文');

    (Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((btn) =>
      btn.textContent?.includes('删除文件夹')
    ))!.click();
    flushSync();
    (Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
      (btn) => btn.textContent?.trim() === '确认删除'
    ))!.click();
    flushSync();
    expect(onFolderChange).toHaveBeenLastCalledWith(null);
    await wait(() => expect(body()).toContain('待分类的文章'));
    expect(body()).not.toContain('期末论文');
    expect(localStorage.getItem('lo.reading.shelf.folders.v1')).not.toContain('期末论文');
    expect(other.id).toBeTruthy();
  });

  it('opens the English folder directly from the deep link and shows it from reading hash changes', async () => {
    const english = await importText(
      'Deep-linked English reading material that lives in the reading space.',
      'Deep Link English'
    );
    await updateArticleMeta(english.id, { roleOverride: 'english-reading' });
    window.history.replaceState(null, '', '#/reading?tab=shelf&folder=english');
    app = mount(ReadingHomeView, {
      target: document.body,
      props: { onOpenArticle: vi.fn() }
    });
    flushSync();
    await wait(() => expect(body()).toContain('Deep Link English'));
    expect(body()).toContain('英语资料');
  });

  it('wires the injected bookshelf client into the daily panel and opens reader/browser actions', async () => {
    const item = makeItem('a', { title: '早上八点的推送', articleId: 'push-article-a' });
    const client = makeClient(makeDaily([item]), {
      enabled: true,
      sources: ['https://example.com/a'],
      dailyLimit: 3
    });
    const onOpenArticle = vi.fn();
    app = mount(ReadingHomeView, {
      target: document.body,
      props: { initialTab: 'daily', onOpenArticle, bookshelfClient: client }
    });
    flushSync();

    await wait(() => expect(body()).toContain('早上八点的推送'));
    expect(document.querySelector('.push-start')?.textContent).toContain('浏览器打开');
    (document.querySelector('.push-reader') as HTMLButtonElement).click();
    expect(onOpenArticle).toHaveBeenCalledWith('push-article-a');
  });

  it('imports pasted text into the reading namespace and opens the new article', async () => {
    const onOpenArticle = vi.fn();
    app = mount(ReadingHomeView, {
      target: document.body,
      props: { initialTab: 'import', onOpenArticle }
    });
    flushSync();

    const form = document.querySelector('form[aria-label="导入阅读资料"]') as HTMLFormElement;
    expect(form).toBeTruthy();

    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    flushSync();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      '请先粘贴要阅读的正文'
    );
    expect(onOpenArticle).not.toHaveBeenCalled();

    setInput(
      document.querySelector('#reading-quick-import') as HTMLInputElement,
      '这是导入到阅读空间的中文正文。'
    );
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await wait(() => expect(onOpenArticle).toHaveBeenCalled());

    const imported = await listReadingArticles('reading');
    const created = imported.find((article) => article.title.includes('这是导入到阅读空间的中文正文'));
    expect(created).toBeTruthy();
    expect(created?.readingNamespace).toBe('reading');
    expect(onOpenArticle.mock.calls[0][0]).toBe(created?.id);
  });

  it('imports pasted text from the English folder into the English namespace', async () => {
    const onOpenArticle = vi.fn();
    app = mount(ReadingHomeView, {
      target: document.body,
      props: { initialTab: 'import', initialFolder: 'english', onOpenArticle }
    });
    flushSync();

    const form = document.querySelector('form[aria-label="导入阅读资料"]') as HTMLFormElement;
    expect(form).toBeTruthy();
    setInput(
      document.querySelector('#reading-quick-import') as HTMLInputElement,
      'Memory helps learning through retrieval practice.'
    );
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await wait(() => expect(onOpenArticle).toHaveBeenCalled());

    const imported = await listReadingArticles('english');
    const created = imported.find((article) => article.title.includes('Memory helps learning'));
    expect(created).toBeTruthy();
    expect(created?.readingNamespace).toBe('english');
    expect(created?.role).toBe('english-reading');
  });

  it('offers category folders in the import panel and imports into 英语资料 when selected', async () => {
    const onOpenArticle = vi.fn();
    app = mount(ReadingHomeView, {
      target: document.body,
      props: { initialTab: 'import', onOpenArticle }
    });
    flushSync();

    const picker = document.querySelector<HTMLSelectElement>('#reading-import-folder');
    expect(picker).toBeTruthy();
    expect(picker?.closest('[data-import-folder]')).toBeTruthy();
    const labels = Array.from(picker!.options).map((option) => option.textContent?.trim());
    expect(labels).toEqual(expect.arrayContaining(['未分类', '英语资料', '＋新建文件夹…']));
    expect(picker?.value).toBe('');

    setSelect(picker!, 'english');
    setInput(
      document.querySelector('#reading-quick-import') as HTMLInputElement,
      'English reading chosen from the import folder picker.'
    );
    document
      .querySelector('form[aria-label="导入阅读资料"]')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await wait(() => expect(onOpenArticle).toHaveBeenCalled());

    const created = (await listReadingArticles('english')).find((article) =>
      article.title.includes('English reading chosen')
    );
    expect(created).toBeTruthy();
    expect(created?.readingNamespace).toBe('english');
  });

  it('assigns imported text to an existing custom shelf folder', async () => {
    const created = createCustomFolder(readShelfFolderState(), '期末复习');
    expect(created.folder).toBeTruthy();
    writeShelfFolderState(created.state);
    const onOpenArticle = vi.fn();
    app = mount(ReadingHomeView, {
      target: document.body,
      props: { initialTab: 'import', onOpenArticle }
    });
    flushSync();

    const picker = document.querySelector<HTMLSelectElement>('#reading-import-folder')!;
    expect(Array.from(picker.options).some((option) => option.textContent?.trim() === '期末复习')).toBe(true);
    setSelect(picker, created.folder!.id);
    setInput(
      document.querySelector('#reading-quick-import') as HTMLInputElement,
      'Custom folder imported reading text.'
    );
    document
      .querySelector('form[aria-label="导入阅读资料"]')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await wait(() => expect(onOpenArticle).toHaveBeenCalled());

    const article = (await listReadingArticles('reading')).find((item) =>
      item.title.includes('Custom folder imported')
    );
    expect(article).toBeTruthy();
    expect(readShelfFolderState().assignments[article!.id]).toBe(created.folder!.id);
  });

  it('creates a new folder with the import and rejects an empty folder name', async () => {
    const onOpenArticle = vi.fn();
    app = mount(ReadingHomeView, {
      target: document.body,
      props: { initialTab: 'import', onOpenArticle }
    });
    flushSync();

    const picker = document.querySelector<HTMLSelectElement>('#reading-import-folder')!;
    setSelect(picker, '__new');
    const nameInput = document.querySelector<HTMLInputElement>('#reading-import-new-folder');
    expect(nameInput).toBeTruthy();

    setInput(
      document.querySelector('#reading-quick-import') as HTMLInputElement,
      'New folder import should wait for a name.'
    );
    const form = document.querySelector('form[aria-label="导入阅读资料"]') as HTMLFormElement;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await wait(() => expect(document.querySelector('[role="alert"]')?.textContent).toContain('请输入文件夹名称'));
    expect(onOpenArticle).not.toHaveBeenCalled();

    setInput(nameInput!, '期末论文');
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await wait(() => expect(onOpenArticle).toHaveBeenCalled());

    const article = (await listReadingArticles('reading')).find((item) =>
      item.title.includes('New folder import')
    );
    expect(article).toBeTruthy();
    const state = readShelfFolderState();
    const folder = state.folders.find((item) => item.name === '期末论文');
    expect(folder).toBeTruthy();
    expect(state.assignments[article!.id]).toBe(folder!.id);
    expect(picker.value).toBe(folder!.id);
    expect(document.querySelector('#reading-import-new-folder')).toBeNull();
  });

  it('assigns an imported file to the selected custom folder', async () => {
    const created = createCustomFolder(readShelfFolderState(), '文件资料');
    writeShelfFolderState(created.state);
    const onOpenArticle = vi.fn();
    app = mount(ReadingHomeView, {
      target: document.body,
      props: { initialTab: 'import', onOpenArticle }
    });
    flushSync();

    setSelect(document.querySelector<HTMLSelectElement>('#reading-import-folder')!, created.folder!.id);
    const input = document.querySelector<HTMLInputElement>('#reading-import-file')!;
    const file = new File(['Custom folder file import body.'], 'custom-folder-file.txt', {
      type: 'text/plain'
    });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await wait(() => expect(onOpenArticle).toHaveBeenCalled());

    const article = (await listReadingArticles('reading')).find((item) =>
      item.title.includes('custom-folder-file')
    );
    expect(article).toBeTruthy();
    expect(readShelfFolderState().assignments[article!.id]).toBe(created.folder!.id);
  });

  it('offers inline read-only browsing from the same learning browser dialog', async () => {
    app = mount(ReadingHomeView, {
      target: document.body,
      props: { initialTab: 'shelf', onOpenArticle: vi.fn() }
    });
    flushSync();

    (document.querySelector('.rh-browser-btn') as HTMLButtonElement).click();
    flushSync();
    const dialog = document.querySelector('.rh-browser-dialog') as HTMLElement;
    const input = dialog.querySelector<HTMLInputElement>('input')!;
    input.value = 'https://example.org/notes';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    const inlineBtn = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      b.textContent?.includes('页内只读浏览')
    )!;
    inlineBtn.click();
    flushSync();

    expect(document.querySelector('.rh-browser-dialog')).toBeNull();
    const inline = document.querySelector('.rh-browser-inline');
    expect(inline).toBeTruthy();
    expect(inline?.querySelector('.study-browser')).toBeTruthy();
    expect(inline?.textContent).toContain('学习浏览器');
  });

  it('opens the persistent study browser proactively from the reading header dialog', async () => {
    const open = vi.fn();
    vi.stubGlobal('open', open);
    app = mount(ReadingHomeView, {
      target: document.body,
      props: { initialTab: 'shelf', onOpenArticle: vi.fn() }
    });
    flushSync();

    const dialog = () => document.querySelector('.rh-browser-dialog');
    const form = () => document.querySelector<HTMLFormElement>('.rh-browser-form')!;
    (document.querySelector('.rh-browser-btn') as HTMLButtonElement).click();
    flushSync();
    expect(dialog()).toBeTruthy();

    form().dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    flushSync();
    expect(document.querySelector('.rh-browser-error')?.textContent).toContain('请输入要打开的网页或视频链接');

    setInput(
      document.querySelector<HTMLInputElement>('.rh-browser-dialog input')!,
      'www.bilibili.com/video/BV1xx411c7mD'
    );
    form().dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await wait(() => expect(dialog()).toBeNull());
    expect(open).toHaveBeenCalledWith(
      'https://www.bilibili.com/video/BV1xx411c7mD',
      '_blank',
      'noopener,noreferrer'
    );

    (document.querySelector('.rh-browser-btn') as HTMLButtonElement).click();
    flushSync();
    const quick = Array.from(document.querySelectorAll<HTMLButtonElement>('.rh-browser-quick button')).find((b) =>
      b.textContent?.includes('B 站')
    );
    quick!.click();
    await wait(() => expect(dialog()).toBeNull());
    expect(open).toHaveBeenLastCalledWith('https://www.bilibili.com/', '_blank', 'noopener,noreferrer');

    (document.querySelector('.rh-browser-btn') as HTMLButtonElement).click();
    flushSync();
    setInput(document.querySelector<HTMLInputElement>('.rh-browser-dialog input')!, 'http://127.0.0.1:5191/admin');
    form().dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await wait(() =>
      expect(document.querySelector('.rh-browser-error')?.textContent).toContain('仅支持打开公开网页链接')
    );
    expect(dialog()).toBeTruthy();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    flushSync();
    expect(dialog()).toBeNull();
  });
});

it('书架新建课程后直接在空文件夹粘贴资料，课程页可读取', async () => {
  const onOpenArticle = vi.fn();
  app = mount(ReadingHomeView, {target: document.body, props:{initialTab:'shelf', onOpenArticle}});
  flushSync();
  const button = (label:string) => Array.from(document.querySelectorAll('button')).find(b => b.textContent?.includes(label));
  await wait(() => expect(button('新建文件夹')).toBeTruthy());
  button('新建文件夹')!.click();
  flushSync();
  setInput(document.querySelector('#reading-shelf-folder-name')!, '书架同步测试');
  setSelect(document.querySelector('select[aria-label="文件夹用途"]')!, 'course');
  document.querySelector('form[aria-label="新建书架文件夹"]')!.dispatchEvent(new Event('submit',{cancelable:true,bubbles:true}));
  await wait(() => expect(button('添加资料到此文件夹')).toBeTruthy());
  const space = (await db.spaces.toArray()).find(s => s.name === '书架同步测试')!;
  button('添加资料到此文件夹')!.click();
  flushSync();
  await wait(() => expect(document.querySelector<HTMLSelectElement>('#reading-import-folder')?.value).toBe('course-'+space.id));
  setInput(document.querySelector('#reading-quick-import')!, '同步到课内的正文');
  document.querySelector('form[aria-label="导入阅读资料"]')!.dispatchEvent(new Event('submit',{cancelable:true,bubbles:true}));
  await wait(() => expect(onOpenArticle).toHaveBeenCalled());
  expect((await db.articleSummaries.get(onOpenArticle.mock.calls[0][0]))?.spaceId).toBe(space.id);
});
