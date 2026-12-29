import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { ensureSampleArticle, listArticles, createSpace, importFile, importReadableHtml, importText, saveAiProvider } from '../lib';
import { getReadRatioV2 } from '../components/reader/materialText';
import ReaderView from './ReaderView.svelte';

type FakeEntry = { target: Element; isIntersecting: boolean; boundingClientRect: DOMRect };

const observers: FakeIntersectionObserver[] = [];

class FakeIntersectionObserver {
  callback: (entries: FakeEntry[], observer: FakeIntersectionObserver) => void;
  elements: Element[] = [];

  constructor(callback: (entries: FakeEntry[], observer: FakeIntersectionObserver) => void) {
    this.callback = callback;
    observers.push(this);
  }

  observe(element: Element) {
    this.elements.push(element);
  }

  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}

function rect(bottom = 200): DOMRect {
  return {
    left: 0,
    right: 500,
    top: bottom - 100,
    bottom,
    width: 500,
    height: 100,
    x: 0,
    y: bottom - 100,
    toJSON: () => ({})
  } as DOMRect;
}

let app: ReturnType<typeof mount> | null = null;

beforeEach(() => {
  observers.length = 0;
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  localStorage.clear();
  vi.unstubAllGlobals();
});

async function mountSample() {
  await ensureSampleArticle();
  const list = await listArticles();
  const sample = list.find((item) => item.kind === 'sample');
  expect(sample).toBeDefined();
  app = mount(ReaderView, {
    target: document.body,
    props: {
      articleId: sample!.id,
      onBack: vi.fn(),
      onGoSettings: vi.fn()
    }
  });
  flushSync();
  await vi.waitFor(() => expect(document.querySelector('.article-title')).not.toBeNull(), {
    timeout: 8000
  });
  return sample!;
}

