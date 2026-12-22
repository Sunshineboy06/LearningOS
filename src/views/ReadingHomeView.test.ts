import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import {
  createArticle,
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

let app: ReturnType<typeof mount> | null = null;

const body = () => document.body.textContent ?? '';
const wait = (fn: () => void) => vi.waitFor(fn, { timeout: 6000, interval: 20 });

function setInput(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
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
    db.metadata.clear()
  ]);
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('ReadingHomeView', () => {
  it('switches between 今日推送 / 书架 / 发现 / 导入 tabs with roving keyboard focus and navigation callbacks', async () => {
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

    // ArrowRight moves to the next tab and focuses it.
    const tablist = document.querySelector('[role="tablist"]') as HTMLElement;
    tablist.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    flushSync();
    expect(onTabChange).toHaveBeenLastCalledWith('import');
    expect(document.querySelector('[data-panel="import"]')).toBeTruthy();
    expect(document.activeElement).toBe(tabButton('import'));

    const englishLink = document.querySelector<HTMLAnchorElement>('a[href="#/english?tab=read"]');
    expect(englishLink).toBeTruthy();
    englishLink?.click();
    expect(onNavigate).toHaveBeenCalledWith('/english?tab=read');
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
    tabButton('import').click();
    flushSync();
    expect(onTabChange).toHaveBeenCalledTimes(1);
    expect(onTabChange).toHaveBeenLastCalledWith('import');
    expect(document.querySelector('[data-panel="import"]')).toBeTruthy();
  });

  it('follows reading hash changes and history navigation, resetting to daily for #/reading', async () => {
    const onTabChange = vi.fn();
    app = mount(ReadingHomeView, {
      target: document.body,
      props: { initialTab: 'daily', onOpenArticle: vi.fn(), onTabChange }
    });
    flushSync();
    expect(tabButton('daily').getAttribute('aria-selected')).toBe('true');
    expect(document.querySelector('[data-panel="daily"]')).toBeTruthy();

    const go = (hash: string, eventName: 'hashchange' | 'popstate' = 'hashchange') => {
      window.history.replaceState(null, '', hash);
      window.dispatchEvent(new Event(eventName));
      flushSync();
    };

    go('#/reading?tab=shelf');
    expect(tabButton('shelf').getAttribute('aria-selected')).toBe('true');
    expect(tabButton('daily').getAttribute('aria-selected')).toBe('false');
    expect(document.querySelector('[data-panel="shelf"]')).toBeTruthy();
    expect(document.querySelector('[data-panel="daily"]')).toBeNull();
    expect(onTabChange).not.toHaveBeenCalled();

    // Browser back to bare #/reading resets to 今日推送.
    go('#/reading', 'popstate');
    expect(tabButton('daily').getAttribute('aria-selected')).toBe('true');
    expect(document.querySelector('[data-panel="daily"]')).toBeTruthy();
    expect(document.querySelector('[data-panel="shelf"]')).toBeNull();
    expect(onTabChange).not.toHaveBeenCalled();

    // Legacy /library deep links still resolve.
    go('#/library?tab=import');
    expect(tabButton('import').getAttribute('aria-selected')).toBe('true');
    expect(document.querySelector('[data-panel="import"]')).toBeTruthy();

    // Unrelated routes must never hijack the active tab.
    go('#/english?tab=read');
    expect(tabButton('import').getAttribute('aria-selected')).toBe('true');
    expect(document.querySelector('[data-panel="import"]')).toBeTruthy();
    expect(onTabChange).not.toHaveBeenCalled();

    // Unknown tab values fall back to daily only on reading routes.
    go('#/reading?tab=nope');
    expect(tabButton('daily').getAttribute('aria-selected')).toBe('true');
    expect(document.querySelector('[data-panel="daily"]')).toBeTruthy();
    expect(onTabChange).not.toHaveBeenCalled();

    // Clicking a tab afterwards still reports exactly once.
    tabButton('discover').click();
    flushSync();
    expect(onTabChange).toHaveBeenCalledTimes(1);
    expect(onTabChange).toHaveBeenLastCalledWith('discover');
    expect(tabButton('discover').getAttribute('aria-selected')).toBe('true');
    expect(document.querySelector('[data-panel="discover"]')).toBeTruthy();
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

  it('shows only general-reading items on the shelf and calls onOpenArticle when a book is opened', async () => {
    const reading = await createArticle({
      title: '通用阅读书',
      kind: 'text',
      blocks: [{ type: 'p', text: '这是一本放进通用阅读空间的书的正文。' }],
      readingNamespace: 'reading'
    });
    const english = await importText(
      'A short English article that belongs to the English reading shelf.',
      'English Only Shelf Item'
    );
    await updateArticleMeta(english.id, { roleOverride: 'english-reading' });

    const onOpenArticle = vi.fn();
    app = mount(ReadingHomeView, {
      target: document.body,
      props: { initialTab: 'shelf', onOpenArticle }
    });
    flushSync();

    await wait(() => expect(document.querySelectorAll('.book').length).toBe(1));
    expect(body()).toContain('通用阅读书');
    expect(body()).not.toContain('English Only Shelf Item');
    expect(document.querySelector('.book .badge')?.textContent).toContain('文本');

    (document.querySelector('.book .cover') as HTMLButtonElement).click();
    expect(onOpenArticle).toHaveBeenCalled();
    expect(onOpenArticle.mock.calls[0][0]).toBe(reading.id);
  });

  it('wires the injected bookshelf client into the daily panel and starts a pushed article', async () => {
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
    (document.querySelector('.push-start') as HTMLButtonElement).click();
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
});
