<script module lang="ts">
  type PdfJsModule = typeof import('pdfjs-dist');
  type PdfDocumentProxy = import('pdfjs-dist').PDFDocumentProxy;
  type PdfLoadingTask = import('pdfjs-dist').PDFDocumentLoadingTask;
  type PdfBaseSize = { width: number; height: number };
  type PdfFitMode = 'fit-width' | 'fit-page' | 'manual';

  interface CachedPdfDocument {
    key: string;
    bytesLength: number;
    pdfjsMod: PdfJsModule;
    doc: PdfDocumentProxy;
    loadingTask?: PdfLoadingTask;
    numPages: number;
    baseDims: Record<number, PdfBaseSize>;
    checkedDimPages: Set<number>;
    defaultDims: PdfBaseSize | null;
    fitMode: PdfFitMode;
    manualScale: number;
    rotation: number;
    scrollTop: number;
    visiblePage: number;
  }

  function destroyPdfDocument(
    doc: PdfDocumentProxy | null | undefined,
    loadingTask?: PdfLoadingTask | null
  ): Promise<void> {
    if (loadingTask && typeof loadingTask.destroy === 'function') {
      return loadingTask.destroy().catch(() => {});
    }
    const task = doc?.loadingTask;
    if (task && typeof task.destroy === 'function') {
      return task.destroy().catch(() => {});
    }
    const legacy = (doc as { destroy?: () => Promise<void> } | null | undefined)?.destroy;
    if (typeof legacy === 'function') {
      return legacy.call(doc).catch(() => {});
    }
    return Promise.resolve();
  }

  /** Recently opened PDF documents kept alive across reader tab switches (LRU). */
  const PDF_DOCUMENT_CACHE_LIMIT = 3;
  const pdfDocumentCache = new Map<string, CachedPdfDocument>();

  function cacheGetPdfDocument(key: string | undefined, data: ArrayBuffer): CachedPdfDocument | null {
    if (!key) return null;
    const hit = pdfDocumentCache.get(key);
    if (!hit) return null;
    if (hit.bytesLength !== data.byteLength) {
      pdfDocumentCache.delete(key);
      void destroyPdfDocument(hit.doc, hit.loadingTask);
      return null;
    }
    // Refresh LRU order.
    pdfDocumentCache.delete(key);
    pdfDocumentCache.set(key, hit);
    return hit;
  }

  function cacheTouchPdfDocument(entry: CachedPdfDocument): void {
    if (pdfDocumentCache.get(entry.key) !== entry) return;
    pdfDocumentCache.delete(entry.key);
    pdfDocumentCache.set(entry.key, entry);
  }

  function cachePutPdfDocument(entry: CachedPdfDocument): void {
    const existing = pdfDocumentCache.get(entry.key);
    if (existing) {
      pdfDocumentCache.delete(entry.key);
      if (existing.doc !== entry.doc) void destroyPdfDocument(existing.doc, existing.loadingTask);
    }
    pdfDocumentCache.set(entry.key, entry);
    while (pdfDocumentCache.size > PDF_DOCUMENT_CACHE_LIMIT) {
      const oldestKey = pdfDocumentCache.keys().next().value as string | undefined;
      if (oldestKey === undefined) break;
      const oldest = pdfDocumentCache.get(oldestKey);
      pdfDocumentCache.delete(oldestKey);
      void destroyPdfDocument(oldest?.doc, oldest?.loadingTask);
    }
  }
</script>

