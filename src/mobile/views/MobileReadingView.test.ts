import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, unmount } from 'svelte';

const api = vi.hoisted(() => ({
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

function render(articleId: string) {
  document.body.innerHTML = '';
  app = mount(MobileReadingView, {
    target: document.body,
    props: {
      formFactor: 'phone',
      onNavigate: vi.fn(),
      onOpenIce: vi.fn(),
      initialArticleId: articleId
    }
  });
}

beforeEach(() => {
  vi.clearAllMocks();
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
});
