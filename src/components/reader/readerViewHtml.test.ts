import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { ReadAloudController } from '../../lib';

const highlights = vi.hoisted(() => {
  const map = new Map<string, { ranges: Range[] }>();
  const g = globalThis as unknown as {
    CSS?: Record<string, unknown>;
    Highlight?: unknown;
  };
  class FakeHighlight {
    ranges: Range[];
    constructor(...ranges: Range[]) {
      this.ranges = ranges;
    }
  }
  g.Highlight = FakeHighlight;
  g.CSS = { ...(g.CSS ?? {}), highlights: map };
  return map;
});

const mocks = vi.hoisted(() => ({
  readAloud: vi.fn(),
  ttsSupported: vi.fn(() => true)
}));

vi.mock('../../lib', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib')>();
  return { ...actual, ...mocks };
});

import { importMarkdown, importReadableHtml, updateArticleMeta } from '../../lib';
import ReaderView from '../../views/ReaderView.svelte';
import HtmlReader from './HtmlReader.svelte';

type FakeEntry = { target: Element; isIntersecting: boolean; boundingClientRect: DOMRect };

class FakeIntersectionObserver {
  callback: (entries: FakeEntry[], observer: FakeIntersectionObserver) => void;
  constructor(callback: (entries: FakeEntry[], observer: FakeIntersectionObserver) => void) {
    this.callback = callback;
  }
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}

let app: ReturnType<typeof mount> | null = null;
let scrollIntoViewSpy: ReturnType<typeof vi.fn>;
let originalRangeRect: typeof Range.prototype.getBoundingClientRect;

beforeEach(() => {
  highlights.clear();
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
  scrollIntoViewSpy = vi.fn();
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: scrollIntoViewSpy
  });
  originalRangeRect = Range.prototype.getBoundingClientRect;
  Range.prototype.getBoundingClientRect = () => ({
    left: 20,
    right: 180,
    top: 100,
    bottom: 124,
    width: 160,
    height: 24,
    x: 20,
    y: 100,
    toJSON: () => ({})
  }) as DOMRect;
  mocks.readAloud.mockClear();
  mocks.readAloud.mockImplementation(
    () =>
      ({
        stop: vi.fn(),
        pause: vi.fn(),
        resume: vi.fn(),
        get playing() {
          return true;
        }
      }) as unknown as ReadAloudController
  );
  mocks.ttsSupported.mockReturnValue(true);
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  localStorage.clear();
  Range.prototype.getBoundingClientRect = originalRangeRect;
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const HTML = `<article>
  <h1>网页标题</h1>
  <p>First <strong>bold</strong> words here.</p>
  <p>Second paragraph goes here.</p>
  <p>Third paragraph is last.</p>
</article>`;

async function mountHtml(extraStorage: Record<string, string> = {}) {
  for (const [key, value] of Object.entries(extraStorage)) localStorage.setItem(key, value);
  const article = await importReadableHtml(HTML, '网页测试', {});
  app = mount(ReaderView, {
    target: document.body,
    props: {
      articleId: article.id,
      onBack: vi.fn(),
      onGoSettings: vi.fn()
    }
  });
  flushSync();
  await vi.waitFor(() => expect(document.querySelector('.html-body [data-block-index]')).not.toBeNull(), {
    timeout: 8000
  });
  return article;
}