<script lang="ts">
  import { onDestroy, tick, untrack } from 'svelte';
  import PdfPageCanvas from './PdfPageCanvas.svelte';
  import Icon from '../Icon.svelte';
  import { liquid } from '../glass/liquid';
  import {
    PDF_PAGE_GAP,
    PDF_ZOOM_MAX,
    PDF_ZOOM_MIN,
    clampPage,
    clampPdfScale,
    computePdfLayout,
    detectHorizontalSwipe,
    horizontalWheelDirection,
    pageAtReadingLine,
    resolvePdfRestoreScroll,
    scrollProgressFromMetrics,
    scrollTopForPage,
    visiblePageRange
  } from './readerScroll';

  const THUMB_GLASS = { radius: 8, bezel: 7, refraction: 16, dispersion: 0.14, blur: 1.4, saturate: 1.5 };
  const ZOOM_STEP = 0.15;
  const DEFAULT_PAGE_SIZE = { width: 612, height: 792 };

  export interface PdfRectBox {
    left: number;
    top: number;
    right: number;
    bottom: number;
    width: number;
    height: number;
  }

  interface Props {
    data: ArrayBuffer;
    /** Current page (controlled by the reader; synced back from continuous scrolling). */
    page: number;
    title: string;
    onNumPages?: (n: number) => void;
    onTextSelect?: (text: string, rect: PdfRectBox) => void;
    onWordClick?: (word: string, sentence: string, rect: PdfRectBox) => void;
    onPrevPage?: () => void;
    onNextPage?: () => void;
    /** Fires when continuous scroll moves to another page (1-based). */
    onPageChange?: (page: number) => void;
    /** Fires with overall 0..1 scroll progress while scrolling. */
    onProgress?: (progress: number) => void;
    /** Announces a programmatic scroll (restore / jump / zoom anchor) so chrome stays visible. */
    onProgrammaticScroll?: () => void;
    /** Overall scroll progress to restore on open (0..1). Falls back to `page` when 0. */
    initialProgress?: number;
    /** Increment to request an explicit page jump to `page` (buttons, nav, arrow keys). */
    jumpToken?: number;
    /** Controlled by the reader so the zoom capsule folds together with the other floating bars. */
    collapsed?: boolean;
    onToggleCollapsed?: () => void;
    /** In the reader, a collapsed zoom capsule is tucked away completely, not shown as a chip. */
    hideWhenCollapsed?: boolean;
    /** Optional stable key (e.g. article id + blob version) enabling the recent-document LRU cache. */
    cacheKey?: string;
  }

  let {
    data,
    page,
    title,
    onNumPages,
    onTextSelect,
    onWordClick,
    onPrevPage,
    onNextPage,
    onPageChange,
    onProgress,
    onProgrammaticScroll,
    initialProgress = 0,
    jumpToken = 0,
    collapsed = $bindable(false),
    onToggleCollapsed,
    hideWhenCollapsed = false,
    cacheKey
  }: Props = $props();

  let viewportEl = $state<HTMLElement | null>(null);
  let vTrackEl = $state<HTMLElement | null>(null);
  let hTrackEl = $state<HTMLElement | null>(null);

  // Custom glass scroll slider (replaces the native scrollbar inside the PDF viewport).
  let thumbTop = $state(0);
  let thumbHeight = $state(64);
  let vScrollable = $state(false);
  let vDragging = $state(false);
  let vVisible = $state(false);
  let hThumbLeft = $state(0);
  let hThumbWidth = $state(56);
  let hScrollable = $state(false);
  let hDragging = $state(false);
  let hVisible = $state(false);
  let scrubbing = $state(false);
  let scrubSettleTimer: ReturnType<typeof setTimeout> | undefined;
  let scrollHideTimer: ReturnType<typeof setTimeout> | undefined;
  let scrollRaf = 0;
  let pointerRaf = 0;
  let metricsRaf = 0;
  let dragScrollRaf = 0;
  let pendingDragScroll: { axis: 'v' | 'h'; value: number } | null = null;
  let scrollMetrics = { scrollHeight: 0, clientHeight: 0, scrollWidth: 0, clientWidth: 0, maxY: 0, maxX: 0 };
  let dragState = { axis: 'v' as 'v' | 'h', startPos: 0, startScroll: 0, range: 1, max: 0 };

  // A transient message-style reminder shown when the reader opens, never pinned at the bottom.
  let hintVisible = $state(false);
  let hintTimer: ReturnType<typeof setTimeout> | undefined;

  let loadingDoc = $state(true);
  let errorMsg = $state('');
  let numPages = $state(0);

  let fitMode = $state<PdfFitMode>('fit-width');
  let manualScale = $state(1.0);
  let rotation = $state(0);
  let containerWidth = $state(0);
  let containerHeight = $state(0);
  let layoutPadding = $state({ top: 16, bottom: 24 });

  let pdfjsMod = $state.raw<PdfJsModule | null>(null);
  let pdfDoc = $state.raw<PdfDocumentProxy | null>(null);
  let baseDims = $state.raw<Record<number, PdfBaseSize>>({});
  let defaultDims = $state<PdfBaseSize | null>(null);
  let dimToken = 0;
  const dimInFlight = new Set<number>();
  let checkedDimPages = new Set<number>();

  let viewportScrollTop = $state(0);
  let visiblePage = $state(1);
  let lastReportedPage = 1;
  let lastReportedProgress = -1;
  let restored = false;
  let pendingJump: number | null = null;
  let lastJumpToken = 0;
  let pendingAnchor: { page: number; fraction: number; viewportRatio: number } | null = null;
  let boundEntry: CachedPdfDocument | null = null;
  let pendingCachedRestore: { scrollTop: number; visiblePage: number } | null = null;

  function snapshotIntoEntry(entry: CachedPdfDocument): void {
    entry.baseDims = baseDims;
    entry.checkedDimPages = new Set(checkedDimPages);
    entry.defaultDims = defaultDims;
    entry.fitMode = fitMode;
    entry.manualScale = manualScale;
    entry.rotation = rotation;
    entry.visiblePage = visiblePage;
    entry.scrollTop = viewportEl ? viewportEl.scrollTop : viewportScrollTop;
  }

  function syncBoundEntryStyle(): void {
    const entry = boundEntry;
    if (!entry) return;
    entry.fitMode = fitMode;
    entry.manualScale = manualScale;
    entry.rotation = rotation;
  }

  // Progress restore: page sizes are fetched around the progress target before the first scroll
  // so heterogeneous PDFs (covers, scans, landscape pages) do not restore to the wrong page.
  // Until the user scrolls or turns a page, later size discoveries re-converge from the original
  // progress instead of anchoring the intermediate estimate.
  const RESTORE_PREFETCH_TIMEOUT_MS = 500;
  const RESTORE_SETTLE_MS = 1600;
  const MAX_RESTORE_CONVERGENCE = 3;
  let restoreTargetProgress = 0;
  let restoringByProgress = false;
  let restoreApplied = $state(false);
  let restoreConvergenceCount = 0;
  let lastRestoreLayoutKey = '';
  let expectedRestoreScrollTop = -1;
  let restoreSettleTimer: ReturnType<typeof setTimeout> | undefined;

  // Wheel-to-turn state for horizontal trackpad swipes only.
  let wheelAccumX = 0;
  let wheelCooldownUntil = 0;
  let wheelResetTimer: ReturnType<typeof setTimeout> | null = null;
  let touchStart: { x: number; y: number } | null = null;

  function prefersReducedMotion(): boolean {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function sizeFor(pageNumber: number): PdfBaseSize {
    return baseDims[pageNumber] ?? defaultDims ?? DEFAULT_PAGE_SIZE;
  }

  // Continuous vertical layout: every page has a deterministic box height, so off-screen pages
  // can be virtualized without guessing scroll offsets.
  let layout = $derived.by(() =>
    computePdfLayout({
      pageCount: numPages,
      sizeFor,
      fitMode,
      manualScale,
      box: { width: containerWidth, height: containerHeight },
      rotation,
      gap: PDF_PAGE_GAP
    })
  );

  let visibleRange = $derived.by(() =>
    visiblePageRange(
      layout.entries,
      viewportScrollTop,
      containerHeight || 600,
      layoutPadding.top,
      scrubbing || !restoreApplied ? 0 : 1
    )
  );

  let renderedPages = $derived.by(() => {
    const range = visibleRange;
    if (!range) return [];
    return layout.entries.slice(range.start, range.end + 1);
  });

  let topSpacer = $derived.by(() => {
    const range = visibleRange;
    if (!range) return 0;
    return layout.entries[range.start]?.top ?? 0;
  });

  let bottomSpacer = $derived.by(() => {
    const range = visibleRange;
    if (!range) return 0;
    const end = range.end;
    if (end >= layout.entries.length - 1) return 0;
    const entry = layout.entries[end];
    const after = entry.top + entry.height + layout.gap;
    return Math.max(0, layout.totalHeight - after);
  });

  let flowWidth = $derived.by(() => {
    let max = 0;
    for (const entry of layout.entries) max = Math.max(max, entry.width);
    return Math.max(1, max);
  });

  let effectiveScale = $derived.by(() => {
    const entries = layout.entries;
    if (entries.length === 0) return clampPdfScale(manualScale);
    const idx = Math.max(0, Math.min(entries.length - 1, visiblePage - 1));
    return entries[idx].scale;
  });

  let zoomPercent = $derived(Math.round(effectiveScale * 100));

  function measurePadding(el: HTMLElement): { top: number; bottom: number } {
    try {
      const cs = getComputedStyle(el);
      const top = Number.parseFloat(cs.paddingTop);
      const bottom = Number.parseFloat(cs.paddingBottom);
      return {
        top: Number.isFinite(top) && top > 0 ? top : 16,
        bottom: Number.isFinite(bottom) && bottom > 0 ? bottom : 24
      };
    } catch {
      return { top: 16, bottom: 24 };
    }
  }

  function layoutSignature(entries: Array<{ height: number }>, totalHeight: number): string {
    let hash = 0;
    for (const entry of entries) {
      hash = (Math.imul(hash, 31) + Math.round(entry.height)) | 0;
    }
    return `${entries.length}:${Math.round(totalHeight)}:${hash}`;
  }

  function stopRestoringByProgress() {
    if (!restoringByProgress) return;
    restoringByProgress = false;
    expectedRestoreScrollTop = -1;
    if (restoreSettleTimer) {
      clearTimeout(restoreSettleTimer);
      restoreSettleTimer = undefined;
    }
  }

  function scheduleRestoreSettle() {
    if (restoreSettleTimer) clearTimeout(restoreSettleTimer);
    restoreSettleTimer = setTimeout(() => {
      restoreSettleTimer = undefined;
      stopRestoringByProgress();
    }, RESTORE_SETTLE_MS);
  }

  function waitWithTimeout(promise: Promise<void>, ms: number): Promise<void> {
    return new Promise((resolve) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        resolve();
      };
      timer = setTimeout(finish, ms);
      void promise.then(finish, finish);
    });
  }

  function captureAnchor() {
    const el = viewportEl;
    const entries = layout.entries;
    if (!el || entries.length === 0) return;
    const vh = el.clientHeight || containerHeight || 600;
    const viewportRatio = 0.35;
    const flowLine = el.scrollTop + vh * viewportRatio - layoutPadding.top;
    const atPage = pageAtReadingLine(entries, el.scrollTop, vh, layoutPadding.top, viewportRatio);
    const entry = entries[Math.max(0, Math.min(entries.length - 1, atPage - 1))];
    const fraction = Math.min(1, Math.max(0, (flowLine - entry.top) / Math.max(1, entry.height)));
    pendingAnchor = { page: entry.page, fraction, viewportRatio };
  }

  function updateScrollMetrics() {
    const el = viewportEl;
    if (!el) return;
    const sh = el.scrollHeight;
    const ch = el.clientHeight;
    const sw = el.scrollWidth;
    const cw = el.clientWidth;
    const maxY = Math.max(0, sh - ch);
    const maxX = Math.max(0, sw - cw);
    scrollMetrics = { scrollHeight: sh, clientHeight: ch, scrollWidth: sw, clientWidth: cw, maxY, maxX };
    vScrollable = maxY > 2;
    if (vScrollable && vTrackEl) {
      const trackH = vTrackEl.clientHeight || 500;
      thumbHeight = Math.max(44, Math.min(132, Math.round(trackH * (ch / Math.max(1, sh)))));
      const range = Math.max(1, trackH - thumbHeight);
      thumbTop = Math.round((el.scrollTop / maxY) * range);
    } else {
      thumbTop = 0;
    }

    hScrollable = maxX > 2;
    if (hScrollable && hTrackEl) {
      const trackW = hTrackEl.clientWidth || 500;
      hThumbWidth = Math.max(44, Math.min(140, Math.round(trackW * (cw / Math.max(1, sw)))));
      const range = Math.max(1, trackW - hThumbWidth);
      hThumbLeft = Math.round((el.scrollLeft / maxX) * range);
    } else {
      hThumbLeft = 0;
    }
  }

  function scheduleScrollHide() {
    if (scrollHideTimer) clearTimeout(scrollHideTimer);
    scrollHideTimer = setTimeout(() => {
      scrollHideTimer = undefined;
      if (!vDragging) vVisible = false;
      if (!hDragging) hVisible = false;
    }, 1300);
  }

  function revealScrollbar() {
    updateScrollMetrics();
    if (vScrollable) vVisible = true;
    if (hScrollable) hVisible = true;
    scheduleScrollHide();
  }

  function handleViewportScroll() {
    const current = viewportEl;
    if (current && boundEntry) boundEntry.scrollTop = current.scrollTop;
    if (restoringByProgress) {
      const el = viewportEl;
      if (el && expectedRestoreScrollTop >= 0 && Math.abs(el.scrollTop - expectedRestoreScrollTop) > 2) {
        stopRestoringByProgress();
      }
    }
    // Coalesce scroll metrics, page sync and progress into one animation frame.
    if (scrollRaf) return;
    scrollRaf = requestAnimationFrame(() => {
      scrollRaf = 0;
      syncFromScroll();
    });
  }

  function syncFromScroll() {
    const el = viewportEl;
    if (!el) return;
    viewportScrollTop = el.scrollTop;
    if (!vDragging && !hDragging) {
      updateScrollMetrics();
      if (vScrollable || hScrollable) {
        if (vScrollable) vVisible = true;
        if (hScrollable) hVisible = true;
        scheduleScrollHide();
      }
    }

    const entries = layout.entries;
    const vh = el.clientHeight || containerHeight || 600;
    const totalHeight = layout.totalHeight + layoutPadding.top + layoutPadding.bottom;
    const scrollHeight = el.scrollHeight > 0 ? Math.max(el.scrollHeight, totalHeight) : totalHeight;
    const maxY = Math.max(0, scrollHeight - vh);
    let nextPage = entries.length > 0
      ? pageAtReadingLine(entries, el.scrollTop, vh, layoutPadding.top, 0.35)
      : 1;
    if (entries.length > 0 && el.scrollTop >= maxY - 2) {
      // At the very end a short last page may sit below the 35% reading line: keep it current.
      const lastVisible = visiblePageRange(entries, el.scrollTop, vh, layoutPadding.top, 0)?.end ?? entries.length - 1;
      nextPage = entries[Math.max(0, Math.min(entries.length - 1, lastVisible))].page;
    }
    nextPage = clampPage(nextPage, Math.max(1, entries.length));
    if (nextPage !== visiblePage) visiblePage = nextPage;
    if (boundEntry) {
      boundEntry.scrollTop = el.scrollTop;
      boundEntry.visiblePage = nextPage;
    }
    if (nextPage !== lastReportedPage) {
      lastReportedPage = nextPage;
      onPageChange?.(nextPage);
    }

    const progress = scrollProgressFromMetrics(el.scrollTop, scrollHeight, vh);
    if (Math.abs(progress - lastReportedProgress) >= 0.001) {
      lastReportedProgress = progress;
      onProgress?.(progress);
    }
  }

  function handleViewportPointer(e: PointerEvent) {
    if (pointerRaf) return;
    const clientX = e.clientX;
    const clientY = e.clientY;
    pointerRaf = requestAnimationFrame(() => {
      pointerRaf = 0;
      const el = viewportEl;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (clientX > rect.right - 32 || clientY > rect.bottom - 26) revealScrollbar();
    });
  }

  function startThumbDrag(axis: 'v' | 'h', e: PointerEvent) {
    if (!viewportEl) return;
    e.preventDefault();
    e.stopPropagation();
    stopRestoringByProgress();
    const target = e.currentTarget as HTMLElement;
    try {
      target.setPointerCapture(e.pointerId);
    } catch {
      // Pointer capture is best-effort.
    }
    if (axis === 'v') {
      vDragging = true;
      scrubbing = true;
      if (scrubSettleTimer) {
        clearTimeout(scrubSettleTimer);
        scrubSettleTimer = undefined;
      }
      const trackH = vTrackEl?.clientHeight || 500;
      dragState = {
        axis,
        startPos: e.clientY,
        startScroll: viewportEl.scrollTop,
        range: Math.max(1, trackH - thumbHeight),
        max: Math.max(0, viewportEl.scrollHeight - viewportEl.clientHeight)
      };
    } else {
      hDragging = true;
      const trackW = hTrackEl?.clientWidth || 500;
      dragState = {
        axis,
        startPos: e.clientX,
        startScroll: viewportEl.scrollLeft,
        range: Math.max(1, trackW - hThumbWidth),
        max: Math.max(0, viewportEl.scrollWidth - viewportEl.clientWidth)
      };
    }
    if (scrollHideTimer) {
      clearTimeout(scrollHideTimer);
      scrollHideTimer = undefined;
    }
    if (axis === 'v') vVisible = true;
    else hVisible = true;
  }

  function flushPendingDragScroll() {
    const pending = pendingDragScroll;
    pendingDragScroll = null;
    if (!pending || !viewportEl) return;
    if (pending.axis === 'v') viewportEl.scrollTop = pending.value;
    else viewportEl.scrollLeft = pending.value;
  }

  function moveThumbDrag(axis: 'v' | 'h', e: PointerEvent) {
    if (!viewportEl) return;
    if (axis === 'v' ? !vDragging : !hDragging) return;
    const delta = (axis === 'v' ? e.clientY : e.clientX) - dragState.startPos;
    const next = dragState.startScroll + (delta / dragState.range) * dragState.max;
    const clamped = Math.max(0, Math.min(dragState.max, next));
    // Update the thumb directly from drag math (zero DOM layout reads during pointermove).
    if (axis === 'v') {
      thumbTop = dragState.max > 0 ? Math.round((clamped / dragState.max) * dragState.range) : 0;
      scrubbing = true;
      if (scrubSettleTimer) clearTimeout(scrubSettleTimer);
      scrubSettleTimer = setTimeout(() => {
        scrubSettleTimer = undefined;
        scrubbing = false;
      }, 120);
    } else {
      hThumbLeft = dragState.max > 0 ? Math.round((clamped / dragState.max) * dragState.range) : 0;
    }
    pendingDragScroll = { axis, value: clamped };
    if (!dragScrollRaf) {
      dragScrollRaf = requestAnimationFrame(() => {
        dragScrollRaf = 0;
        flushPendingDragScroll();
      });
    }
  }

  function endThumbDrag(axis: 'v' | 'h', e: PointerEvent) {
    if (axis === 'v' ? !vDragging : !hDragging) return;
    if (dragScrollRaf) {
      cancelAnimationFrame(dragScrollRaf);
      dragScrollRaf = 0;
    }
    flushPendingDragScroll();
    if (axis === 'v') {
      vDragging = false;
      if (scrubSettleTimer) {
        clearTimeout(scrubSettleTimer);
        scrubSettleTimer = undefined;
      }
      scrubbing = false;
    } else {
      hDragging = false;
    }
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // Already released.
    }
    syncFromScroll();
  }

  function showReadingHint() {
    hintVisible = true;
    if (hintTimer) clearTimeout(hintTimer);
    hintTimer = setTimeout(() => {
      hintVisible = false;
      hintTimer = undefined;
    }, 6500);
  }

  $effect(() => {
    if (!loadingDoc && !errorMsg && numPages > 0) showReadingHint();
  });

  function setFit(mode: 'fit-width' | 'fit-page') {
    stopRestoringByProgress();
    captureAnchor();
    fitMode = mode;
    syncBoundEntryStyle();
  }

  function zoomBy(delta: number, clientX?: number, clientY?: number) {
    stopRestoringByProgress();
    captureAnchor();
    const base = effectiveScale || manualScale || 1;
    manualScale = clampPdfScale(base + delta);
    fitMode = 'manual';
    syncBoundEntryStyle();
    void clientX;
    void clientY;
  }

  function resetZoom() {
    stopRestoringByProgress();
    captureAnchor();
    manualScale = 1.0;
    fitMode = 'fit-width';
    syncBoundEntryStyle();
  }

  function rotateClockwise() {
    stopRestoringByProgress();
    captureAnchor();
    rotation = (rotation + 90) % 360;
    syncBoundEntryStyle();
  }

  function toggleCollapsed() {
    if (onToggleCollapsed) onToggleCollapsed();
    else collapsed = !collapsed;
  }

  // Track container dimensions via ResizeObserver for fit-width / fit-page.
  $effect(() => {
    const el = viewportEl;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const updateSize = () => {
      const nextW = el.clientWidth;
      const nextH = el.clientHeight;
      const pad = measurePadding(el);
      const changed =
        (nextW > 0 && nextW !== containerWidth) ||
        (nextH > 0 && nextH !== containerHeight) ||
        pad.top !== layoutPadding.top ||
        pad.bottom !== layoutPadding.bottom;
      if (changed && restored && !restoringByProgress) captureAnchor();
      if (nextW > 0 && nextW !== containerWidth) containerWidth = nextW;
      if (nextH > 0 && nextH !== containerHeight) containerHeight = nextH;
      if (pad.top !== layoutPadding.top || pad.bottom !== layoutPadding.bottom) layoutPadding = pad;
      updateScrollMetrics();
    };

    updateSize();
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            if (timer) clearTimeout(timer);
            timer = setTimeout(updateSize, 160);
          })
        : null;
    ro?.observe(el);

    return () => {
      if (timer) clearTimeout(timer);
      ro?.disconnect();
    };
  });

  // Load PDF document whenever `data` changes (reusing a recent cached document when keyed).
  $effect(() => {
    const rawBuffer = data;
    const key = cacheKey;
    const cachedMod = untrack(() => pdfjsMod);
    let cancelled = false;
    let loadingTask: ReturnType<PdfJsModule['getDocument']> | null = null;
    let loadedDoc: PdfDocumentProxy | null = null;
    let loadedIntoCache = false;
    const token = ++dimToken;
    dimInFlight.clear();
    checkedDimPages = new Set();

    errorMsg = '';
    restored = false;
    restoreApplied = false;
    restoreConvergenceCount = 0;
    restoreTargetProgress = 0;
    restoringByProgress = false;
    lastRestoreLayoutKey = '';
    expectedRestoreScrollTop = -1;
    if (restoreSettleTimer) {
      clearTimeout(restoreSettleTimer);
      restoreSettleTimer = undefined;
    }
    pendingJump = null;
    pendingAnchor = null;
    pendingCachedRestore = null;
    lastReportedPage = 1;
    lastReportedProgress = -1;

    const cached = cacheGetPdfDocument(key, rawBuffer);
    if (cached) {
      const restoredVisiblePage = clampPage(cached.visiblePage, Math.max(1, cached.numPages));
      pdfjsMod = cached.pdfjsMod;
      pdfDoc = cached.doc;
      numPages = cached.numPages;
      baseDims = cached.baseDims;
      checkedDimPages = new Set(cached.checkedDimPages);
      defaultDims = cached.defaultDims;
      fitMode = cached.fitMode;
      manualScale = cached.manualScale;
      rotation = cached.rotation;
      viewportScrollTop = cached.scrollTop;
      visiblePage = restoredVisiblePage;
      pendingCachedRestore = { scrollTop: cached.scrollTop, visiblePage: restoredVisiblePage };
      loadingDoc = false;
      boundEntry = cached;
      onNumPages?.(cached.numPages);
      return () => {
        cancelled = true;
        if (boundEntry === cached) {
          snapshotIntoEntry(cached);
          cacheTouchPdfDocument(cached);
          boundEntry = null;
        }
      };
    }

    loadingDoc = true;
    pdfDoc = null;
    numPages = 0;
    baseDims = {};
    defaultDims = null;
    fitMode = 'fit-width';
    manualScale = 1.0;
    rotation = 0;
    viewportScrollTop = 0;
    visiblePage = 1;

    void (async () => {
      try {
        let mod = cachedMod;
        if (!mod) {
          const [pdfjs, worker] = await Promise.all([
            import('pdfjs-dist'),
            import('pdfjs-dist/build/pdf.worker.min.mjs?url')
          ]);
          pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
          // Copy the namespace into a plain object: module namespaces can carry non-configurable
          // symbols that Svelte's dev tracing proxy does not expect.
          pdfjsMod = { ...pdfjs } as PdfJsModule;
          mod = pdfjsMod;
        }
        if (cancelled || !mod) return;

        // Clone buffer before transfer so caller's ArrayBuffer is never detached.
        const bytes = new Uint8Array(rawBuffer.slice(0));
        // Absolute URLs: the pdf.js worker resolves them relative to the worker script otherwise.
        const assetBase = new URL('./pdfjs/', document.baseURI).href;
        loadingTask = mod.getDocument({
          data: bytes,
          cMapUrl: `${assetBase}cmaps/`,
          cMapPacked: true,
          standardFontDataUrl: `${assetBase}standard_fonts/`,
          wasmUrl: `${assetBase}wasm/`
        });

        const doc = await loadingTask.promise;
        if (cancelled) {
          await destroyPdfDocument(doc, loadingTask);
          return;
        }
        loadedDoc = doc;

        // Fetch page 1's size up front so fit-width/fit-page layout starts from the real aspect.
        let firstSize: PdfBaseSize = DEFAULT_PAGE_SIZE;
        try {
          const firstPage = await doc.getPage(1);
          const firstViewport = firstPage.getViewport({ scale: 1, rotation: 0 });
          if (!cancelled && firstViewport.width > 0 && firstViewport.height > 0) {
            firstSize = { width: firstViewport.width, height: firstViewport.height };
          }
        } catch {
          // Fall back to Letter dimensions when page metadata is unavailable.
        }
        if (cancelled) return;
        defaultDims = firstSize;
        baseDims = { 1: firstSize };
        checkedDimPages = new Set([1]);
        pdfDoc = doc;
        numPages = doc.numPages;
        onNumPages?.(doc.numPages);
        if (key) {
          const entry: CachedPdfDocument = {
            key,
            bytesLength: rawBuffer.byteLength,
            pdfjsMod: mod,
            doc,
            loadingTask,
            numPages: doc.numPages,
            baseDims,
            checkedDimPages: new Set(checkedDimPages),
            defaultDims,
            fitMode,
            manualScale,
            rotation,
            scrollTop: 0,
            visiblePage: 1
          };
          cachePutPdfDocument(entry);
          loadedIntoCache = true;
          boundEntry = entry;
        }
      } catch (err) {
        if (cancelled) return;
        errorMsg = err instanceof Error ? `无法加载 PDF：${err.message}` : '无法加载原版 PDF 文件';
      } finally {
        if (!cancelled) {
          loadingDoc = false;
        }
      }
    })();

    return () => {
      cancelled = true;
      if (token === dimToken) dimToken += 1;
      dimInFlight.clear();
      const entry = boundEntry;
      if (entry) {
        snapshotIntoEntry(entry);
        cacheTouchPdfDocument(entry);
        boundEntry = null;
      }
      if (loadedIntoCache) return;
      if (loadedDoc || loadingTask) {
        void destroyPdfDocument(loadedDoc, loadingTask);
      }
    };
  });

  async function fetchDims(doc: PdfDocumentProxy, pages: number[]) {
    const token = dimToken;
    for (const p of pages) dimInFlight.add(p);
    try {
      const results = await Promise.all(
        pages.map(async (p) => {
          try {
            const pdfPage = await doc.getPage(p);
            const vp = pdfPage.getViewport({ scale: 1, rotation: 0 });
            if (!(vp.width > 0) || !(vp.height > 0)) return null;
            return [p, { width: vp.width, height: vp.height }] as const;
          } catch {
            return null;
          }
        })
      );
      if (token !== dimToken) return;
      if (untrack(() => pdfDoc) !== doc) return;
      const fallback = untrack(() => defaultDims) ?? DEFAULT_PAGE_SIZE;
      const next: Record<number, PdfBaseSize> = { ...baseDims };
      let changed = false;
      for (const result of results) {
        if (!result) continue;
        const [p, size] = result;
        checkedDimPages.add(p);
        const current = next[p] ?? fallback;
        if (Math.abs(size.width - current.width) >= 0.5 || Math.abs(size.height - current.height) >= 0.5) {
          next[p] = size;
          changed = true;
        }
      }
      if (changed) {
        if (restored && !restoringByProgress && !untrack(() => vDragging || scrubbing)) captureAnchor();
        baseDims = next;
      }
    } finally {
      if (token === dimToken) {
        for (const p of pages) dimInFlight.delete(p);
      }
    }
  }

  // Lazily fetch page sizes for the visible window only (large PDFs stay bounded).
  $effect(() => {
    const doc = pdfDoc;
    const range = visibleRange;
    const entries = layout.entries;
    if (!doc || !restored || scrubbing) return;
    if (!range || entries.length === 0) return;
    const start = Math.max(0, range.start - 2);
    const end = Math.min(entries.length - 1, range.end + 2);
    const wanted: number[] = [];
    for (let i = start; i <= end; i += 1) {
      const p = entries[i].page;
      if (!(p in baseDims) && !checkedDimPages.has(p) && !dimInFlight.has(p)) wanted.push(p);
    }
    if (wanted.length > 0) void fetchDims(doc, wanted);
  });

  function applyRestoreMetrics(
    el: HTMLElement,
    entries: typeof layout.entries,
    options: { progressOnly: boolean }
  ) {
    if (entries.length === 0) return;
    const vh = el.clientHeight || containerHeight || 600;
    const progress = options.progressOnly
      ? restoreTargetProgress
      : Number.isFinite(initialProgress) && initialProgress > 0.001
        ? initialProgress
        : 0;
    const lastEntry = entries[entries.length - 1];
    const totalHeight = lastEntry ? lastEntry.top + lastEntry.height : layout.totalHeight;
    const restore = resolvePdfRestoreScroll({
      progress,
      page: untrack(() => page),
      entries,
      totalHeight,
      paddingTop: layoutPadding.top,
      paddingBottom: layoutPadding.bottom,
      viewportHeight: vh,
      align: 'start'
    });
    if (restore.scrollTop > 0 || options.progressOnly) {
      onProgrammaticScroll?.();
      el.scrollTop = restore.scrollTop;
      viewportScrollTop = el.scrollTop;
    }
    const restoredPage = pageAtReadingLine(entries, el.scrollTop, vh, layoutPadding.top, 0.35);
    let resolvedPage = restore.source === 'page' ? untrack(() => page) : restoredPage;
    const totalWithPadding = totalHeight + layoutPadding.top + layoutPadding.bottom;
    const scrollHeight = el.scrollHeight > 0 ? Math.max(el.scrollHeight, totalWithPadding) : totalWithPadding;
    const maxY = Math.max(0, scrollHeight - vh);
    if (restore.source === 'progress' && maxY > 0 && el.scrollTop >= maxY - 2) {
      resolvedPage = entries[entries.length - 1].page;
    }
    visiblePage = clampPage(resolvedPage, Math.max(1, entries.length));
    lastReportedPage = visiblePage;
    if (visiblePage !== untrack(() => page)) onPageChange?.(visiblePage);
    updateScrollMetrics();
    expectedRestoreScrollTop = el.scrollTop;
    lastRestoreLayoutKey = layoutSignature(entries, totalHeight);
    if (options.progressOnly) scheduleRestoreSettle();
  }

  function applyCachedRestore(
    el: HTMLElement,
    entries: typeof layout.entries,
    restore: { scrollTop: number; visiblePage: number }
  ) {
    if (entries.length === 0) return;
    const vh = el.clientHeight || containerHeight || 600;
    const lastEntry = entries[entries.length - 1];
    const totalHeight = lastEntry ? lastEntry.top + lastEntry.height : layout.totalHeight;
    const totalWithPadding = totalHeight + layoutPadding.top + layoutPadding.bottom;
    const scrollHeight = el.scrollHeight > 0 ? Math.max(el.scrollHeight, totalWithPadding) : totalWithPadding;
    const maxY = Math.max(0, scrollHeight - vh);
    onProgrammaticScroll?.();
    el.scrollTop = Math.max(0, Math.min(maxY, restore.scrollTop));
    viewportScrollTop = el.scrollTop;
    const resolvedPage = clampPage(
      restore.visiblePage || pageAtReadingLine(entries, el.scrollTop, vh, layoutPadding.top, 0.35),
      Math.max(1, entries.length)
    );
    visiblePage = resolvedPage;
    lastReportedPage = resolvedPage;
    if (resolvedPage !== untrack(() => page)) onPageChange?.(resolvedPage);
    updateScrollMetrics();
    expectedRestoreScrollTop = el.scrollTop;
    lastRestoreLayoutKey = layoutSignature(entries, totalHeight);
    restoreApplied = true;
  }

  async function applyInitialRestore() {
    const el = viewportEl;
    if (!el) return;
    await tick();
    let entries = layout.entries;
    if (entries.length === 0) return;
    const cachedRestore = pendingCachedRestore;
    if (cachedRestore) {
      pendingCachedRestore = null;
      restoringByProgress = false;
      restoreTargetProgress = 0;
      applyCachedRestore(el, entries, cachedRestore);
      requestAnimationFrame(() => {
        syncFromScroll();
        if (pendingJump !== null) {
          const target = pendingJump;
          pendingJump = null;
          jumpToPage(target);
        }
      });
      return;
    }
    const progress = untrack(() => initialProgress);
    const wantsProgress = Number.isFinite(progress) && progress > 0.001;
    const doc = untrack(() => pdfDoc);
    const total = Math.max(1, untrack(() => numPages));
    const pageFallback = untrack(() => page);
    const targetPage = wantsProgress
      ? clampPage(Math.round(progress * total), total)
      : pageFallback > 1
        ? clampPage(pageFallback, total)
        : 0;
    if (doc && targetPage > 0) {
      // Guard anchor capture/anchor effects while we await metadata before the first restore.
      restoringByProgress = true;
      restoreApplied = false;
      if (wantsProgress) {
        restoreTargetProgress = Math.min(1, Math.max(0, progress));
        restoreConvergenceCount = 0;
      }
      const wanted = new Set<number>([1]);
      for (let p = Math.max(1, targetPage - 2); p <= Math.min(total, targetPage + 2); p += 1) {
        wanted.add(p);
      }
      const missing = Array.from(wanted).filter(
        (p) => !(p in untrack(() => baseDims)) && !checkedDimPages.has(p) && !dimInFlight.has(p)
      );
      if (missing.length > 0) {
        await waitWithTimeout(fetchDims(doc, missing), RESTORE_PREFETCH_TIMEOUT_MS);
        if (untrack(() => pdfDoc) !== doc || untrack(() => viewportEl) !== el) return;
        await tick();
        entries = layout.entries;
        if (entries.length === 0) return;
      }
    }
    if (!wantsProgress) {
      restoringByProgress = false;
      restoreTargetProgress = 0;
    }
    applyRestoreMetrics(el, entries, { progressOnly: wantsProgress });
    restoreApplied = true;
    requestAnimationFrame(() => {
      syncFromScroll();
      if (pendingJump !== null) {
        const target = pendingJump;
        pendingJump = null;
        jumpToPage(target);
      }
    });
  }

  $effect(() => {
    const doc = pdfDoc;
    const ready = !loadingDoc && !errorMsg && doc !== null && numPages > 0 && viewportEl !== null;
    const entries = layout.entries;
    if (!ready || restored || entries.length === 0) return;
    restored = true;
    untrack(() => {
      void applyInitialRestore();
    });
  });

  // If another page's real size arrives before the user scrolls or turns the page, re-apply the
  // original progress against the corrected layout instead of anchoring the stale estimate.
  $effect(() => {
    const entries = layout.entries;
    const doc = pdfDoc;
    if (!doc || !restored || !restoreApplied || !restoringByProgress || loadingDoc) return;
    if (entries.length === 0) return;
    const lastEntry = entries[entries.length - 1];
    const totalHeight = lastEntry ? lastEntry.top + lastEntry.height : layout.totalHeight;
    const key = layoutSignature(entries, totalHeight);
    if (key === lastRestoreLayoutKey) return;
    if (restoreConvergenceCount >= MAX_RESTORE_CONVERGENCE) {
      stopRestoringByProgress();
      return;
    }
    restoreConvergenceCount += 1;
    const el = viewportEl;
    if (!el) return;
    untrack(() => {
      applyRestoreMetrics(el, entries, { progressOnly: true });
      requestAnimationFrame(() => syncFromScroll());
    });
  });

  function jumpToPage(target: number) {
    stopRestoringByProgress();
    const el = viewportEl;
    const entries = layout.entries;
    if (!el || entries.length === 0) {
      pendingJump = target;
      return;
    }
    const safe = clampPage(target, entries.length);
    const vh = el.clientHeight || containerHeight || 600;
    const rawTop = scrollTopForPage(entries, safe, vh, layoutPadding.top, 'start');
    const totalHeight = layout.totalHeight + layoutPadding.top + layoutPadding.bottom;
    const scrollHeight = el.scrollHeight > 0 ? Math.max(el.scrollHeight, totalHeight) : totalHeight;
    const maxY = Math.max(0, scrollHeight - vh);
    onProgrammaticScroll?.();
    el.scrollTop = Math.max(0, Math.min(maxY, rawTop));
    viewportScrollTop = el.scrollTop;
    visiblePage = safe;
    lastReportedPage = safe;
    updateScrollMetrics();
    requestAnimationFrame(() => {
      syncFromScroll();
      // A short trailing page can clamp at the bottom; report the page the jump asked for.
      if (visiblePage !== safe) {
        visiblePage = safe;
        lastReportedPage = safe;
      }
    });
  }

  // Explicit page jump requests (buttons / nav / arrow keys / page input).
  $effect(() => {
    const token = jumpToken;
    if (token === lastJumpToken) return;
    lastJumpToken = token;
    const target = untrack(() => page);
    if (!restored) {
      pendingJump = target;
      return;
    }
    requestAnimationFrame(() => jumpToPage(target));
  });

  // Keep the viewport anchored on the same reading position after zoom/rotation/resize or
  // asynchronously discovered page sizes change the continuous layout.
  $effect(() => {
    const entries = layout.entries;
    const el = viewportEl;
    const anchor = pendingAnchor;
    if (!el || !entries.length || !anchor || loadingDoc || !restored || vDragging) return;
    pendingAnchor = null;
    const entry = entries[Math.max(0, Math.min(entries.length - 1, anchor.page - 1))];
    const vh = el.clientHeight || containerHeight || 600;
    const totalHeight = layout.totalHeight + layoutPadding.top + layoutPadding.bottom;
    const scrollHeight = el.scrollHeight > 0 ? Math.max(el.scrollHeight, totalHeight) : totalHeight;
    const maxY = Math.max(0, scrollHeight - vh);
    const targetFlow = entry.top + anchor.fraction * entry.height;
    const targetTop = Math.round(layoutPadding.top + targetFlow - vh * anchor.viewportRatio);
    onProgrammaticScroll?.();
    el.scrollTop = Math.max(0, Math.min(maxY, targetTop));
    viewportScrollTop = el.scrollTop;
    requestAnimationFrame(() => syncFromScroll());
  });

  function notifyPageFromInteraction(pageNumber: number) {
    const safe = clampPage(pageNumber, Math.max(1, layout.entries.length || numPages));
    if (safe !== visiblePage) visiblePage = safe;
    if (safe !== lastReportedPage) {
      lastReportedPage = safe;
      onPageChange?.(safe);
    }
  }

  function currentPageNumber(): number {
    const total = Math.max(1, numPages || layout.entries.length);
    return clampPage(visiblePage || page, total);
  }

  function canTurnPage(dir: -1 | 1): boolean {
    const total = Math.max(0, numPages || layout.entries.length);
    if (total <= 1) return false;
    const current = currentPageNumber();
    return dir > 0 ? current < total : current > 1;
  }

  function handleWheel(e: WheelEvent) {
    if (e.ctrlKey || e.metaKey) {
      stopRestoringByProgress();
      e.preventDefault();
      const step = e.deltaY < 0 ? 0.12 : -0.12;
      zoomBy(step, e.clientX, e.clientY);
      return;
    }

    // Horizontal trackpad swipe switches pages; vertical wheel is never intercepted so continuous
    // scrolling stays native and vertical motion never turns a page.
    const dir = horizontalWheelDirection(e.deltaX, e.deltaY);
    if (dir !== 0) {
      // At the first/last page do not swallow the gesture or ask the reader to re-jump to the
      // current page (which would scroll back to that page's top).
      if (!canTurnPage(dir)) {
        wheelAccumX = 0;
        return;
      }
      stopRestoringByProgress();
      e.preventDefault();
      const now = performance.now();
      wheelAccumX += Math.abs(e.deltaX);
      if (wheelResetTimer) clearTimeout(wheelResetTimer);
      wheelResetTimer = setTimeout(() => {
        wheelAccumX = 0;
      }, 220);
      if (now < wheelCooldownUntil) return;
      if (wheelAccumX >= 80) {
        wheelAccumX = 0;
        wheelCooldownUntil = now + 520;
        if (dir > 0) onNextPage?.();
        else onPrevPage?.();
      }
      return;
    }
    stopRestoringByProgress();
    wheelAccumX = 0;
  }

  function handleTouchStart(e: TouchEvent) {
    if (e.touches.length !== 1) {
      touchStart = null;
      return;
    }
    stopRestoringByProgress();
    touchStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  }

  function handleTouchEnd(e: TouchEvent) {
    const start = touchStart;
    touchStart = null;
    if (!start) return;
    const touch = e.changedTouches?.[0];
    if (!touch) return;
    const dir = detectHorizontalSwipe(touch.clientX - start.x, touch.clientY - start.y, {
      threshold: 56,
      ratio: 1.5
    });
    if (dir === 0) return;
    if (!canTurnPage(dir)) return;
    if (dir > 0) onNextPage?.();
    else onPrevPage?.();
  }

  function isTypingTarget(target: EventTarget | null): boolean {
    const el = target as HTMLElement | null;
    return (
      !!el &&
      (el.tagName === 'INPUT' ||
        el.tagName === 'TEXTAREA' ||
        el.tagName === 'SELECT' ||
        el.isContentEditable)
    );
  }

  function handleWindowKeyDown(e: KeyboardEvent) {
    if (isTypingTarget(e.target)) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      zoomBy(ZOOM_STEP);
    } else if (e.key === '-' || e.key === '_') {
      e.preventDefault();
      zoomBy(-ZOOM_STEP);
    } else if (e.key === '0') {
      e.preventDefault();
      resetZoom();
    }
  }

  onDestroy(() => {
    if (boundEntry) {
      snapshotIntoEntry(boundEntry);
      cacheTouchPdfDocument(boundEntry);
    }
    if (scrollHideTimer) clearTimeout(scrollHideTimer);
    if (scrubSettleTimer) clearTimeout(scrubSettleTimer);
    if (hintTimer) clearTimeout(hintTimer);
    if (wheelResetTimer) clearTimeout(wheelResetTimer);
    if (scrollRaf) cancelAnimationFrame(scrollRaf);
    if (pointerRaf) cancelAnimationFrame(pointerRaf);
    if (metricsRaf) cancelAnimationFrame(metricsRaf);
    if (dragScrollRaf) cancelAnimationFrame(dragScrollRaf);
    if (restoreSettleTimer) clearTimeout(restoreSettleTimer);
    dimToken += 1;
    dimInFlight.clear();
  });
