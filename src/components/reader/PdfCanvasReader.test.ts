import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';

const pdfMocks = vi.hoisted(() => {
  const state: {
    pageSize: ((page: number) => { width: number; height: number }) | null;
    cleanedUpPages: number[];
    textLayerConnectedDuringRender: boolean[];
  } = {
    pageSize: null,
    cleanedUpPages: [],
    textLayerConnectedDuringRender: []
  };
  const doc = {
    numPages: 30,
    getPage: vi.fn(async (pageNumber: number) => ({
      getViewport: ({ scale, rotation = 0 }: { scale: number; rotation?: number }) => {
        const base0 = state.pageSize ? state.pageSize(pageNumber) : { width: 600, height: 800 };
        const base = rotation % 180 === 0 ? base0 : { width: base0.height, height: base0.width };
        return { width: base.width * scale, height: base.height * scale };
      },
      render: vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() })),
      getTextContent: vi.fn(async () => ({ items: [] })),
      cleanup: vi.fn(() => {
        state.cleanedUpPages.push(pageNumber);
      })
    })),
    destroy: vi.fn(async () => {})
  };
  return {
    state,
    doc,
    getDocument: vi.fn(() => ({ promise: Promise.resolve(doc), destroy: vi.fn(async () => {}) }))
  };
});

vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: { workerSrc: '' },
  getDocument: pdfMocks.getDocument,
  TextLayer: class {
    opts: { container?: HTMLElement };
    constructor(opts: { container?: HTMLElement }) {
      this.opts = opts;
    }
    async render() {
      const container = this.opts?.container;
      if (container) {
        pdfMocks.state.textLayerConnectedDuringRender.push(container.isConnected);
        container.style.setProperty('--min-font-size', '1');
        container.setAttribute('data-main-rotation', '0');
        const span = document.createElement('span');
        span.textContent = 'mock-pdf-text';
        container.append(span);
      }
    }
    cancel() {}
  }
}));

vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: '/mock-pdf.worker.mjs' }));

import PdfCanvasReader from './PdfCanvasReader.svelte';
import { computePdfLayout, pageAtReadingLine, resolvePdfRestoreScroll } from './readerScroll';

let app: ReturnType<typeof mount> | null = null;

beforeEach(() => {
  pdfMocks.state.pageSize = null;
  pdfMocks.state.cleanedUpPages = [];
  pdfMocks.state.textLayerConnectedDuringRender = [];
  pdfMocks.doc.getPage.mockClear();
  pdfMocks.getDocument.mockClear();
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
  vi.clearAllMocks();
});

