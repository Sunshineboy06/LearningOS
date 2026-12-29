import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';

const pdfMocks = vi.hoisted(() => {
  const doc = {
    numPages: 20,
    getPage: vi.fn(async (_page: number) => ({
      getViewport: ({ scale, rotation = 0 }: { scale: number; rotation?: number }) => {
        const base = rotation % 180 === 0 ? { width: 600, height: 800 } : { width: 800, height: 600 };
        return { width: base.width * scale, height: base.height * scale };
      },
      render: vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() })),
      getTextContent: vi.fn(async () => ({ items: [] }))
    })),
    destroy: vi.fn(async () => {})
  };
  return {
    doc,
    getDocument: vi.fn(() => ({ promise: Promise.resolve(doc), destroy: vi.fn(async () => {}) }))
  };
});

vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: { workerSrc: '' },
  getDocument: pdfMocks.getDocument,
  TextLayer: class {
    async render() {}
    cancel() {}
  }
}));
vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: '/mock-pdf.worker.mjs' }));

import { writable } from 'svelte/store';
import { createArticle, updateProgress } from '../../lib';
import { db } from '../../lib/db';
import ReaderView from '../../views/ReaderView.svelte';
import ReaderViewTabsHarness from '../../views/ReaderViewTabsHarness.svelte';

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
let viewportScrollBySpy: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
  viewportScrollBySpy = vi.fn();
  if (typeof HTMLElement !== 'undefined') {
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
      configurable: true,
      value: vi.fn()
    });
    Object.defineProperty(HTMLElement.prototype, 'scrollBy', {
      configurable: true,
      value: viewportScrollBySpy
    });
  }
  if (typeof HTMLCanvasElement !== 'undefined') {
    HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
      clearRect: vi.fn(),
      drawImage: vi.fn(),
      createImageData: vi.fn(() => ({ data: new Uint8ClampedArray(4) })),
      putImageData: vi.fn()
    })) as unknown as typeof HTMLCanvasElement.prototype.getContext;
  }
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function makePdfArticle() {
  return createArticle(
    {
      title: `连续 PDF ${Math.random().toString(36).slice(2, 6)}`,
      kind: 'pdf',
      pageCount: 20,
      blocks: [{ type: 'p', text: 'PDF test material' }]
    },
    {
      blob: {
        data: new Uint8Array([1, 2, 3, 4]).buffer,
        size: 4,
        mimeType: 'application/pdf',
        fileName: 'continuous-test.pdf'
      }
    }
  );
}

function dispatchTouch(target: EventTarget, type: 'touchstart' | 'touchend', x: number, y: number) {
  const event = new Event(type, { bubbles: true, cancelable: true }) as Event & {
    touches: Array<{ clientX: number; clientY: number }>;
    changedTouches: Array<{ clientX: number; clientY: number }>;
  };
  const point = { clientX: x, clientY: y };
  event.touches = type === 'touchend' ? [] : [point];
  event.changedTouches = [point];
  target.dispatchEvent(event);
}