</script>

<svelte:window onkeydown={handleWindowKeyDown} />

<div class="pdf-reader-shell" aria-label={`原版 PDF：${title}`}>
  <!-- Collapsible floating zoom & rotation capsule -->
  {#if !(collapsed && hideWhenCollapsed)}
  <div class="pdf-zoom-capsule" class:is-collapsed={collapsed} role="toolbar" aria-label="PDF 缩放控制">
    {#if collapsed}
      <button
        type="button"
        class="capsule-pill-toggle"
        title="展开缩放控制（+ / - / 0 / Ctrl+滚轮）"
        aria-expanded="false"
        onclick={toggleCollapsed}
      >
        <span class="zoom-readout">{zoomPercent}%</span>
        <Icon name="chevron-down" size={13} />
      </button>
    {:else}
      <button
        type="button"
        class="capsule-btn"
        class:is-active={fitMode === 'fit-page'}
        title="整页显示"
        onclick={() => setFit('fit-page')}
      >
        整页
      </button>
      <button
        type="button"
        class="capsule-btn"
        class:is-active={fitMode === 'fit-width'}
        title="适合宽度 (0)"
        onclick={() => setFit('fit-width')}
      >
        适宽
      </button>

      <span class="capsule-sep" aria-hidden="true"></span>

      <button
        type="button"
        class="capsule-icon-btn"
        aria-label="缩小 (-)"
        title="缩小 (-)"
        disabled={effectiveScale <= PDF_ZOOM_MIN + 0.01}
        onclick={() => zoomBy(-ZOOM_STEP)}
      >
        <Icon name="minus" size={13} />
      </button>
      <button
        type="button"
        class="zoom-readout-btn"
        title="重置缩放 (0)"
        onclick={resetZoom}
      >
        {zoomPercent}%
      </button>
      <button
        type="button"
        class="capsule-icon-btn"
        aria-label="放大 (+)"
        title="放大 (+)"
        disabled={effectiveScale >= PDF_ZOOM_MAX - 0.01}
        onclick={() => zoomBy(ZOOM_STEP)}
      >
        <Icon name="plus" size={13} />
      </button>

      <span class="capsule-sep" aria-hidden="true"></span>

      <button
        type="button"
        class="capsule-icon-btn"
        aria-label="顺时针旋转 90 度"
        title="顺时针旋转 90°"
        onclick={rotateClockwise}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M21 12a9 9 0 1 1-2.64-6.36" />
          <polyline points="21 3 21 9 15 9" />
        </svg>
      </button>

      <button
        type="button"
        class="capsule-icon-btn"
        aria-label="折叠缩放控制条"
        title="收起缩放胶囊"
        aria-expanded="true"
        onclick={toggleCollapsed}
      >
        <Icon name="chevron-up" size={13} />
      </button>
    {/if}
  </div>
  {/if}

  <!-- Continuous scrollable PDF stage: only pages near the viewport are actually rendered. -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    bind:this={viewportEl}
    class="pdf-viewport"
    role="region"
    aria-label={`PDF 页面：${title}`}
    onwheel={handleWheel}
    onscroll={handleViewportScroll}
    onpointermove={handleViewportPointer}
    onpointerenter={() => revealScrollbar()}
    ontouchstart={handleTouchStart}
    ontouchend={handleTouchEnd}
    ontouchcancel={() => (touchStart = null)}
  >
    {#if errorMsg}
      <div class="pdf-state-card">
        <p class="alert alert-error" role="alert">{errorMsg}</p>
      </div>
    {:else if loadingDoc}
      <div class="pdf-state-card" role="status">
        <span class="pdf-spinner" aria-hidden="true"></span>
        <span>正在解析原版 PDF…</span>
      </div>
    {:else if pdfDoc && pdfjsMod && layout.entries.length > 0}
      <div class="pdf-pages-flow" style={`width: ${flowWidth}px;`}>
        {#if topSpacer > 0}
          <div class="pdf-spacer" style={`height: ${topSpacer}px;`} aria-hidden="true"></div>
        {/if}
        {#each renderedPages as entry (entry.page)}
          <div
            class="pdf-page-slot"
            data-pdf-page={entry.page}
            style={`width: ${entry.width}px; height: ${entry.height}px; margin-bottom: ${entry.page < numPages ? layout.gap : 0}px;`}
          >
            <PdfPageCanvas
              doc={pdfDoc}
              pdfjs={pdfjsMod}
              pageNumber={entry.page}
              scale={entry.scale}
              rotation={rotation}
              width={entry.width}
              height={entry.height}
              deferRender={scrubbing || !restoreApplied}
              onWordClick={(word, sentence, rect) => {
                notifyPageFromInteraction(entry.page);
                onWordClick?.(word, sentence, rect);
              }}
              onTextSelect={(text, rect) => {
                notifyPageFromInteraction(entry.page);
                onTextSelect?.(text, rect);
              }}
            />
          </div>
        {/each}
        {#if bottomSpacer > 0}
          <div class="pdf-spacer" style={`height: ${bottomSpacer}px;`} aria-hidden="true"></div>
        {/if}
      </div>
    {/if}
  </div>

  <!-- Glass scroll sliders (the native scrollbar is hidden) -->
  <div
    bind:this={vTrackEl}
    class="pdf-scrollbar-v"
    class:is-visible={vVisible || vDragging}
    aria-hidden="true"
  >
    {#if vScrollable}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        class="pdf-scroll-thumb is-v"
        class:is-dragging={vDragging}
        style:transform={`translate3d(0, ${thumbTop}px, 0)`}
        style:height="{thumbHeight}px"
        use:liquid={THUMB_GLASS}
        onpointerdown={(e) => startThumbDrag('v', e)}
        onpointermove={(e) => moveThumbDrag('v', e)}
        onpointerup={(e) => endThumbDrag('v', e)}
        onpointercancel={(e) => endThumbDrag('v', e)}
      ></div>
      {#if vDragging && numPages > 1}
        <div
          class="pdf-scrub-badge"
          style:transform={`translate3d(0, ${thumbTop + Math.round(thumbHeight / 2) - 13}px, 0)`}
          aria-hidden="true"
        >
          {visiblePage} / {numPages}
        </div>
      {/if}
    {/if}
  </div>
  <div
    bind:this={hTrackEl}
    class="pdf-scrollbar-h"
    class:is-visible={hVisible || hDragging}
    aria-hidden="true"
  >
    {#if hScrollable}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div
        class="pdf-scroll-thumb is-h"
        class:is-dragging={hDragging}
        style:transform={`translate3d(${hThumbLeft}px, 0, 0)`}
        style:width="{hThumbWidth}px"
        use:liquid={THUMB_GLASS}
        onpointerdown={(e) => startThumbDrag('h', e)}
        onpointermove={(e) => moveThumbDrag('h', e)}
        onpointerup={(e) => endThumbDrag('h', e)}
        onpointercancel={(e) => endThumbDrag('h', e)}
      ></div>
    {/if}
  </div>

  {#if hintVisible && !loadingDoc && !errorMsg && numPages > 0}
    <button
      type="button"
      class="pdf-footer-hint"
      title="点击关闭提示"
      onclick={() => {
        hintVisible = false;
        if (hintTimer) clearTimeout(hintTimer);
        hintTimer = undefined;
      }}
    >
      第 {page} / {numPages} 页 · 上下滚动连续阅读 · ← → 切页 · 点击英文词查词 · Ctrl + 滚轮缩放
    </button>
  {/if}
</div>

<style>
  .pdf-reader-shell {
    position: relative;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 0;
    background: color-mix(in srgb, var(--paper) 78%, var(--rule));
    border-radius: 10px;
    overflow: hidden;
  }

  .pdf-zoom-capsule {
    position: absolute;
    top: 12px;
    right: 14px;
    z-index: 12;
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 4px 6px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--card) 92%, transparent);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    border: 1px solid var(--rule);
    box-shadow: var(--shadow);
    font-size: 12px;
    color: var(--ink-2);
  }

  .capsule-pill-toggle {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 8px;
    border-radius: 99px;
    color: var(--ink);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .capsule-pill-toggle:hover {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .capsule-btn {
    padding: 4px 9px;
    border-radius: 99px;
    font-size: 12px;
    font-weight: 500;
    color: var(--ink-2);
    transition: background-color var(--duration-fast) ease, color var(--duration-fast) ease;
  }

  .capsule-btn:hover {
    background: var(--paper-2);
    color: var(--ink);
  }

  .capsule-btn.is-active {
    background: var(--green-wash);
    color: var(--green-800);
    font-weight: 600;
  }

  .capsule-icon-btn {
    display: inline-grid;
    place-items: center;
    width: 26px;
    height: 26px;
    border-radius: 50%;
    color: var(--ink-2);
  }

  .capsule-icon-btn:hover:not(:disabled) {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .zoom-readout-btn {
    min-width: 44px;
    padding: 3px 6px;
    border-radius: 6px;
    font-size: 12px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    color: var(--ink);
    text-align: center;
  }

  .zoom-readout-btn:hover {
    background: var(--paper-2);
  }

  .capsule-sep {
    width: 1px;
    height: 15px;
    background: var(--rule);
    margin: 0 2px;
  }

  .pdf-viewport {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: auto;
    scrollbar-width: none;
    -ms-overflow-style: none;
    padding: 16px 14px 24px;
    overscroll-behavior: contain;
  }

  .pdf-viewport::-webkit-scrollbar {
    display: none;
    width: 0;
    height: 0;
  }

  .pdf-pages-flow {
    margin: 0 auto;
    display: block;
  }

  .pdf-spacer {
    width: 100%;
    pointer-events: none;
  }

  .pdf-page-slot {
    margin-left: auto;
    margin-right: auto;
    display: flex;
    justify-content: center;
    contain: layout style;
  }

  .pdf-state-card {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    display: inline-flex;
    align-items: center;
    gap: 10px;
    padding: 16px 22px;
    border-radius: 12px;
    background: var(--card);
    border: 1px solid var(--rule);
    color: var(--ink-2);
    font-size: 13.5px;
    box-shadow: var(--shadow);
    max-width: calc(100% - 32px);
  }

  .pdf-spinner {
    width: 15px;
    height: 15px;
    border: 2px solid var(--rule-strong);
    border-top-color: var(--green-700);
    border-radius: 50%;
    animation: pdf-spin 0.7s linear infinite;
  }

  @keyframes pdf-spin {
    to {
      transform: rotate(360deg);
    }
  }

  .pdf-scrollbar-v {
    position: absolute;
    top: 54px;
    right: 4px;
    bottom: 18px;
    width: 16px;
    z-index: 15;
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.22s ease;
  }

  .pdf-scrollbar-v.is-visible {
    opacity: 1;
    pointer-events: auto;
  }

  .pdf-scrollbar-h {
    position: absolute;
    left: 16px;
    right: 22px;
    bottom: 5px;
    height: 14px;
    z-index: 15;
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.22s ease;
  }

  .pdf-scrollbar-h.is-visible {
    opacity: 1;
    pointer-events: auto;
  }

  .pdf-scroll-thumb {
    position: absolute;
    border-radius: 99px;
    --lg-tint: color-mix(in srgb, var(--primary) 26%, transparent);
    cursor: grab;
    touch-action: none;
    will-change: transform;
  }

  .pdf-scroll-thumb.is-v {
    top: 0;
    right: 1px;
    width: 14px;
  }

  .pdf-scroll-thumb.is-h {
    left: 0;
    top: 2px;
    height: 10px;
  }

  .pdf-scrub-badge {
    position: absolute;
    top: 0;
    right: 22px;
    padding: 3px 9px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--card) 94%, transparent);
    border: 1px solid var(--rule);
    box-shadow: var(--shadow);
    color: var(--ink);
    font-size: 11.5px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    pointer-events: none;
    will-change: transform;
  }

  .pdf-scroll-thumb::after {
    content: '';
    position: absolute;
    left: 50%;
    top: 50%;
    width: 4px;
    height: 46%;
    min-height: 18px;
    max-height: 30px;
    transform: translate(-50%, -50%);
    border-radius: 99px;
    background: rgba(255, 255, 255, 0.84);
    box-shadow: 0 0 0 1px rgba(19, 57, 106, 0.1);
  }

  .pdf-scroll-thumb.is-h::after {
    width: 46%;
    height: 4px;
    min-height: 0;
    max-height: none;
    max-width: 30px;
  }

  .pdf-scroll-thumb.is-dragging {
    cursor: grabbing;
  }

  .pdf-footer-hint {
    position: absolute;
    left: 50%;
    bottom: 18px;
    transform: translateX(-50%);
    z-index: 16;
    max-width: min(92%, 720px);
    padding: 8px 14px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--card) 94%, transparent);
    border: 1px solid var(--rule);
    box-shadow: var(--shadow-card);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    color: var(--ink-2);
    font: inherit;
    font-size: 12px;
    line-height: 1.45;
    text-align: center;
    cursor: pointer;
    animation: pdf-hint-in 0.24s ease both;
  }

  @keyframes pdf-hint-in {
    from {
      opacity: 0;
      transform: translate(-50%, 8px);
    }
  }

  :global(.immersive) .pdf-scrollbar-v {
    top: 12px;
    bottom: 12px;
  }

  @media (prefers-reduced-motion: reduce) {
    .pdf-scrollbar-v,
    .pdf-scrollbar-h {
      transition: none;
    }
    .pdf-spinner {
      animation: none;
    }
    .pdf-footer-hint {
      animation: none;
    }
  }

  @media (prefers-reduced-transparency: reduce) {
    .pdf-scroll-thumb {
      --lg-tint: var(--primary-wash);
    }
  }
</style>
