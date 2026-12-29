import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, unmount } from 'svelte';

const api = vi.hoisted(() => ({
  classifyShelfArticle: (article: {
    spaceId?: string;
    sourceType?: string;
    readingNamespace?: string;
    roleOverride?: string;
  }) => {
    if (article.spaceId || ['textbook', 'slides', 'notes', 'exercise'].includes(article.sourceType ?? '')) {
      return 'course';
    }
    if (article.readingNamespace === 'english' || article.roleOverride === 'english-reading') {
      return 'english';
    }
    return 'other';
  },
  listArticles: vi.fn(),
  listLocalArticleIds: vi.fn(),
  listSpaces: vi.fn(),
  getArticle: vi.fn(),
  getArticlePages: vi.fn(),
  getArticleBlob: vi.fn(),
  getArticleSummary: vi.fn(),
  getCompanionConfig: vi.fn(() => null),
  translateText: vi.fn(),
  lookup: vi.fn(),
  getSavedWord: vi.fn(),
  saveWord: vi.fn(),
  unsaveWord: vi.fn(),
  importFile: vi.fn(),
  syncSelectedFromCompanion: vi.fn()
}));
vi.mock('../../lib', async () => {
  const htmlReader = await import('../../lib/html-reader');
  return {
    ...api,
    parseReadableHtml: htmlReader.parseReadableHtml,
    collectHtmlBlocks: htmlReader.collectHtmlBlocks,
    openExternalLink: vi.fn(async () => {})
  };
});

import { clearCompanionCapabilitiesCache } from '../bridge/companionCapabilities';
import MobileReadingView from './MobileReadingView.svelte';

const htmlSummary = {
  id: 'html-1',
  title: 'HTML 讲义',
  kind: 'html',
  wordCount: 120,
  createdAt: 1000,
  updatedAt: 1000,
  progress: 0
};

const plainSummary = {
  id: 'text-1',
  title: '纯文本讲义',
  kind: 'text',
  wordCount: 20,
  createdAt: 900,
  updatedAt: 900,
  progress: 0
};

let app: ReturnType<typeof mount> | null = null;

