import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { ensureSampleArticle, listArticles, createSpace, importFile, importText } from '../lib';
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
    const md = [
      '# 公式讲义',
      '',
      '牛顿-莱布尼茨公式：$\\int_a^b f(x)dx = F(b)-F(a)$。',
      '',
      '$$P(B\\mid A)=\\frac{P(AB)}{P(A)}$$'
    ].join('\n');
    const article = await importFile(new File([md], '公式讲义.md', { type: 'text/markdown' }), {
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
});