describe('ReaderView new-user reading flow', () => {
  it('keeps the chat pane folded without AI and shows the first-screen word hint for the sample', async () => {
    await mountSample();

    expect(document.querySelector('.pane-right')).toBeNull();
    expect(document.querySelector('.block-p.is-dropcap')).not.toBeNull();
    const hint = document.querySelector('.sample-lookup-hint');
    expect(hint?.textContent).toContain('点一个词看释义');

    const dismiss = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((button) =>
      button.textContent?.includes('知道了')
    )!;
    dismiss.click();
    flushSync();
    expect(document.querySelector('.sample-lookup-hint')).toBeNull();
    expect(localStorage.getItem('lo.reader.sampleHintDismissed')).toBe('1');
  });

  it('applies the saved reading preferences for font size and paper tone', async () => {
    localStorage.setItem('lo.readerFontSize', '25');
    localStorage.setItem('lo.readerPaper', 'sepia');
    await mountSample();

    const page = document.querySelector<HTMLElement>('.reader-page')!;
    expect(page.dataset.paperTone).toBe('sepia');
    expect(
      document.querySelector<HTMLElement>('.reader-column')?.style.getPropertyValue('--reader-font-size')
    ).toBe('25px');
  });

  it('shows reader tabs, switches and closes them, and reports loaded article info', async () => {
    await ensureSampleArticle();
    const list = await listArticles();
    const sample = list.find((item) => item.kind === 'sample')!;
    const onSelectReaderTab = vi.fn();
    const onCloseReaderTab = vi.fn();
    const onArticleInfo = vi.fn();
    app = mount(ReaderView, {
      target: document.body,
      props: {
        articleId: sample.id,
        onBack: vi.fn(),
        onGoSettings: vi.fn(),
        readerTabs: [
          { id: sample.id, title: '示例文章', origin: { label: '阅读', hash: '/reading' }, direct: false, updatedAt: 1 },
          { id: 'other-article', title: '另一篇资料', origin: { label: '阅读', hash: '/reading' }, direct: false, updatedAt: 2 }
        ],
        activeReaderTabId: sample.id,
        onSelectReaderTab,
        onCloseReaderTab,
        onArticleInfo
      }
    });
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.reader-tabbar')).not.toBeNull(), { timeout: 8000 });
    await vi.waitFor(() => expect(onArticleInfo).toHaveBeenCalledWith({ id: sample.id, title: sample.title }), { timeout: 8000 });
    expect(document.querySelector('.reader-tab.is-active')?.textContent).toContain('示例文章');
    const other = Array.from(document.querySelectorAll<HTMLButtonElement>('.reader-tab-main'))
      .find((button) => button.textContent?.includes('另一篇资料'))!;
    other.click();
    flushSync();
    expect(onSelectReaderTab).toHaveBeenCalledWith('other-article');
    document.querySelectorAll<HTMLButtonElement>('.reader-tab-close')[1].click();
    flushSync();
    expect(onCloseReaderTab).toHaveBeenCalledWith('other-article');
  });

  it('does not count the first screen as read before scrolling, then records progress after a scroll', async () => {
    Object.defineProperty(document.documentElement, 'scrollHeight', {
      configurable: true,
      value: 3000
    });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 768 });

    const sample = await mountSample();

    const blocks = Array.from(document.querySelectorAll<HTMLElement>('[data-block-index]'));
    expect(blocks.length).toBeGreaterThan(3);
    for (const block of blocks) {
      block.getBoundingClientRect = () => rect(200);
    }
    for (const observer of observers) {
      const entries: FakeEntry[] = observer.elements.map((element) => ({
        target: element,
        isIntersecting: true,
        boundingClientRect:
          typeof (element as HTMLElement).getBoundingClientRect === 'function'
            ? (element as HTMLElement).getBoundingClientRect()
            : rect(200)
      }));
      observer.callback(entries, observer);
    }

    // Dwell time passes without any scroll: the first screen must stay unread.
    await new Promise((resolve) => setTimeout(resolve, 1700));
    expect(getReadRatioV2(sample.id)).toBe(0);
    expect(localStorage.getItem(`lo.readBlocks.v2.${sample.id}`)).toBeNull();

    Object.defineProperty(window, 'scrollY', { configurable: true, value: 300 });
    Object.defineProperty(document.documentElement, 'scrollTop', { configurable: true, value: 300 });
    window.dispatchEvent(new Event('scroll'));

    await vi.waitFor(
      () => {
        expect(getReadRatioV2(sample.id)).toBeGreaterThan(0);
      },
      { timeout: 5000 }
    );
    expect(localStorage.getItem(`lo.readBlocks.v2.${sample.id}`)).not.toBeNull();
  });

  it('typesets LaTeX formulas in 精读文本 and skips the drop cap for Chinese course materials', async () => {
    const space = await createSpace({
      name: `公式课程${Math.random().toString(36).slice(2, 6)}`,
      category: 'math'
    });
    const text = [
      '牛顿-莱布尼茨公式：$\\int_a^b f(x)dx = F(b)-F(a)$。',
      '',
      '$$P(B\\mid A)=\\frac{P(AB)}{P(A)}$$'
    ].join('\n');
    const article = await importText(text, '公式讲义', {
      spaceId: space.id,
      sourceType: 'notes'
    });
    app = mount(ReaderView, {
      target: document.body,
      props: {
        articleId: article.id,
        onBack: vi.fn(),
        onGoSettings: vi.fn()
      }
    });
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.reader-article')).not.toBeNull(), {
      timeout: 8000
    });

    expect(document.querySelectorAll('.reader-block.has-formula').length).toBeGreaterThanOrEqual(2);
    expect(document.querySelectorAll('.reader-block.has-formula math').length).toBeGreaterThanOrEqual(2);
    expect(document.querySelector('.block-p.is-dropcap')).toBeNull();
    expect(document.querySelector('.reader-block.has-formula [data-math-display]')).not.toBeNull();
  });

  it('keeps word lookup and translation controls available for general reading articles and starts translation off', async () => {
    localStorage.setItem('lo.readerPanels.bilingualOn', '1');
    const article = await importText(
      'The theoretical computer scientist emailed four colleagues and asked them to entertain a hypothesis.',
      'Reading space article',
      { readingNamespace: 'reading' }
    );
    app = mount(ReaderView, {
      target: document.body,
      props: {
        articleId: article.id,
        onBack: vi.fn(),
        onGoSettings: vi.fn()
      }
    });
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.reader-article')).not.toBeNull(), {
      timeout: 8000
    });

    expect(document.querySelector('button[aria-label="一键开启译文"]')).not.toBeNull();
    expect(document.querySelector('.pane-bilingual')).toBeNull();
    expect(document.querySelector('.block-p.is-dropcap')).not.toBeNull();
  });

  it('renders HTML articles with block indices matching the stored blocks and keeps them after source toggling', async () => {
    const article = await importReadableHtml(
      '<article><h1>网页标题</h1><p>First <strong>bold</strong> words.</p><ul><li>One</li><li>Two</li></ul></article>',
      '网页文章'
    );
    app = mount(ReaderView, {
      target: document.body,
      props: {
        articleId: article.id,
        onBack: vi.fn(),
        onGoSettings: vi.fn()
      }
    });
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.html-body')).not.toBeNull(), { timeout: 8000 });
    const blockNodes = () => Array.from(document.querySelectorAll<HTMLElement>('.html-body [data-block-index]'));
    expect(blockNodes().map((node) => Number(node.dataset.blockIndex))).toEqual(
      article.blocks.map((_, index) => index)
    );
    expect(blockNodes().map((node) => node.textContent?.replace(/\s+/g, ' ').trim())).toEqual(
      article.blocks.map((block) => block.text.replace(/\s+/g, ' ').trim())
    );
    expect(document.querySelector('.html-body')?.tagName).toBe('ARTICLE');

    const sourceButton = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
      (button) => button.textContent?.includes('查看网页源码')
    )!;
    sourceButton.click();
    flushSync();
    expect(document.querySelector('.doc-source')).not.toBeNull();
    expect(document.querySelector('.html-body')).toBeNull();
    const backButton = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
      (button) => button.textContent?.includes('返回网页阅读')
    )!;
    backButton.click();
    flushSync();
    expect(document.querySelector('.doc-source')).toBeNull();
    expect(blockNodes()).toHaveLength(article.blocks.length);
  });

  it('offers 用这篇练 with four modes and hands the whole article to Coach with the chosen mode', async () => {
    const article = await importText(
      'Learning with retrieval practice helps memory last longer across the term.',
      'Practice ready article',
      { readingNamespace: 'reading' }
    );
    const onOpenEnglishPractice = vi.fn();
    app = mount(ReaderView, {
      target: document.body,
      props: {
        articleId: article.id,
        onBack: vi.fn(),
        onGoSettings: vi.fn(),
        onOpenEnglishPractice
      }
    });
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.reader-article')).not.toBeNull(), {
      timeout: 8000
    });

    const practiceBtn = document.querySelector<HTMLButtonElement>('button[data-tour="reader-practice"]');
    expect(practiceBtn).toBeTruthy();
    practiceBtn!.click();
    flushSync();
    const menu = document.querySelector('[role="menu"][aria-label="用这篇练"]');
    expect(menu).toBeTruthy();
    for (const label of ['翻译', '精听', '跟读', '写作']) {
      expect(menu?.textContent).toContain(label);
    }
    const listening = [...document.querySelectorAll<HTMLButtonElement>('.practice-mode-btn')].find(
      (node) => node.textContent?.includes('精听')
    )!;
    listening.click();
    flushSync();
    expect(onOpenEnglishPractice).toHaveBeenCalledTimes(1);
    expect(onOpenEnglishPractice).toHaveBeenCalledWith(
      expect.objectContaining({
        articleId: article.id,
        articleTitle: 'Practice ready article',
        mode: 'listening',
        text: expect.stringContaining('retrieval practice')
      })
    );
    expect(document.querySelector('.practice-menu')).toBeNull();
  });

  it('lets a text selection choose a practice mode instead of always opening translation', async () => {
    const article = await importText(
      'Retrieval practice makes the memory stronger than rereading the chapter again and again.',
      'Selection practice article',
      { readingNamespace: 'reading' }
    );
    const onOpenEnglishPractice = vi.fn();
    const rangeRect = { ...rect(160), left: 60, right: 260, width: 200, height: 24 };
    const originalRect = Range.prototype.getBoundingClientRect;
    Range.prototype.getBoundingClientRect = () => ({ ...rangeRect, toJSON: () => ({}) }) as DOMRect;
    try {
      app = mount(ReaderView, {
        target: document.body,
        props: {
          articleId: article.id,
          onBack: vi.fn(),
          onGoSettings: vi.fn(),
          onOpenEnglishPractice
        }
      });
      flushSync();
      await vi.waitFor(() => expect(document.querySelector('.reader-article')).not.toBeNull(), {
        timeout: 8000
      });
      const block = document.querySelector<HTMLElement>('[data-block-index="0"]');
      const textNode = block?.firstChild;
      expect(textNode).toBeTruthy();
      const range = document.createRange();
      range.setStart(textNode!, 0);
      range.setEnd(textNode!, 24);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      document.dispatchEvent(new Event('selectionchange'));
      await vi.waitFor(() => expect(document.querySelector('.selection-toolbar')).not.toBeNull(), {
        timeout: 8000
      });
      const practice = Array.from(document.querySelectorAll<HTMLButtonElement>('.selection-toolbar button')).find(
        (node) => node.textContent?.includes('去练')
      )!;
      expect(practice).toBeTruthy();
      practice.click();
      flushSync();
      const menu = document.querySelector('[role="menu"][aria-label="用选段练"]');
      expect(menu).toBeTruthy();
      const writing = Array.from(document.querySelectorAll<HTMLButtonElement>('.practice-mode-btn')).find(
        (node) => node.textContent?.includes('写作')
      )!;
      writing.click();
      flushSync();
      expect(onOpenEnglishPractice).toHaveBeenCalledWith(
        expect.objectContaining({
          articleId: article.id,
          articleTitle: 'Selection practice article',
          mode: 'writing',
          text: expect.stringContaining('Retrieval practice')
        })
      );
    } finally {
      Range.prototype.getBoundingClientRect = originalRect;
    }
  });

  it('attaches a selected passage to 边读边问 when 提问 is clicked and focuses the composer', async () => {
    const highlights = new Map<string, { ranges: Range[] }>();
    vi.stubGlobal('CSS', {
      highlights: {
        set: (name: string, highlight: { ranges: Range[] }) => highlights.set(name, highlight),
        delete: (name: string) => highlights.delete(name)
      }
    });
    vi.stubGlobal(
      'Highlight',
      class {
        ranges: Range[];
        constructor(...ranges: Range[]) {
          this.ranges = ranges;
        }
      }
    );
    saveAiProvider({ label: 'local', baseUrl: 'http://127.0.0.1:9/v1', apiKey: 'test', model: 'fake' });
    const article = await importText(
      'Retrieval practice makes the memory stronger than rereading the chapter again and again.',
      'Selection ask article',
      { readingNamespace: 'reading' }
    );
    const rangeRect = { ...rect(160), left: 60, right: 260, width: 200, height: 24 };
    const originalRect = Range.prototype.getBoundingClientRect;
    Range.prototype.getBoundingClientRect = () => ({ ...rangeRect, toJSON: () => ({}) }) as DOMRect;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1440 });
    try {
      app = mount(ReaderView, {
        target: document.body,
        props: {
          articleId: article.id,
          onBack: vi.fn(),
          onGoSettings: vi.fn()
        }
      });
      flushSync();
      await vi.waitFor(() => expect(document.querySelector('.reader-article')).not.toBeNull(), {
        timeout: 8000
      });
      const block = document.querySelector<HTMLElement>('[data-block-index="0"]');
      const textNode = block?.firstChild;
      expect(textNode).toBeTruthy();
      const range = document.createRange();
      range.setStart(textNode!, 0);
      range.setEnd(textNode!, 24);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      document.dispatchEvent(new Event('selectionchange'));
      await vi.waitFor(() => expect(document.querySelector('.selection-toolbar')).not.toBeNull(), {
        timeout: 8000
      });
      const ask = Array.from(document.querySelectorAll<HTMLButtonElement>('.selection-toolbar button')).find(
        (node) => node.textContent?.trim() === '提问'
      );
      expect(ask).toBeTruthy();
      const cancel = Array.from(document.querySelectorAll<HTMLButtonElement>('.selection-toolbar button')).find(
        (node) => node.textContent?.trim() === '取消'
      );
      expect(cancel).toBeTruthy();
      ask!.click();
      flushSync();
      expect(document.querySelector('.selection-toolbar')).toBeNull();
      expect(window.getSelection()?.isCollapsed).toBe(true);
      expect(highlights.get('lo-quote')?.ranges[0]?.toString()).toContain('Retrieval practice');
      await vi.waitFor(() => expect(document.querySelector('.pane-right')).not.toBeNull());
      await vi.waitFor(
        () => expect(document.querySelector('.material-quote')?.textContent).toContain('Retrieval practice'),
        { timeout: 8000 }
      );
      await vi.waitFor(
        () => expect(document.activeElement?.id).toBe('reader-chat-input'),
        { timeout: 8000 }
      );
      document.querySelector<HTMLButtonElement>('[aria-label="取消引用原文"]')!.click();
      await vi.waitFor(() => expect(highlights.has('lo-quote')).toBe(false));
    } finally {
      Range.prototype.getBoundingClientRect = originalRect;
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 });
    }
  });

  it('cancels a text selection when clicking blank space in the article', async () => {
    const article = await importText(
      'Retrieval practice makes the memory stronger than rereading the chapter again and again.',
      'Selection cancel article',
      { readingNamespace: 'reading' }
    );
    const rangeRect = { ...rect(160), left: 60, right: 260, width: 200, height: 24 };
    const originalRect = Range.prototype.getBoundingClientRect;
    Range.prototype.getBoundingClientRect = () => ({ ...rangeRect, toJSON: () => ({}) }) as DOMRect;
    try {
      app = mount(ReaderView, {
        target: document.body,
        props: {
          articleId: article.id,
          onBack: vi.fn(),
          onGoSettings: vi.fn()
        }
      });
      flushSync();
      await vi.waitFor(() => expect(document.querySelector('.reader-article')).not.toBeNull(), {
        timeout: 8000
      });
      const block = document.querySelector<HTMLElement>('[data-block-index="0"]');
      const textNode = block?.firstChild;
      expect(textNode).toBeTruthy();
      const range = document.createRange();
      range.setStart(textNode!, 0);
      range.setEnd(textNode!, 24);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      document.dispatchEvent(new Event('selectionchange'));
      await vi.waitFor(() => expect(document.querySelector('.selection-toolbar')).not.toBeNull(), {
        timeout: 8000
      });
      const articleEl = document.querySelector<HTMLElement>('.reader-article')!;
      articleEl.dispatchEvent(new Event('pointerdown', { bubbles: true, cancelable: true }));
      flushSync();
      expect(document.querySelector('.selection-toolbar')).toBeNull();
      expect(window.getSelection()?.isCollapsed).toBe(true);
    } finally {
      Range.prototype.getBoundingClientRect = originalRect;
    }
  });

  it('cancels a text selection from the 取消 toolbar button', async () => {
    const article = await importText(
      'Retrieval practice makes the memory stronger than rereading the chapter again and again.',
      'Selection cancel button article',
      { readingNamespace: 'reading' }
    );
    const rangeRect = { ...rect(160), left: 60, right: 260, width: 200, height: 24 };
    const originalRect = Range.prototype.getBoundingClientRect;
    Range.prototype.getBoundingClientRect = () => ({ ...rangeRect, toJSON: () => ({}) }) as DOMRect;
    try {
      app = mount(ReaderView, {
        target: document.body,
        props: {
          articleId: article.id,
          onBack: vi.fn(),
          onGoSettings: vi.fn()
        }
      });
      flushSync();
      await vi.waitFor(() => expect(document.querySelector('.reader-article')).not.toBeNull(), {
        timeout: 8000
      });
      const block = document.querySelector<HTMLElement>('[data-block-index="0"]');
      const textNode = block?.firstChild;
      expect(textNode).toBeTruthy();
      const range = document.createRange();
      range.setStart(textNode!, 0);
      range.setEnd(textNode!, 24);
      const selection = window.getSelection()!;
      selection.removeAllRanges();
      selection.addRange(range);
      document.dispatchEvent(new Event('selectionchange'));
      await vi.waitFor(() => expect(document.querySelector('.selection-toolbar')).not.toBeNull(), {
        timeout: 8000
      });
      const cancel = Array.from(document.querySelectorAll<HTMLButtonElement>('.selection-toolbar button')).find(
        (node) => node.textContent?.trim() === '取消'
      );
      expect(cancel).toBeTruthy();
      cancel!.click();
      flushSync();
      expect(document.querySelector('.selection-toolbar')).toBeNull();
      expect(window.getSelection()?.isCollapsed).toBe(true);
    } finally {
      Range.prototype.getBoundingClientRect = originalRect;
    }
  });

  it('toggles, swaps and closes the learning browser pane and restores it from saved preferences', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1440 });
    await mountSample();
    expect(document.querySelector('.pane-browser')).toBeNull();
    expect(document.querySelector('.pane-center')?.classList.contains('has-side-pane')).toBe(false);

    const toggle = document.querySelector<HTMLButtonElement>('button[aria-label="学习浏览器"]')!;
    toggle.click();
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.pane-browser.is-right')).not.toBeNull());
    expect(localStorage.getItem('lo.readerPanels.browserOpen')).toBe('1');
    expect(document.querySelector('.pane-center')).not.toBeNull();
    expect(document.querySelector('.pane-center')?.classList.contains('has-side-pane')).toBe(true);
    expect(document.querySelector('.reader-page')?.classList.contains('has-left-browser')).toBe(false);
    expect(document.querySelector('.reader-page')?.classList.contains('split-view')).toBe(true);

    await vi.waitFor(() => expect(document.querySelector('.pane-browser .sb-surface')).not.toBeNull(), {
      timeout: 8000
    });
    expect(document.querySelector('.pane-browser')?.textContent).toContain('学习浏览器仅桌面端可用');

    document.querySelector<HTMLButtonElement>('button[aria-label="左右交换学习浏览器位置"]')!.click();
    flushSync();
    expect(document.querySelector('.pane-browser.is-left')).not.toBeNull();
    expect(document.querySelector('.reader-page')?.classList.contains('has-left-browser')).toBe(true);
    expect(localStorage.getItem('lo.readerPanels.browserSideLeft')).toBe('1');

    document.querySelector<HTMLButtonElement>('button[aria-label="关闭学习浏览器"]')!.click();
    flushSync();
    expect(document.querySelector('.pane-browser')).toBeNull();
    expect(document.querySelector('.pane-center')?.classList.contains('has-side-pane')).toBe(false);
    expect(document.querySelector('.reader-page')?.classList.contains('split-view')).toBe(false);
    expect(localStorage.getItem('lo.readerPanels.browserOpen')).toBe('0');

    toggle.click();
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.pane-browser.is-left')).not.toBeNull());
    expect(document.querySelector('.pane-center')?.classList.contains('has-side-pane')).toBe(true);
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 });
  });

  it('switches between single, two-column and three-column layouts and keeps handles resizable', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1440 });
    await mountSample();
    const layoutButton = (label: string) =>
      Array.from(document.querySelectorAll<HTMLButtonElement>('.layout-switch button')).find(
        (button) => button.textContent?.trim() === label
      )!;
    expect(layoutButton('单栏').getAttribute('aria-pressed')).toBe('true');

    layoutButton('双栏').click();
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.pane-browser.is-right')).not.toBeNull());
    expect(document.querySelector('.pane-right')).toBeNull();
    expect(layoutButton('双栏').getAttribute('aria-pressed')).toBe('true');

    const handle = document.querySelector<HTMLElement>('.resize-handle[aria-label^="调整学习浏览器宽度"]')!;
    handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    flushSync();
    expect(localStorage.getItem('lo.readerPanels.browserWidth')).toBe('436');

    layoutButton('三栏').click();
    flushSync();
    expect(document.querySelector('.pane-browser')).not.toBeNull();
    expect(document.querySelector('.pane-right')).not.toBeNull();
    expect(layoutButton('三栏').getAttribute('aria-pressed')).toBe('true');

    layoutButton('双栏').click();
    flushSync();
    expect(document.querySelector('.pane-browser')).not.toBeNull();
    expect(document.querySelector('.pane-right')).toBeNull();

    layoutButton('单栏').click();
    flushSync();
    expect(document.querySelector('.pane-browser')).toBeNull();
    expect(document.querySelector('.pane-right')).toBeNull();
    expect(layoutButton('单栏').getAttribute('aria-pressed')).toBe('true');
    expect(localStorage.getItem('lo.readerPanels.browserOpen')).toBe('0');
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 });
  });

  it('collapses the chat pane into the right-edge ball when dragged right past the threshold', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1440 });
    await mountSample();
    document.querySelector<HTMLButtonElement>('button[data-tour="reader-chat"]')!.click();
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.pane-right')).not.toBeNull());

    const handle = document.querySelector<HTMLElement>('.resize-handle[aria-label^="调整问答栏宽度"]')!;
    const pointer = (type: string, clientX: number) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(event, {
        clientX: { value: clientX },
        button: { value: 0 },
        pointerId: { value: 1 }
      });
      handle.dispatchEvent(event);
    };
    pointer('pointerdown', 1000);
    pointer('pointermove', 1320);
    flushSync();
    expect(document.querySelector<HTMLElement>('.pane-right')?.style.width).toBe('60px');
    expect(document.querySelector('.drag-glass.chat-glass')).not.toBeNull();

    pointer('pointerup', 1320);
    flushSync();
    expect(document.querySelector('.pane-right')).toBeNull();
    expect(document.querySelector('.resize-handle[aria-label^="调整问答栏宽度"]')).toBeNull();
    expect(localStorage.getItem('lo.readerPanels.rightWidth')).toBe('380');
    const ball = document.querySelector<HTMLButtonElement>('.chat-edge');
    expect(ball).not.toBeNull();
    expect(ball!.getAttribute('aria-label')).toBe('展开边读边问');

    ball!.click();
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.pane-right')).not.toBeNull());
    expect(document.querySelector('.chat-edge')).toBeNull();
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 });
  });

  it('opens the learning browser as a drawer on narrow screens without changing the desktop preference', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 800 });
    await mountSample();
    const toggle = document.querySelector<HTMLButtonElement>('button[aria-label="学习浏览器"]')!;
    toggle.click();
    flushSync();
    expect(document.querySelector('.pane-drawer.is-browser')).not.toBeNull();
    expect(document.querySelector('.pane-browser')).toBeNull();
    expect(localStorage.getItem('lo.readerPanels.browserOpen')).toBeNull();
    document.querySelector<HTMLButtonElement>('.pane-drawer button[aria-label="关闭面板"]')!.click();
    flushSync();
    expect(document.querySelector('.pane-drawer')).toBeNull();
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 });
  });
});
