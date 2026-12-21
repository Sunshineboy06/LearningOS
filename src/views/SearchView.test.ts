import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { SearchHit, SearchResult } from '../lib';

const mocks = vi.hoisted(() => ({
  globalSearch: vi.fn(),
  listArticles: vi.fn(),
  listSpaces: vi.fn(),
  onSpacesChanged: vi.fn(() => () => {})
}));

vi.mock('../lib', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib')>();
  return {
    ...actual,
    ...mocks
  };
});

import SearchView from './SearchView.svelte';
import {
  initNavigation,
  parseHash,
  readCurrentScroll,
  resetNavigationForTests,
  saveCurrentScroll
} from '../components/navigation';

function hit(overrides: Partial<SearchHit> = {}): SearchHit {
  return {
    id: 'hit-1',
    type: 'article',
    title: '原理讲义',
    snippet: '这是一段关于原理的讲义内容。',
    score: 3,
    matchMode: 'keyword',
    articleId: 'article-1',
    ...overrides
  };
}

function result(query: string, overrides: Partial<SearchResult> = {}): SearchResult {
  return {
    query,
    mode: 'all',
    hits: [hit()],
    total: 1,
    tookMs: 4,
    usedSemantic: false,
    ...overrides
  };
}

let app: ReturnType<typeof mount> | null = null;

function mountView(props: Record<string, unknown> = {}) {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  app = mount(SearchView, {
    target: document.body,
    props: { onNavigate: vi.fn(), ...props }
  });
  flushSync();
}

function text(): string {
  return document.body.textContent ?? '';
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  resetNavigationForTests();
  history.replaceState(null, '', '#/search');
  mocks.listSpaces.mockResolvedValue([
    { id: 's1', name: '概率论', status: 'active', category: 'math', description: '', isFavorite: false, createdAt: 1, updatedAt: 1 }
  ]);
  mocks.listArticles.mockResolvedValue([]);
  mocks.globalSearch.mockImplementation(async ({ query }: { query: string }) => result(query));
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('SearchView navigation state', () => {
  it('restores q/mode/space/types from the address and keeps the address canonical', async () => {
    mountView({
      initialQuery: '原理',
      initialMode: 'keyword',
      initialSpaceId: 's1',
      initialTypes: ['article', 'flashcard']
    });

    await vi.waitFor(() =>
      expect(mocks.globalSearch).toHaveBeenCalledWith(
        expect.objectContaining({
          query: '原理',
          mode: 'keyword',
          spaceId: 's1',
          types: ['article', 'flashcard'],
          topK: 40
        })
      )
    );
    const input = document.querySelector<HTMLInputElement>('#global-search-input')!;
    expect(input.value).toBe('原理');
    expect(
      [...document.querySelectorAll<HTMLButtonElement>('.mode-btn')].find(
        (node) => node.getAttribute('aria-pressed') === 'true'
      )?.textContent
    ).toContain('精确关键词');
    await vi.waitFor(() =>
      expect(document.querySelector<HTMLSelectElement>('#search-space-select')!.value).toBe('s1')
    );
    expect(
      [...document.querySelectorAll<HTMLButtonElement>('.type-chip')].some(
        (node) => node.textContent?.includes('阅读资料') && node.getAttribute('aria-pressed') === 'true'
      )
    ).toBe(true);
    await vi.waitFor(() => expect(text()).toContain('原理讲义'));

    await vi.waitFor(() =>
      expect(parseHash(window.location.hash)).toEqual({
        name: 'search',
        q: '原理',
        mode: 'keyword',
        spaceId: 's1',
        types: ['article', 'flashcard']
      })
    );
  });

  it('syncs query/filter changes with replaceState without adding history entries', async () => {
    mountView();
    const input = document.querySelector<HTMLInputElement>('#global-search-input')!;
    expect(input.value).toBe('');
    expect(mocks.globalSearch).not.toHaveBeenCalled();
    expect(parseHash(window.location.hash)).toEqual({ name: 'search' });

    const lengthBefore = history.length;
    input.value = '原理';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector<HTMLFormElement>('.search-form')!.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true })
    );
    flushSync();
    await vi.waitFor(() => expect(mocks.globalSearch).toHaveBeenCalled());
    await vi.waitFor(() => {
      const parsed = parseHash(window.location.hash);
      expect(parsed.name === 'search' ? parsed.q : undefined).toBe('原理');
    });

    const semantic = [...document.querySelectorAll<HTMLButtonElement>('.mode-btn')].find((node) =>
      node.textContent?.includes('语义检索')
    )!;
    semantic.click();
    flushSync();
    const flashcardChip = [...document.querySelectorAll<HTMLButtonElement>('.type-chip')].find((node) =>
      node.textContent?.includes('知识闪卡')
    )!;
    flashcardChip.click();
    flushSync();

    await vi.waitFor(() =>
      expect(parseHash(window.location.hash)).toEqual({
        name: 'search',
        q: '原理',
        mode: 'semantic',
        types: ['flashcard']
      })
    );
    expect(history.length).toBe(lengthBefore);
  });

  it('restores the saved scroll position after results come back', async () => {
    history.replaceState(null, '', '#/search?q=x');
    initNavigation('#/search?q=x');
    saveCurrentScroll(420);
    const scrollSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

    mountView({ initialQuery: 'x' });
    await vi.waitFor(() => expect(mocks.globalSearch).toHaveBeenCalled());
    await vi.waitFor(() => expect(text()).toContain('原理讲义'));
    await vi.waitFor(() =>
      expect(scrollSpy).toHaveBeenCalledWith(expect.objectContaining({ top: 420 }))
    );
  });

  it('ignores mount-time scroll resets until restoration completes, then focuses without scrolling', async () => {
    let resolveSearch!: (value: SearchResult) => void;
    mocks.globalSearch.mockImplementation(
      () =>
        new Promise<SearchResult>((resolve) => {
          resolveSearch = resolve;
        })
    );
    history.replaceState(null, '', '#/search?q=x');
    initNavigation('#/search?q=x');
    saveCurrentScroll(900);
    const scrollSpy = vi.spyOn(window, 'scrollTo').mockImplementation((...args: unknown[]) => {
      const first = args[0];
      const top =
        typeof first === 'object' && first !== null
          ? Number((first as ScrollToOptions).top ?? 0)
          : Number(args[1] ?? 0);
      Object.defineProperty(window, 'scrollY', { value: top, configurable: true });
      Object.defineProperty(document.documentElement, 'scrollTop', {
        value: top,
        configurable: true,
        writable: true
      });
    });

    mountView({ initialQuery: 'x' });
    await vi.waitFor(() => expect(mocks.globalSearch).toHaveBeenCalled());
    // A mount-time scroll-to-top (App commits routes at top) must not overwrite the saved 900.
    window.dispatchEvent(new Event('scroll'));
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(readCurrentScroll()).toBe(900);
    const input = document.querySelector<HTMLInputElement>('#global-search-input')!;
    expect(document.activeElement).not.toBe(input);

    resolveSearch(result('x'));
    await vi.waitFor(() => expect(text()).toContain('原理讲义'));
    await vi.waitFor(() =>
      expect(scrollSpy).toHaveBeenCalledWith(expect.objectContaining({ top: 900 }))
    );
    await vi.waitFor(() => expect(document.activeElement).toBe(input));
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(readCurrentScroll()).toBe(900);
  });
});