function mountPdf(overrides: Record<string, unknown> = {}) {
  const callbacks = {
    onNumPages: vi.fn(),
    onPageChange: vi.fn(),
    onProgress: vi.fn(),
    onPrevPage: vi.fn(),
    onNextPage: vi.fn(),
    onWordClick: vi.fn(),
    onTextSelect: vi.fn()
  };
  app = mount(PdfCanvasReader, {
    target: document.body,
    props: {
      data: new Uint8Array([1, 2, 3]).buffer,
      page: 1,
      title: '长 PDF 测试',
      ...callbacks,
      ...overrides
    }
  });
  flushSync();
  return callbacks;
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

describe('PdfCanvasReader continuous lazy reading', () => {
  it('renders pages continuously, virtualizes a large PDF, and restores saved progress', async () => {
    const callbacks = mountPdf({ initialProgress: 0.5 });

    await vi.waitFor(() => expect(document.querySelector('.pdf-page-slot')).not.toBeNull(), {
      timeout: 4000
    });

    expect(callbacks.onNumPages).toHaveBeenCalledWith(30);
    const slots = Array.from(document.querySelectorAll<HTMLElement>('.pdf-page-slot'));
    // 30 pages exist, but only the visible window (+ overscan) is actually mounted.
    expect(slots.length).toBeGreaterThan(0);
    expect(slots.length).toBeLessThanOrEqual(5);
    expect(slots.some((slot) => Number(slot.dataset.pdfPage) > 10)).toBe(true);

    const viewport = document.querySelector<HTMLElement>('.pdf-viewport')!;
    await vi.waitFor(() => expect(viewport.scrollTop).toBeGreaterThan(0));
    await vi.waitFor(() => expect(callbacks.onPageChange).toHaveBeenCalled());
    const restoredPage = callbacks.onPageChange.mock.calls.at(-1)?.[0] as number;
    expect(restoredPage).toBeGreaterThan(10);

    // Pages keep the continuous flow; the canvas matches device pixels without excessive oversampling.
    const canvas = document.querySelector<HTMLCanvasElement>('.pdf-canvas');
    expect(canvas).not.toBeNull();
    const renderedRatio = canvas!.width / parseFloat(canvas!.style.width || '1');
    expect(renderedRatio).toBeGreaterThanOrEqual(1);
    expect(renderedRatio).toBeLessThanOrEqual(2);
  });

  it('caps high-DPI canvas pixels at 2x to keep large PDFs responsive', async () => {
    const original = window.devicePixelRatio;
    Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: 3 });
    try {
      mountPdf({ page: 1, initialProgress: 0 });
      await vi.waitFor(() => expect(document.querySelector('.pdf-page-slot')).not.toBeNull(), {
        timeout: 4000
      });
      const canvas = document.querySelector<HTMLCanvasElement>('.pdf-canvas');
      expect(canvas).not.toBeNull();
      const renderedRatio = canvas!.width / parseFloat(canvas!.style.width || '1');
      expect(renderedRatio).toBeGreaterThan(1);
      expect(renderedRatio).toBeLessThanOrEqual(2);
    } finally {
      Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: original });
    }
  });

  it('syncs page and progress from vertical scrolling and switches pages on horizontal gestures only', async () => {
    const callbacks = mountPdf({ page: 1, initialProgress: 0 });
    await vi.waitFor(() => expect(document.querySelector('.pdf-page-slot')).not.toBeNull(), {
      timeout: 4000
    });
    const viewport = document.querySelector<HTMLElement>('.pdf-viewport')!;
    await vi.waitFor(() => expect(document.querySelector('.pdf-page-slot')).not.toBeNull());

    // Vertical wheel is left to native continuous scrolling: it never turns a page.
    const verticalWheel = new WheelEvent('wheel', { deltaY: 180, deltaX: 0, bubbles: true, cancelable: true });
    viewport.dispatchEvent(verticalWheel);
    expect(verticalWheel.defaultPrevented).toBe(false);
    expect(callbacks.onNextPage).not.toHaveBeenCalled();

    // Simulate scrolling down several pages and dispatching the scroll event.
    viewport.scrollTop = 2800;
    viewport.dispatchEvent(new Event('scroll'));
    await vi.waitFor(() => expect(callbacks.onProgress.mock.calls.at(-1)?.[0]).toBeGreaterThan(0), {
      timeout: 2000
    });
    const pageAfterScroll = callbacks.onPageChange.mock.calls.at(-1)?.[0] as number;
    expect(pageAfterScroll).toBeGreaterThan(1);
    await vi.waitFor(() => {
      const pages = Array.from(document.querySelectorAll<HTMLElement>('.pdf-page-slot')).map((s) =>
        Number(s.dataset.pdfPage)
      );
      expect(pages).toContain(pageAfterScroll);
      expect(pages.length).toBeLessThanOrEqual(5);
    });

    // Horizontal trackpad swipe switches page.
    viewport.dispatchEvent(
      new WheelEvent('wheel', { deltaX: 140, deltaY: 2, bubbles: true, cancelable: true })
    );
    expect(callbacks.onNextPage).toHaveBeenCalledTimes(1);

    // Horizontal touch swipe switches page; vertical touch movement does not.
    const touch = (type: string, x: number, y: number) => {
      const event = new Event(type, { bubbles: true, cancelable: true }) as Event & {
        touches: Array<{ clientX: number; clientY: number }>;
        changedTouches: Array<{ clientX: number; clientY: number }>;
      };
      const point = { clientX: x, clientY: y };
      event.touches = type === 'touchend' ? [] : [point];
      event.changedTouches = [point];
      viewport.dispatchEvent(event);
    };
    touch('touchstart', 300, 200);
    touch('touchend', 180, 206);
    expect(callbacks.onNextPage).toHaveBeenCalledTimes(2);
    touch('touchstart', 300, 200);
    touch('touchend', 300, 80);
    expect(callbacks.onPrevPage).not.toHaveBeenCalled();
    touch('touchstart', 180, 200);
    touch('touchend', 300, 204);
    expect(callbacks.onPrevPage).toHaveBeenCalledTimes(1);
  });

  it('falls back to the saved page when progress is zero', async () => {
    const callbacks = mountPdf({ page: 8, initialProgress: 0 });
    await vi.waitFor(() => expect(document.querySelector('.pdf-page-slot')).not.toBeNull(), {
      timeout: 4000
    });
    const viewport = document.querySelector<HTMLElement>('.pdf-viewport')!;
    await vi.waitFor(() => expect(viewport.scrollTop).toBeGreaterThan(0));
    const pages = Array.from(document.querySelectorAll<HTMLElement>('.pdf-page-slot')).map((s) =>
      Number(s.dataset.pdfPage)
    );
    expect(pages).toContain(8);
    expect(pages.length).toBeLessThanOrEqual(5);
    expect(callbacks.onPageChange.mock.calls.at(-1)?.[0] ?? 8).toBe(8);
  });

  it('ignores horizontal gestures past the first and last page without swallowing them', async () => {
    const first = mountPdf({ page: 1, initialProgress: 0 });
    await vi.waitFor(() => expect(document.querySelector('.pdf-page-slot')).not.toBeNull(), {
      timeout: 4000
    });
    const viewport = document.querySelector<HTMLElement>('.pdf-viewport')!;

    // First page: previous direction (deltaX < 0 / swipe right) is out of bounds.
    const prevWheel = new WheelEvent('wheel', { deltaX: -140, deltaY: 2, bubbles: true, cancelable: true });
    viewport.dispatchEvent(prevWheel);
    expect(prevWheel.defaultPrevented).toBe(false);
    expect(first.onPrevPage).not.toHaveBeenCalled();
    dispatchTouch(viewport, 'touchstart', 180, 200);
    dispatchTouch(viewport, 'touchend', 300, 204);
    expect(first.onPrevPage).not.toHaveBeenCalled();
    expect(first.onNextPage).not.toHaveBeenCalled();

    // Valid next directions still switch pages.
    viewport.dispatchEvent(new WheelEvent('wheel', { deltaX: 140, deltaY: 2, bubbles: true, cancelable: true }));
    expect(first.onNextPage).toHaveBeenCalledTimes(1);
    dispatchTouch(viewport, 'touchstart', 300, 200);
    dispatchTouch(viewport, 'touchend', 180, 204);
    expect(first.onNextPage).toHaveBeenCalledTimes(2);

    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';

    const last = mountPdf({ page: 30, initialProgress: 0 });
    await vi.waitFor(() => expect(document.querySelector('.pdf-page-slot')).not.toBeNull(), {
      timeout: 4000
    });
    const lastViewport = document.querySelector<HTMLElement>('.pdf-viewport')!;

    // Last page: next direction (deltaX > 0 / swipe left) is out of bounds.
    const nextWheel = new WheelEvent('wheel', { deltaX: 140, deltaY: 2, bubbles: true, cancelable: true });
    lastViewport.dispatchEvent(nextWheel);
    expect(nextWheel.defaultPrevented).toBe(false);
    expect(last.onNextPage).not.toHaveBeenCalled();
    dispatchTouch(lastViewport, 'touchstart', 300, 200);
    dispatchTouch(lastViewport, 'touchend', 180, 204);
    expect(last.onNextPage).not.toHaveBeenCalled();

    // Valid previous direction still switches pages.
    lastViewport.dispatchEvent(new WheelEvent('wheel', { deltaX: -140, deltaY: 2, bubbles: true, cancelable: true }));
    expect(last.onPrevPage).toHaveBeenCalledTimes(1);
  });

  it('prefetches target page sizes and re-converges progress when heterogeneous sizes arrive', async () => {
    // Pages 13..19 are landscape; everything else uses the page-1 portrait size.
    const sizeFor = (page: number) =>
      page >= 13 && page <= 19 ? { width: 800, height: 400 } : { width: 600, height: 800 };
    pdfMocks.state.pageSize = sizeFor;
    const callbacks = mountPdf({ page: 1, initialProgress: 0.5 });

    await vi.waitFor(() => expect(document.querySelector('.pdf-page-slot')).not.toBeNull(), {
      timeout: 4000
    });
    const viewport = document.querySelector<HTMLElement>('.pdf-viewport')!;

    const layout = computePdfLayout({
      pageCount: 30,
      sizeFor,
      fitMode: 'fit-width',
      manualScale: 1,
      box: { width: 0, height: 0 },
      rotation: 0,
      gap: 14
    });
    const expectedScroll = resolvePdfRestoreScroll({
      progress: 0.5,
      page: 1,
      entries: layout.entries,
      totalHeight: layout.totalHeight,
      paddingTop: 16,
      paddingBottom: 24,
      viewportHeight: 600,
      align: 'start'
    }).scrollTop;
    const expectedPage = pageAtReadingLine(layout.entries, expectedScroll, 600, 16, 0.35);

    await vi.waitFor(
      () => {
        expect(Math.abs(viewport.scrollTop - expectedScroll)).toBeLessThanOrEqual(2);
        expect(callbacks.onPageChange.mock.calls.at(-1)?.[0]).toBe(expectedPage);
      },
      { timeout: 4000 }
    );
    // Prefetch handled the target neighbourhood; lazy fetching discovered the later pages.
    expect(pdfMocks.doc.getPage.mock.calls.some((call) => call[0] === 18 || call[0] === 19)).toBe(true);
    const settled = viewport.scrollTop;
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(Math.abs(viewport.scrollTop - settled)).toBeLessThanOrEqual(1);
  });

  it('stops re-converging to the saved progress after the user scrolls away', async () => {
    const sizeFor = (page: number) =>
      (page >= 13 && page <= 19) || page === 25
        ? { width: 800, height: 400 }
        : { width: 600, height: 800 };
    const knownAtRestore = (page: number) =>
      page >= 13 && page <= 19 ? { width: 800, height: 400 } : { width: 600, height: 800 };
    pdfMocks.state.pageSize = sizeFor;
    mountPdf({ page: 1, initialProgress: 0.5 });
    await vi.waitFor(() => expect(document.querySelector('.pdf-page-slot')).not.toBeNull(), {
      timeout: 4000
    });
    const viewport = document.querySelector<HTMLElement>('.pdf-viewport')!;
    const layoutKnown = computePdfLayout({
      pageCount: 30,
      sizeFor: knownAtRestore,
      fitMode: 'fit-width',
      manualScale: 1,
      box: { width: 0, height: 0 },
      rotation: 0,
      gap: 14
    });
    const restoreTarget = resolvePdfRestoreScroll({
      progress: 0.5,
      page: 1,
      entries: layoutKnown.entries,
      totalHeight: layoutKnown.totalHeight,
      paddingTop: 16,
      paddingBottom: 24,
      viewportHeight: 600,
      align: 'start'
    }).scrollTop;
    await vi.waitFor(() => expect(Math.abs(viewport.scrollTop - restoreTarget)).toBeLessThanOrEqual(2), {
      timeout: 4000
    });

    // The user scrolls far away; a later size discovery (page 25 is landscape) must anchor on the
    // user's position rather than pulling the viewport back to the saved progress.
    viewport.scrollTop = 19000;
    viewport.dispatchEvent(new Event('scroll'));
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(viewport.scrollTop).toBeGreaterThan(15000);
    expect(Math.abs(viewport.scrollTop - restoreTarget)).toBeGreaterThan(2000);
  });

  it('clears the canvas bitmap and releases the pdf page when it leaves the virtual window', async () => {
    mountPdf({ page: 1 });
    await vi.waitFor(() => expect(document.querySelector('.pdf-page-slot[data-pdf-page="1"]')).not.toBeNull(), {
      timeout: 4000
    });
    const firstSlot = document.querySelector<HTMLElement>('.pdf-page-slot[data-pdf-page="1"]')!;
    const canvas = firstSlot.querySelector<HTMLCanvasElement>('canvas')!;
    await vi.waitFor(() => expect(canvas.width).toBeGreaterThan(0), { timeout: 4000 });

    const viewport = document.querySelector<HTMLElement>('.pdf-viewport')!;
    viewport.scrollTop = 20000;
    viewport.dispatchEvent(new Event('scroll'));
    await vi.waitFor(() => expect(document.querySelector('.pdf-page-slot[data-pdf-page="1"]')).toBeNull(), {
      timeout: 4000
    });
    await vi.waitFor(() => expect(pdfMocks.state.cleanedUpPages).toContain(1));
    expect(canvas.width).toBe(0);
    expect(canvas.height).toBe(0);
  });

  it('still restores from the estimated layout when page-size prefetching fails', async () => {
    const original = pdfMocks.doc.getPage.getMockImplementation();
    pdfMocks.doc.getPage.mockImplementation(async (pageNumber: number) => {
      if (pageNumber !== 1) throw new Error('metadata unavailable');
      return {
        getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }),
        render: vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() })),
        getTextContent: vi.fn(async () => ({ items: [] })),
        cleanup: vi.fn()
      };
    });
    try {
      const callbacks = mountPdf({ page: 1, initialProgress: 0.5 });
      await vi.waitFor(() => expect(document.querySelector('.pdf-viewport')).not.toBeNull(), {
        timeout: 4000
      });
      const viewport = document.querySelector<HTMLElement>('.pdf-viewport')!;
      await vi.waitFor(() => expect(viewport.scrollTop).toBeGreaterThan(0), { timeout: 4000 });
      expect(callbacks.onPageChange).toHaveBeenCalled();
    } finally {
      if (original) pdfMocks.doc.getPage.mockImplementation(original);
      else pdfMocks.doc.getPage.mockReset();
    }
  });
});