function render(articleId: string, extra: Record<string, unknown> = {}) {
  document.body.innerHTML = '';
  app = mount(MobileReadingView, {
    target: document.body,
    props: {
      formFactor: 'phone',
      onNavigate: vi.fn(),
      onOpenIce: vi.fn(),
      initialArticleId: articleId,
      ...extra
    }
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  api.getCompanionConfig.mockReturnValue(null);
  clearCompanionCapabilitiesCache();
  api.listArticles.mockResolvedValue([htmlSummary, plainSummary]);
  api.listLocalArticleIds.mockResolvedValue(new Set(['html-1', 'text-1']));
  api.listSpaces.mockResolvedValue([]);
  api.getArticlePages.mockResolvedValue([]);
  api.getArticleBlob.mockResolvedValue(undefined);
  api.getArticle.mockImplementation(async (id: string) => {
    if (id === 'html-1') {
      return {
        ...htmlSummary,
        blocks: [
          { type: 'h1', text: '第一章 绪论' },
          { type: 'p', text: 'HTML 正文段落。' }
        ],
        rawHtml: '<h1>第一章 绪论</h1><p>HTML <strong>正文</strong>段落。</p>'
      };
    }
    return {
      ...plainSummary,
      blocks: [{ type: 'p', text: '普通纯文本正文。' }]
    };
  });
  localStorage.clear();
});

afterEach(async () => {
  if (app) await unmount(app);
  app = null;
  document.body.innerHTML = '';
  api.getCompanionConfig.mockReturnValue(null);
  vi.unstubAllGlobals();
});

describe('MobileReadingView HTML reading', () => {
  it('loads rawHtml from the article detail and renders the rich HTML reader', async () => {
    render('html-1');
    await vi.waitFor(() => {
      expect(document.querySelector('.m-reader-html')).not.toBeNull();
    });
    expect(document.querySelector('.m-reader-html h1')?.textContent).toBe('第一章 绪论');
    expect(document.querySelector('.m-reader-html strong')?.textContent).toBe('正文');
    expect(document.querySelector('.m-reader-title')?.textContent).toBe('HTML 讲义');
    expect(document.querySelectorAll('.m-reader-html p.m-reader-para').length).toBe(1);
  });

  it('keeps plain paragraph rendering when the article has no rawHtml', async () => {
    render('text-1');
    await vi.waitFor(() => {
      expect(document.querySelector('.m-reader-article')?.textContent).toContain(
        '普通纯文本正文。'
      );
    });
    expect(document.querySelector('.m-reader-html')).toBeNull();
    expect(document.querySelector('.m-reader-para p')).toBeNull();
    expect(document.querySelector('.m-reader-article p.m-reader-para')?.textContent).toBe(
      '普通纯文本正文。'
    );
  });

  it('wires translateText into the reader and renders per-paragraph Chinese translation', async () => {
    const englishSummary = {
      id: 'en-1',
      title: 'Clear Thinking',
      kind: 'text',
      wordCount: 30,
      createdAt: 800,
      updatedAt: 800,
      progress: 0
    };
    api.listArticles.mockResolvedValue([englishSummary]);
    api.listLocalArticleIds.mockResolvedValue(new Set(['en-1']));
    api.getArticle.mockResolvedValue({
      ...englishSummary,
      blocks: [{ type: 'p', text: 'Clear thinking matters.' }]
    });
    api.translateText.mockResolvedValue({ text: '清晰的思考很重要。', engine: 'ai' });

    render('en-1');
    await vi.waitFor(() => {
      expect(document.querySelector('.m-reader-para')?.textContent).toBe('Clear thinking matters.');
    });
    const toggle = document.querySelector<HTMLButtonElement>('[data-action="toggle-translation"]')!;
    expect(toggle).not.toBeNull();
    toggle.click();
    await vi.waitFor(() => {
      expect(document.querySelector('.m-reader-translation')?.textContent).toBe(
        '清晰的思考很重要。'
      );
    });
    expect(api.translateText).toHaveBeenCalledWith('Clear thinking matters.', 'Clear Thinking');
  });

  it('prefers paired companion AI over local translateText for paragraph translation', async () => {
    const englishSummary = {
      id: 'en-2',
      title: 'Companion Translation',
      kind: 'text',
      wordCount: 30,
      createdAt: 800,
      updatedAt: 800,
      progress: 0
    };
    api.listArticles.mockResolvedValue([englishSummary]);
    api.listLocalArticleIds.mockResolvedValue(new Set(['en-2']));
    api.getArticle.mockResolvedValue({
      ...englishSummary,
      blocks: [{ type: 'p', text: 'Clear thinking matters.' }]
    });
    api.getCompanionConfig.mockReturnValue({
      deviceToken: 'lo_dev_test',
      deviceId: 'dev-1',
      endpoints: [{ kind: 'lan', url: 'http://192.168.1.20:5202' }],
      activeEndpoint: { kind: 'lan', url: 'http://192.168.1.20:5202' }
    } as never);
    api.translateText.mockResolvedValue({ text: '不应调用本机 API', engine: 'ai' });
    const fetchMock = vi.fn(async (input: unknown) => {
      const url = String(input);
      if (url.endsWith('/api/v1/companion/capabilities')) {
        return new Response(JSON.stringify({ ok: true, aiChat: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      if (url.endsWith('/api/v1/companion/ai/chat')) {
        return new Response(
          'data: {"choices":[{"delta":{"content":"电脑翻译"}}]}\n\ndata: [DONE]\n\n',
          { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
        );
      }
      throw new Error('unexpected request ' + url);
    });
    vi.stubGlobal('fetch', fetchMock);

    render('en-2');
    await vi.waitFor(() => {
      expect(document.querySelector('.m-reader-para')?.textContent).toBe('Clear thinking matters.');
    });
    document.querySelector<HTMLButtonElement>('[data-action="toggle-translation"]')!.click();
    await vi.waitFor(() => {
      expect(document.querySelector('.m-reader-translation')?.textContent).toBe('电脑翻译');
    });

    expect(api.translateText).not.toHaveBeenCalled();
    const urls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(urls).toContain('http://192.168.1.20:5202/api/v1/companion/capabilities');
    expect(urls).toContain('http://192.168.1.20:5202/api/v1/companion/ai/chat');
  });

  it('falls back to local translateText when companion aiChat is unavailable', async () => {
    const englishSummary = {
      id: 'en-3',
      title: 'Fallback Translation',
      kind: 'text',
      wordCount: 30,
      createdAt: 800,
      updatedAt: 800,
      progress: 0
    };
    api.listArticles.mockResolvedValue([englishSummary]);
    api.listLocalArticleIds.mockResolvedValue(new Set(['en-3']));
    api.getArticle.mockResolvedValue({
      ...englishSummary,
      blocks: [{ type: 'p', text: 'Clear thinking matters.' }]
    });
    api.getCompanionConfig.mockReturnValue({
      deviceToken: 'lo_dev_test',
      deviceId: 'dev-1',
      endpoints: [{ kind: 'lan', url: 'http://192.168.1.20:5202' }],
      activeEndpoint: { kind: 'lan', url: 'http://192.168.1.20:5202' }
    } as never);
    api.translateText.mockResolvedValue({ text: 'API 兜底翻译', engine: 'ai' });
    const fetchMock = vi.fn(async (input: unknown) => {
      const url = String(input);
      if (url.endsWith('/api/v1/companion/capabilities')) {
        return new Response(JSON.stringify({ ok: true, aiChat: false }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      throw new Error('unexpected request ' + url);
    });
    vi.stubGlobal('fetch', fetchMock);

    render('en-3');
    await vi.waitFor(() => {
      expect(document.querySelector('.m-reader-para')?.textContent).toBe('Clear thinking matters.');
    });
    document.querySelector<HTMLButtonElement>('[data-action="toggle-translation"]')!.click();
    await vi.waitFor(() => {
      expect(document.querySelector('.m-reader-translation')?.textContent).toBe('API 兜底翻译');
    });

    expect(api.translateText).toHaveBeenCalledWith('Clear thinking matters.', 'Fallback Translation');
    expect(fetchMock.mock.calls.map((call) => String(call[0]))).toEqual([
      'http://192.168.1.20:5202/api/v1/companion/capabilities'
    ]);
  });

  it('打开沉浸阅读时上报当前阅读活动，卸载离开阅读页时清空', async () => {
    const onActivityChange = vi.fn();
    render('text-1', { onActivityChange });
    await vi.waitFor(() => {
      const last = onActivityChange.mock.calls.at(-1)?.[0];
      expect(last).toMatchObject({
        kind: 'reading',
        label: '正在阅读《纯文本讲义》',
        articleId: 'text-1',
        articleTitle: '纯文本讲义'
      });
      expect(last.excerpt).toContain('普通纯文本正文。');
    });
    await unmount(app!);
    app = null;
    expect(onActivityChange).toHaveBeenLastCalledWith(null);
  });

  it('groups synced books by explicit folder namespace instead of the derived english role', async () => {
    const syncedBook = {
      id: 'book-1',
      title: '同步来的书',
      kind: 'pdf',
      wordCount: 1200,
      createdAt: 1000,
      updatedAt: 1000,
      progress: 0,
      role: 'english-reading'
    };
    const englishArticle = {
      id: 'en-shelf',
      title: 'Explicit English Shelf Item',
      kind: 'article',
      wordCount: 300,
      createdAt: 900,
      updatedAt: 900,
      progress: 0,
      role: 'english-reading',
      readingNamespace: 'english'
    };
    api.listArticles.mockResolvedValue([syncedBook, englishArticle]);
    api.listLocalArticleIds.mockResolvedValue(new Set(['book-1', 'en-shelf']));

    render('');
    await vi.waitFor(() => {
      expect(document.querySelector('[data-article-id="book-1"]')).not.toBeNull();
    });
    expect(document.querySelector('[data-shelf-tab="english"]')?.textContent).toContain('1');
    expect(document.querySelector('[data-shelf-tab="personal"]')?.textContent).toContain('1');

    const englishTab = document.querySelector<HTMLButtonElement>('[data-shelf-tab="english"]')!;
    englishTab.click();
    await vi.waitFor(() => {
      expect(document.querySelector('[data-article-id="en-shelf"]')).not.toBeNull();
    });
    expect(document.querySelector('[data-article-id="book-1"]')).toBeNull();

    const personalTab = document.querySelector<HTMLButtonElement>('[data-shelf-tab="personal"]')!;
    personalTab.click();
    await vi.waitFor(() => {
      expect(document.querySelector('[data-article-id="book-1"]')).not.toBeNull();
    });
    expect(document.querySelector('[data-article-id="en-shelf"]')).toBeNull();
  });
});