describe('ReaderView HTML article integration', () => {
  it('highlights and navigates HTML blocks from TTS callbacks', async () => {
    const article = await mountHtml();
    const ttsButton = document.querySelector<HTMLButtonElement>('.dock-tts');
    expect(ttsButton).not.toBeNull();
    ttsButton!.click();
    flushSync();
    expect(mocks.readAloud).toHaveBeenCalledTimes(1);
    expect(mocks.readAloud.mock.calls[0][0]).toEqual(article.blocks);
    const callbacks = mocks.readAloud.mock.calls[0][2] as {
      onBlock: (index: number) => void;
      onWord: (index: number, start: number, end: number) => void;
      onEnd: () => void;
    };
    callbacks.onBlock(1);
    flushSync();
    const first = document.querySelector<HTMLElement>('[data-block-index="1"]')!;
    expect(first.className).toContain('is-reading');
    expect(highlights.get('lo-reading')?.ranges.map((range) => range.toString())).toEqual([
      'First ',
      'bold',
      ' words here.'
    ]);

    callbacks.onWord(1, 6, 10);
    expect(highlights.get('lo-reading-word')?.ranges.map((range) => range.toString())).toEqual(['bold']);

    scrollIntoViewSpy.mockClear();
    first.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    flushSync();
    expect(mocks.readAloud).toHaveBeenCalledTimes(2);
    expect(mocks.readAloud.mock.calls[1][1]).toBe(1);
    callbacks.onEnd();
  });

  it('jumps from the heading navigation to HTML blocks', async () => {
    await mountHtml({ 'lo.readerPanels.leftOpen': '1' });
    const navButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.pane-left .nav-item'));
    expect(navButtons.length).toBeGreaterThan(0);
    scrollIntoViewSpy.mockClear();
    navButtons[0].click();
    flushSync();
    expect(scrollIntoViewSpy).toHaveBeenCalled();
  });

  it('builds the selection toolbar for a selection inside HTML blocks', async () => {
    await mountHtml();
    const paragraph = document.querySelector<HTMLElement>('[data-block-index="2"]')!;
    const textNode = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT).nextNode() as Text;
    expect(textNode.data.length).toBeGreaterThan(16);
    const range = document.createRange();
    range.setStart(textNode, 0);
    range.setEnd(textNode, 16);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
    await vi.waitFor(() => expect(document.querySelector('.selection-toolbar')).not.toBeNull(), {
      timeout: 4000
    });
    expect(document.querySelector('.selection-toolbar')?.textContent).toContain('复制');
  });

  it('pins selected material text into the chat composer without a toolbar AI button', async () => {
    await mountHtml();
    document.querySelector<HTMLButtonElement>('[data-tour="reader-chat"]')!.click();
    await vi.waitFor(() => expect(document.querySelector('#reader-chat-input')).not.toBeNull(), {
      timeout: 8000
    });
    const paragraph = document.querySelector<HTMLElement>('[data-block-index="2"]')!;
    const textNode = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT).nextNode() as Text;
    const range = document.createRange();
    range.setStart(textNode, 0);
    range.setEnd(textNode, 16);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
    await vi.waitFor(() => expect(document.querySelector('.selection-toolbar')).not.toBeNull(), {
      timeout: 4000
    });
    const toolbarButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.selection-toolbar button'));
    expect(toolbarButtons.some((button) => button.textContent?.includes('问 AI'))).toBe(false);
    toolbarButtons.find((button) => button.textContent?.includes('提问'))!.click();
    await vi.waitFor(() => expect(document.querySelector('.material-quote')).not.toBeNull(), {
      timeout: 4000
    });
    expect(document.querySelector('.material-quote')?.textContent).toContain('引用原文');
    expect(document.querySelector('.material-quote')?.textContent).toContain('Second paragraph');
  });

  it('selects a Chinese formula sentence in rendered Markdown and pins a clean quote', async () => {
    const article = await importMarkdown(
      '## 曲线积分\n\n1. 求 $\\int_L (x+y)^2 ds$，其中 $L$ 为圆周 $x^2+y^2=a^2$。',
      '公式选区',
      {}
    );
    app = mount(ReaderView, {
      target: document.body,
      props: { articleId: article.id, onBack: vi.fn(), onGoSettings: vi.fn() }
    });
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.markdown-body .md-li .md-li-body')).not.toBeNull(), {
      timeout: 8000
    });
    document.querySelector<HTMLButtonElement>('[data-tour="reader-chat"]')!.click();
    await vi.waitFor(() => expect(document.querySelector('#reader-chat-input')).not.toBeNull(), {
      timeout: 8000
    });
    const body = document.querySelector<HTMLElement>('.markdown-body .md-li .md-li-body')!;
    const range = document.createRange();
    range.selectNodeContents(body);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
    await vi.waitFor(() => expect(document.querySelector('.selection-toolbar')).not.toBeNull(), {
      timeout: 4000
    });
    Array.from(document.querySelectorAll<HTMLButtonElement>('.selection-toolbar button'))
      .find((button) => button.textContent?.includes('提问'))!
      .click();
    await vi.waitFor(() => expect(document.querySelector('.material-quote')).not.toBeNull(), {
      timeout: 4000
    });
    const quote = document.querySelector('.material-quote')?.textContent?.replace(/\s+/g, ' ') ?? '';
    expect(quote).toContain('引用原文');
    expect(quote).not.toContain('计算');
    expect(quote).toContain('x+y');
  });

  it('infers the slide page for a PPT-style markdown selection', async () => {
    const article = await importMarkdown(
      '## 第一页\n\n第一页内容。\n\n---\n\n## 第二页\n\n求 $\\int_L (x+y)^2 ds$ 的曲线积分。',
      'PPT 选区',
      {}
    );
    await updateArticleMeta(article.id, { pageCount: 2 });
    app = mount(ReaderView, {
      target: document.body,
      props: { articleId: article.id, onBack: vi.fn(), onGoSettings: vi.fn() }
    });
    flushSync();
    await vi.waitFor(() => expect(document.querySelectorAll('.markdown-body .md-hr').length).toBe(1), {
      timeout: 8000
    });
    document.querySelector<HTMLButtonElement>('[data-tour="reader-chat"]')!.click();
    await vi.waitFor(() => expect(document.querySelector('#reader-chat-input')).not.toBeNull(), {
      timeout: 8000
    });
    const slides = Array.from(document.querySelectorAll<HTMLElement>('.markdown-body .md-p'));
    const secondSlide = slides.find((el) => el.textContent?.includes('曲线积分'))!;
    const range = document.createRange();
    range.selectNodeContents(secondSlide);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
    await vi.waitFor(() => expect(document.querySelector('.selection-toolbar')).not.toBeNull(), {
      timeout: 4000
    });
    Array.from(document.querySelectorAll<HTMLButtonElement>('.selection-toolbar button'))
      .find((button) => button.textContent?.includes('提问'))!
      .click();
    await vi.waitFor(() => expect(document.querySelector('.material-quote')).not.toBeNull(), {
      timeout: 4000
    });
    expect(document.querySelector('.material-quote')?.textContent).toContain('引用原文 · 第 2 页');
  });

  it('keeps block indices after toggling the HTML source view', async () => {
    const article = await mountHtml();
    const sourceButton = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
      (button) => button.textContent?.includes('查看网页源码')
    )!;
    expect(sourceButton).toBeTruthy();
    sourceButton.click();
    flushSync();
    expect(document.querySelector('.doc-source')?.textContent).toBe(article.rawHtml);
    expect(document.querySelector('.html-body')).toBeNull();
    const backButton = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
      (button) => button.textContent?.includes('返回网页阅读')
    )!;
    backButton.click();
    flushSync();
    expect(document.querySelector('.doc-source')).toBeNull();
    const blocks = Array.from(document.querySelectorAll('.html-body [data-block-index]'));
    expect(blocks).toHaveLength(article.blocks.length);
    expect(blocks[0].textContent?.trim()).toBe('网页标题');
  });

  it('renders HTML blocks through HtmlReader without leaking untrusted attributes', () => {
    app = mount(HtmlReader, {
      target: document.body,
      props: { source: '<h2 id="x" class="y" onclick="z()">标题</h2><p>正文</p>' }
    });
    flushSync();
    const heading = document.querySelector('[data-block-index="0"]')!;
    expect(heading.tagName).toBe('H2');
    // Safe anchor ids are allowed for document TOC anchors; unknown classes and event handlers are not.
    expect(heading.getAttribute('id')).toBe('x');
    expect(heading.classList.contains('y')).toBe(false);
    expect(heading.hasAttribute('onclick')).toBe(false);
    expect(document.querySelector('[data-block-index="1"]')?.textContent).toBe('正文');
  });
});