describe('PdfCanvasReader recent-document LRU cache (C-02)', () => {
  function makeDoc(numPages = 20) {
    return {
      numPages,
      getPage: vi.fn(async (_pageNumber: number) => ({
        getViewport: ({ scale, rotation = 0 }: { scale: number; rotation?: number }) => {
          const base = rotation % 180 === 0 ? { width: 600, height: 800 } : { width: 800, height: 600 };
          return { width: base.width * scale, height: base.height * scale };
        },
        render: vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() })),
        getTextContent: vi.fn(async () => ({ items: [] })),
        cleanup: vi.fn()
      })),
      destroy: vi.fn(async () => {})
    };
  }

  it('reuses a cached PDF document and restores zoom, rotation and scroll state by cacheKey', async () => {
    const original = pdfMocks.getDocument.getMockImplementation();
    const doc = makeDoc(20);
    pdfMocks.getDocument.mockImplementation(() => ({
      promise: Promise.resolve(doc),
      destroy: vi.fn(async () => {})
    }));
    const data = new Uint8Array([9, 8, 7, 6]).buffer;
    const key = 'lru-state-reuse-v1';
    try {
      mountPdf({ data, cacheKey: key, page: 1 });
      await vi.waitFor(() => expect(document.querySelector('.pdf-page-slot')).not.toBeNull(), { timeout: 4000 });
      const viewport = document.querySelector<HTMLElement>('.pdf-viewport')!;
      const initialSlot = document.querySelector<HTMLElement>('.pdf-page-slot')!;
      expect(parseFloat(initialSlot.style.height)).toBeGreaterThan(parseFloat(initialSlot.style.width));

      document.querySelector<HTMLButtonElement>('button[aria-label="放大 (+)"]')!.click();
      document.querySelector<HTMLButtonElement>('button[aria-label="顺时针旋转 90 度"]')!.click();
      flushSync();
      const zoomText = document.querySelector('.zoom-readout-btn')!.textContent!.trim();
      expect(zoomText).not.toBe('100%');
      viewport.scrollTop = 900;
      viewport.dispatchEvent(new Event('scroll'));
      await new Promise((resolve) => setTimeout(resolve, 40));
      expect(viewport.scrollTop).toBe(900);

      unmount(app!);
      app = null;
      document.body.innerHTML = '';
      expect(pdfMocks.getDocument).toHaveBeenCalledTimes(1);
      expect(doc.destroy).not.toHaveBeenCalled();

      mountPdf({ data, cacheKey: key, page: 1 });
      await vi.waitFor(() => expect(document.querySelector('.pdf-page-slot')).not.toBeNull(), { timeout: 4000 });
      expect(pdfMocks.getDocument).toHaveBeenCalledTimes(1);
      expect(document.querySelector('.zoom-readout-btn')!.textContent!.trim()).toBe(zoomText);
      const restoredSlot = document.querySelector<HTMLElement>('.pdf-page-slot')!;
      expect(parseFloat(restoredSlot.style.width)).toBeGreaterThan(parseFloat(restoredSlot.style.height));
      await vi.waitFor(
        () => expect(Math.abs(document.querySelector<HTMLElement>('.pdf-viewport')!.scrollTop - 900)).toBeLessThanOrEqual(3),
        { timeout: 4000 }
      );
    } finally {
      if (original) pdfMocks.getDocument.mockImplementation(original);
    }
  });

  it('keeps at most three cached PDF documents and destroys the least recently used one', async () => {
    const original = pdfMocks.getDocument.getMockImplementation();
    const docs = [makeDoc(5), makeDoc(5), makeDoc(5), makeDoc(5)];
    const tasks = docs.map((doc) => ({ promise: Promise.resolve(doc), destroy: vi.fn(async () => {}) }));
    const queue = [...tasks];
    pdfMocks.getDocument.mockImplementation(() => queue.shift()!);
    const keys = ['lru-evict-a', 'lru-evict-b', 'lru-evict-c', 'lru-evict-d'];
    const buffers = keys.map((_, index) => new Uint8Array([index + 1, index + 2]).buffer);
    const load = async (index: number) => {
      if (app) {
        unmount(app);
        app = null;
      }
      document.body.innerHTML = '';
      mountPdf({ data: buffers[index], cacheKey: keys[index], page: 1 });
      await vi.waitFor(() => expect(document.querySelector('.pdf-page-slot')).not.toBeNull(), { timeout: 4000 });
      unmount(app!);
      app = null;
      document.body.innerHTML = '';
    };
    try {
      for (let index = 0; index < 4; index += 1) await load(index);
      expect(pdfMocks.getDocument).toHaveBeenCalledTimes(4);
      expect(tasks[0].destroy).toHaveBeenCalledTimes(1);
      expect(tasks[1].destroy).not.toHaveBeenCalled();
      expect(tasks[2].destroy).not.toHaveBeenCalled();
      expect(tasks[3].destroy).not.toHaveBeenCalled();

      mountPdf({ data: buffers[1], cacheKey: keys[1], page: 1 });
      await vi.waitFor(() => expect(document.querySelector('.pdf-page-slot')).not.toBeNull(), { timeout: 4000 });
      expect(pdfMocks.getDocument).toHaveBeenCalledTimes(4);
    } finally {
      if (original) pdfMocks.getDocument.mockImplementation(original);
    }
  });

  it('defers rendering intermediate pages while dragging the scrollbar thumb and renders on release', async () => {
    mountPdf({ page: 1 });
    await vi.waitFor(() => expect(document.querySelector('.pdf-page-slot')).not.toBeNull(), { timeout: 4000 });

    const viewport = document.querySelector<HTMLElement>('.pdf-viewport')!;
    Object.defineProperty(viewport, 'clientHeight', { configurable: true, value: 600 });
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 24000 });
    viewport.dispatchEvent(new Event('scroll'));
    await vi.waitFor(() => expect(document.querySelector('.pdf-scroll-thumb.is-v')).not.toBeNull(), { timeout: 4000 });

    const track = document.querySelector<HTMLElement>('.pdf-scrollbar-v')!;
    Object.defineProperty(track, 'clientHeight', { configurable: true, value: 500 });
    const thumb = document.querySelector<HTMLElement>('.pdf-scroll-thumb.is-v')!;
    const callsBeforeDrag = pdfMocks.doc.getPage.mock.calls.length;

    thumb.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientY: 10, pointerId: 1 }));
    flushSync();
    expect(document.querySelector('.pdf-scrub-badge')).not.toBeNull();

    // Scrub quickly across many pages.
    thumb.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientY: 220, pointerId: 1 }));
    await new Promise((r) => setTimeout(r, 30));
    viewport.dispatchEvent(new Event('scroll'));
    await new Promise((r) => setTimeout(r, 30));
    flushSync();

    // While scrubbing, intermediate pages should not trigger new pdfPage renders or metadata prefetches.
    expect(pdfMocks.doc.getPage.mock.calls.length).toBe(callsBeforeDrag);

    // Releasing the thumb immediately renders the landed page and hides the scrub badge.
    thumb.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientY: 220, pointerId: 1 }));
    flushSync();
    expect(document.querySelector('.pdf-scrub-badge')).toBeNull();
    await vi.waitFor(() => expect(pdfMocks.doc.getPage.mock.calls.length).toBeGreaterThan(callsBeforeDrag), {
      timeout: 4000
    });
  });

  it('builds TextLayer in a detached container before committing spans to the live DOM', async () => {
    mountPdf({ page: 1 });
    await vi.waitFor(
      () => expect(document.querySelector('.pdf-text-layer span')?.textContent).toBe('mock-pdf-text'),
      { timeout: 4000 }
    );

    expect(pdfMocks.state.textLayerConnectedDuringRender.length).toBeGreaterThan(0);
    expect(pdfMocks.state.textLayerConnectedDuringRender.every((connected) => !connected)).toBe(true);
    const liveLayer = document.querySelector<HTMLElement>('.pdf-text-layer')!;
    expect(liveLayer.getAttribute('data-main-rotation')).toBe('0');
  });

  it('skips layout re-anchoring when lazily fetched pages share the default dimensions', async () => {
    const onProgrammaticScroll = vi.fn();
    mountPdf({ page: 1, initialProgress: 0, onProgrammaticScroll });
    await vi.waitFor(() => expect(document.querySelector('.pdf-page-slot[data-pdf-page="1"]')).not.toBeNull(), {
      timeout: 4000
    });
    // Wait for initial restore and first-window dim checks to settle.
    await new Promise((r) => setTimeout(r, 80));
    onProgrammaticScroll.mockClear();

    const viewport = document.querySelector<HTMLElement>('.pdf-viewport')!;
    viewport.scrollTop = 4200;
    viewport.dispatchEvent(new Event('scroll'));
    await new Promise((r) => setTimeout(r, 120));

    // Uniform-size pages match defaultDims so fetchDims must not trigger anchor rewrites.
    expect(onProgrammaticScroll).not.toHaveBeenCalled();
  });

  it('keeps 1 overscan neighbor mounted during normal reading and drops to 0 while scrubbing', async () => {
    mountPdf({ page: 8, initialProgress: 0 });
    await vi.waitFor(() => expect(document.querySelector('.pdf-page-slot[data-pdf-page="8"]')).not.toBeNull(), {
      timeout: 4000
    });
    const viewport = document.querySelector<HTMLElement>('.pdf-viewport')!;
    Object.defineProperty(viewport, 'clientHeight', { configurable: true, value: 600 });
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 24000 });
    viewport.dispatchEvent(new Event('scroll'));

    // Normal reading keeps the preceding and following pages mounted to avoid flicker on small scrolls.
    await vi.waitFor(() => {
      const mounted = Array.from(document.querySelectorAll<HTMLElement>('.pdf-page-slot')).map((el) =>
        Number(el.dataset.pdfPage)
      );
      expect(mounted).toContain(6);
      expect(mounted).toContain(8);
      expect(mounted).toContain(9);
    }, { timeout: 4000 });

    await vi.waitFor(() => expect(document.querySelector('.pdf-scroll-thumb.is-v')).not.toBeNull(), { timeout: 4000 });
    const thumb = document.querySelector<HTMLElement>('.pdf-scroll-thumb.is-v')!;
    thumb.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientY: 100, pointerId: 2 }));
    flushSync();

    // While scrubbing, overscan drops to 0 so intermediate neighbor pages unmount immediately.
    const duringScrub = Array.from(document.querySelectorAll<HTMLElement>('.pdf-page-slot')).map((el) =>
      Number(el.dataset.pdfPage)
    );
    expect(duringScrub).not.toContain(6);
    expect(duringScrub).not.toContain(9);

    thumb.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientY: 100, pointerId: 2 }));
    flushSync();
  });
});