describe('ReaderView PDF integration', () => {
  it('restores PDF progress, syncs page bar, and routes arrows / vertical keys correctly', async () => {
    const article = await makePdfArticle();
    await updateProgress(article.id, 0.5);
    app = mount(ReaderView, {
      target: document.body,
      props: {
        articleId: article.id,
        onBack: vi.fn(),
        onGoSettings: vi.fn()
      }
    });
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.pdf-viewport')).not.toBeNull(), {
      timeout: 8000
    });
    await vi.waitFor(() => expect(document.querySelector('.pdf-page-slot')).not.toBeNull(), {
      timeout: 8000
    });

    const viewport = document.querySelector<HTMLElement>('.pdf-viewport')!;
    // Restoring 0.5 across 20 pages lands around page 10 and reports it to the reader page bar.
    await vi.waitFor(
      () => {
        expect(viewport.scrollTop).toBeGreaterThan(0);
        const input = document.querySelector<HTMLInputElement>('#floating-page-input')?.value;
        const pill = document.querySelector('.floating-page-bar .sleeping-pill')?.textContent ?? '';
        const current = Number(input ?? pill.replace(/[^0-9].*$/, ''));
        expect(current).toBeGreaterThanOrEqual(9);
        expect(current).toBeLessThanOrEqual(11);
      },
      { timeout: 4000 }
    );
    const restoredPage = Number(document.querySelector<HTMLInputElement>('#floating-page-input')?.value);

    // Left/right turn the page via the reader's controlled jump token.
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })
    );
    flushSync();
    await vi.waitFor(() => {
      expect(document.querySelector<HTMLInputElement>('#floating-page-input')?.value).toBe(
        String(restoredPage + 1)
      );
    });

    // Vertical keys scroll the PDF viewport only, never flip the page.
    viewportScrollBySpy.mockClear();
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })
    );
    flushSync();
    expect(viewportScrollBySpy).toHaveBeenCalled();
    const arg = viewportScrollBySpy.mock.calls[0]?.[0] as { top: number };
    expect(arg.top).toBeGreaterThan(0);
    expect(document.querySelector<HTMLInputElement>('#floating-page-input')?.value).toBe(
      String(restoredPage + 1)
    );

    // Vertical wheel is not intercepted as a page turn.
    const wheel = new WheelEvent('wheel', { deltaY: 200, bubbles: true, cancelable: true });
    viewport.dispatchEvent(wheel);
    expect(wheel.defaultPrevented).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(document.querySelector<HTMLInputElement>('#floating-page-input')?.value).toBe(
      String(restoredPage + 1)
    );
  });

  it('does not swallow or re-jump horizontal gestures at the PDF first-page boundary', async () => {
    const article = await makePdfArticle();
    app = mount(ReaderView, {
      target: document.body,
      props: {
        articleId: article.id,
        onBack: vi.fn(),
        onGoSettings: vi.fn()
      }
    });
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.pdf-viewport')).not.toBeNull(), {
      timeout: 8000
    });
    await vi.waitFor(() => expect(document.querySelector('.pdf-page-slot')).not.toBeNull(), {
      timeout: 8000
    });
    const viewport = document.querySelector<HTMLElement>('.pdf-viewport')!;
    const pageInput = () => document.querySelector<HTMLInputElement>('#floating-page-input')?.value;
    await vi.waitFor(() => expect(pageInput()).toBe('1'));

    const prevWheel = new WheelEvent('wheel', { deltaX: -140, deltaY: 2, bubbles: true, cancelable: true });
    viewport.dispatchEvent(prevWheel);
    expect(prevWheel.defaultPrevented).toBe(false);
    dispatchTouch(viewport, 'touchstart', 180, 200);
    dispatchTouch(viewport, 'touchend', 300, 204);
    await new Promise((resolve) => setTimeout(resolve, 40));

    expect(pageInput()).toBe('1');
    expect(viewport.scrollTop).toBe(0);

    // Valid next direction still turns the page and scrolls to page 2.
    viewport.dispatchEvent(new WheelEvent('wheel', { deltaX: 140, deltaY: 2, bubbles: true, cancelable: true }));
    await vi.waitFor(() => expect(pageInput()).toBe('2'));
    await vi.waitFor(() => expect(viewport.scrollTop).toBeGreaterThan(0));
  });

  it('keeps the PDF zoom capsule mounted and focused when scrolling while it holds focus', async () => {
    const article = await makePdfArticle();
    app = mount(ReaderView, {
      target: document.body,
      props: {
        articleId: article.id,
        onBack: vi.fn(),
        onGoSettings: vi.fn()
      }
    });
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.pdf-page-slot')).not.toBeNull(), {
      timeout: 8000
    });
    await vi.waitFor(() => expect(localStorage.getItem('lo.lastLearningLocation')).not.toBeNull(), {
      timeout: 4000
    });
    flushSync();

    const capsule = document.querySelector<HTMLElement>('.pdf-zoom-capsule');
    expect(capsule).not.toBeNull();
    const zoomButton = capsule!.querySelector<HTMLButtonElement>('button');
    expect(zoomButton).not.toBeNull();
    zoomButton!.focus();
    flushSync();
    expect(document.activeElement).toBe(zoomButton);

    const viewport = document.querySelector<HTMLElement>('.pdf-viewport')!;
    viewport.scrollTop = 420;
    viewport.dispatchEvent(new Event('scroll', { bubbles: true }));
    flushSync();

    expect(document.querySelector('.pdf-zoom-capsule')).not.toBeNull();
    expect(document.querySelector('.reader-page.chrome-dormant')).toBeNull();
    expect(document.activeElement).toBe(zoomButton);
  });

  it('reuses the cached PDF document and view state when switching reader tabs back and forth', async () => {
    const articleA = await makePdfArticle();
    const articleB = await makePdfArticle();
    const blobGetSpy = vi.spyOn(db.materialBlobs, 'get');
    const articleId = writable(articleA.id);
    try {
      app = mount(ReaderViewTabsHarness, {
        target: document.body,
        props: { articleId }
      });
      flushSync();
      await vi.waitFor(() => expect(document.querySelector('.pdf-page-slot')).not.toBeNull(), {
        timeout: 8000
      });
      expect(pdfMocks.getDocument).toHaveBeenCalledTimes(1);
      expect(blobGetSpy).toHaveBeenCalledTimes(1);

      document.querySelector<HTMLButtonElement>('button[aria-label="放大 (+)"]')!.click();
      flushSync();
      const zoomText = document.querySelector('.zoom-readout-btn')!.textContent!.trim();
      expect(zoomText).not.toBe('100%');
      const viewportA = document.querySelector<HTMLElement>('.pdf-viewport')!;
      viewportA.scrollTop = 1200;
      viewportA.dispatchEvent(new Event('scroll', { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 40));

      articleId.set(articleB.id);
      flushSync();
      await vi.waitFor(
        () => {
          expect(document.querySelector('.pdf-reader-shell')?.getAttribute('aria-label')).toContain(articleB.title);
          expect(document.querySelector('.pdf-page-slot')).not.toBeNull();
        },
        { timeout: 8000 }
      );
      expect(pdfMocks.getDocument).toHaveBeenCalledTimes(2);
      expect(blobGetSpy).toHaveBeenCalledTimes(2);

      articleId.set(articleA.id);
      flushSync();
      await vi.waitFor(
        () => {
          expect(document.querySelector('.pdf-reader-shell')?.getAttribute('aria-label')).toContain(articleA.title);
          expect(document.querySelector('.pdf-page-slot')).not.toBeNull();
        },
        { timeout: 8000 }
      );
      expect(pdfMocks.getDocument).toHaveBeenCalledTimes(2);
      expect(blobGetSpy).toHaveBeenCalledTimes(2);
      expect(document.querySelector('.zoom-readout-btn')?.textContent?.trim()).toBe(zoomText);
      await vi.waitFor(
        () => expect(Math.abs(document.querySelector<HTMLElement>('.pdf-viewport')!.scrollTop - 1200)).toBeLessThanOrEqual(3),
        { timeout: 4000 }
      );
    } finally {
      blobGetSpy.mockRestore();
    }
  });

  it('exposes the exercise button in PDF view and opens/closes the exercise panel', async () => {
    const article = await makePdfArticle();
    app = mount(ReaderView, {
      target: document.body,
      props: {
        articleId: article.id,
        onBack: vi.fn(),
        onGoSettings: vi.fn()
      }
    });
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.pdf-page-slot')).not.toBeNull(), {
      timeout: 8000
    });

    const dockBtn = document.querySelector<HTMLButtonElement>('button[aria-label="打开或关闭文章练习"]');
    expect(dockBtn).not.toBeNull();
    dockBtn!.click();
    flushSync();

    await vi.waitFor(() => expect(document.querySelector('.pdf-exercises-sheet')).not.toBeNull(), {
      timeout: 4000
    });
    await vi.waitFor(() => expect(document.querySelector('#reader-exercises')).not.toBeNull(), {
      timeout: 4000
    });

    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    flushSync();
    expect(document.querySelector('.pdf-exercises-sheet')).toBeNull();
  });

  it('opens a PDF without scanning other library articles via db.articles.bulkGet', async () => {
    const others = await Promise.all(
      Array.from({ length: 4 }, (_, i) =>
        createArticle({
          title: `其他资料 ${i + 1}`,
          kind: 'text',
          blocks: [{ type: 'p', text: `Unrelated article body ${i + 1}` }]
        })
      )
    );
    const target = await makePdfArticle();
    const bulkGetSpy = vi.spyOn(db.articles, 'bulkGet');
    try {
      app = mount(ReaderView, {
        target: document.body,
        props: {
          articleId: target.id,
          onBack: vi.fn(),
          onGoSettings: vi.fn()
        }
      });
      flushSync();
      await vi.waitFor(() => expect(document.querySelector('.pdf-page-slot')).not.toBeNull(), {
        timeout: 8000
      });

      const fetchedIds = bulkGetSpy.mock.calls.flatMap((call) => (call[0] as string[]) ?? []);
      for (const other of others) {
        expect(fetchedIds).not.toContain(other.id);
      }
    } finally {
      bulkGetSpy.mockRestore();
    }
  });

  it('short-circuits dormant chrome scroll checks on continued downward PDF scrolling and still wakes at top', async () => {
    const article = await makePdfArticle();
    app = mount(ReaderView, {
      target: document.body,
      props: {
        articleId: article.id,
        onBack: vi.fn(),
        onGoSettings: vi.fn()
      }
    });
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.pdf-page-slot')).not.toBeNull(), {
      timeout: 8000
    });
    await vi.waitFor(() => expect(localStorage.getItem('lo.lastLearningLocation')).not.toBeNull(), {
      timeout: 4000
    });
    // Wait for any programmatic scroll guard window (260ms) to expire.
    await new Promise((r) => setTimeout(r, 320));

    const viewport = document.querySelector<HTMLElement>('.pdf-viewport')!;
    viewport.scrollTop = 200;
    viewport.dispatchEvent(new Event('scroll', { bubbles: true }));
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.reader-page.chrome-dormant')).not.toBeNull(), {
      timeout: 2000
    });

    // Put focus on a non-chrome element; continued downward scrolling while already dormant must not
    // re-run the multi-selector focus protection queries.
    const probe = document.createElement('button');
    document.body.appendChild(probe);
    probe.focus();
    const closestSpy = vi.spyOn(probe, 'closest');
    try {
      viewport.scrollTop = 450;
      viewport.dispatchEvent(new Event('scroll', { bubbles: true }));
      viewport.scrollTop = 700;
      viewport.dispatchEvent(new Event('scroll', { bubbles: true }));
      flushSync();
      expect(closestSpy).not.toHaveBeenCalled();

      // Scrolling back to the top still wakes the chrome.
      viewport.scrollTop = 0;
      viewport.dispatchEvent(new Event('scroll', { bubbles: true }));
      flushSync();
      expect(document.querySelector('.reader-page.chrome-dormant')).toBeNull();
    } finally {
      closestSpy.mockRestore();
      probe.remove();
    }
  });
});
