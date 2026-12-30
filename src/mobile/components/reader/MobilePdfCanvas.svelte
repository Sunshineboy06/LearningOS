<script module lang="ts">
  export type MobilePdfLayoutMode = 'single' | 'spread';

  export interface PdfPageSize {
    width: number;
    height: number;
  }

  export interface PdfLayoutSlot {
    page: number;
    left: number;
    top: number;
    width: number;
    height: number;
  }

  export interface PdfLayoutRow {
    index: number;
    pages: number[];
    top: number;
    height: number;
    slots: PdfLayoutSlot[];
  }

  export interface PdfLayoutModel {
    rows: PdfLayoutRow[];
    totalHeight: number;
    tops: Record<number, number>;
  }

  export interface PdfLayoutInput {
    numPages: number;
    pageSizes: Record<number, PdfPageSize | undefined>;
    defaultSize: PdfPageSize;
    containerWidth: number;
    zoom: number;
    mode: MobilePdfLayoutMode;
  }

  export const MOBILE_PDF_ZOOM_MIN = 0.75;
  export const MOBILE_PDF_ZOOM_MAX = 3;
  export const MOBILE_PDF_ZOOM_STEP = 0.25;
  export const PDF_SPREAD_MIN_WIDTH = 820;
  export const PDF_VIRTUAL_RADIUS = 1;
  export const PDF_PAGE_GAP = 12;
  export const PDF_SPREAD_GAP = 8;
  export const PDF_VERTICAL_PAD = 8;
  export const PDF_DEFAULT_PAGE_SIZE: PdfPageSize = { width: 612, height: 792 };

  export function clampMobilePdfZoom(value: number): number {
    if (!Number.isFinite(value)) return 1;
    return Math.min(
      MOBILE_PDF_ZOOM_MAX,
      Math.max(MOBILE_PDF_ZOOM_MIN, Math.round(value * 100) / 100)
    );
  }

  export function computeMobilePdfProgress(
    page: number,
    totalPages: number,
    scrollFraction = 0
  ): number {
    const total = Math.max(1, Math.floor(totalPages || 1));
    const current = Math.min(total, Math.max(1, Math.floor(page || 1)));
    const fraction = Number.isFinite(scrollFraction)
      ? Math.min(1, Math.max(0, scrollFraction))
      : 0;
    return Math.min(1, Math.max(0, (current - 1 + fraction) / total));
  }

  export function canUsePdfSpread(containerWidth: number): boolean {
    return Number.isFinite(containerWidth) && containerWidth >= PDF_SPREAD_MIN_WIDTH;
  }

  /** Pages kept mounted around the current page (current ± radius). */
  export function computeVirtualPdfPages(
    currentPage: number,
    totalPages: number,
    radius = PDF_VIRTUAL_RADIUS
  ): number[] {
    const total = Math.max(0, Math.floor(totalPages || 0));
    if (total === 0) return [];
    const center = Math.min(total, Math.max(1, Math.floor(currentPage || 1)));
    const r = Math.max(0, Math.floor(Number.isFinite(radius) ? radius : PDF_VIRTUAL_RADIUS));
    const start = Math.max(1, center - r);
    const end = Math.min(total, center + r);
    const pages: number[] = [];
    for (let p = start; p <= end; p += 1) pages.push(p);
    return pages;
  }

  export function computeVirtualPdfWindow(
    currentPage: number,
    totalPages: number,
    radius = PDF_VIRTUAL_RADIUS
  ): { start: number; end: number; pages: number[] } {
    const pages = computeVirtualPdfPages(currentPage, totalPages, radius);
    if (pages.length === 0) return { start: 0, end: 0, pages: [] };
    return { start: pages[0], end: pages[pages.length - 1], pages };
  }

  /** Fixed spreads [1,2], [3,4], … with a trailing single page when odd. */
  export function computePdfSpreadRows(totalPages: number): number[][] {
    const total = Math.max(0, Math.floor(totalPages || 0));
    const rows: number[][] = [];
    for (let p = 1; p <= total; p += 2) {
      rows.push(p + 1 <= total ? [p, p + 1] : [p]);
    }
    return rows;
  }

  export function pdfSpreadRowForPage(page: number, totalPages: number): number[] {
    const total = Math.max(0, Math.floor(totalPages || 0));
    if (total === 0) return [];
    const safe = Math.min(total, Math.max(1, Math.floor(page || 1)));
    const start = safe % 2 === 1 ? safe : safe - 1;
    return start + 1 <= total ? [start, start + 1] : [start];
  }

  /** Spread page window: the pair's pages plus one page on each side. */
  export function computeSpreadVirtualPages(page: number, totalPages: number): number[] {
    const total = Math.max(0, Math.floor(totalPages || 0));
    if (total === 0) return [];
    const row = pdfSpreadRowForPage(page, total);
    const start = Math.max(1, Math.min(...row) - 1);
    const end = Math.min(total, Math.max(...row) + 1);
    const pages: number[] = [];
    for (let p = start; p <= end; p += 1) pages.push(p);
    return pages;
  }

  export function computeMobilePdfLayout(input: PdfLayoutInput): PdfLayoutModel {
    const width = Math.max(1, input.containerWidth || 1);
    const zoom = clampMobilePdfZoom(input.zoom);
    const total = Math.max(0, Math.floor(input.numPages || 0));
    const spread = input.mode === 'spread' && canUsePdfSpread(width);
    const gap = spread ? PDF_SPREAD_GAP : 0;
    const columnWidth = spread ? Math.max(1, (width - gap) / 2) : width;
    const entries: number[][] = [];
    if (spread) {
      for (const pair of computePdfSpreadRows(total)) entries.push(pair);
    } else {
      for (let p = 1; p <= total; p += 1) entries.push([p]);
    }

    const rows: PdfLayoutRow[] = [];
    const tops: Record<number, number> = {};
    let cursor = PDF_VERTICAL_PAD;
    for (const pages of entries) {
      const rawSlots = pages.map((page, index) => {
        const base = input.pageSizes[page] ?? input.defaultSize;
        const baseWidth = base.width > 0 ? base.width : PDF_DEFAULT_PAGE_SIZE.width;
        const baseHeight = base.height > 0 ? base.height : PDF_DEFAULT_PAGE_SIZE.height;
        const slotWidth = (spread ? columnWidth : width) * zoom;
        const slotHeight = (baseHeight / baseWidth) * slotWidth;
        return { page, index, width: slotWidth, height: slotHeight };
      });
      const rowWidth =
        rawSlots.reduce((sum, slot) => sum + slot.width, 0) +
        gap * Math.max(0, rawSlots.length - 1);
      const offsetX = Math.max(0, (width - rowWidth) / 2);
      const rowHeight = rawSlots.reduce((max, slot) => Math.max(max, slot.height), 0);
      const rowTop = cursor;
      let x = offsetX;
      const slots: PdfLayoutSlot[] = rawSlots.map((slot) => {
        const placed: PdfLayoutSlot = {
          page: slot.page,
          left: x,
          top: rowTop,
          width: slot.width,
          height: slot.height
        };
        x += slot.width + gap;
        tops[slot.page] = rowTop;
        return placed;
      });
      rows.push({ index: rows.length, pages, top: rowTop, height: rowHeight, slots });
      cursor = rowTop + rowHeight + PDF_PAGE_GAP;
    }
    const totalHeight = rows.length > 0 ? cursor - PDF_PAGE_GAP + PDF_VERTICAL_PAD : PDF_VERTICAL_PAD * 2;
    return { rows, totalHeight, tops };
  }
</script>

<script lang="ts">
  import { onDestroy, tick, untrack, type Snippet } from 'svelte';
  import { androidBridge } from '../../bridge';
  import Icon from '../../../components/Icon.svelte';
  import * as libApi from '../../../lib';

  type PdfJsModule = typeof import('pdfjs-dist');
  type PdfDocumentProxy = import('pdfjs-dist').PDFDocumentProxy;
  type PdfLoadingTask = import('pdfjs-dist').PDFDocumentLoadingTask;
  type PdfRenderTask = import('pdfjs-dist').RenderTask;
  type BlobLike =
    | Blob
    | { data?: ArrayBuffer | ArrayBufferView; mimeType?: string; mime?: string; type?: string; blob?: Blob };

  interface Props {
    articleId?: string;
    blob?: BlobLike | null;
    title?: string;
    initialPage?: number;
    initialProgress?: number;
    toolbarLeading?: Snippet;
    onProgress?: (progress: number) => void;
    onPageChange?: (page: number, totalPages: number) => void;
  }

  let {
    articleId = '',
    blob = null,
    title = '',
    initialPage = 1,
    initialProgress = 0,
    toolbarLeading,
    onProgress,
    onPageChange
  }: Props = $props();

  interface PageRenderState {
    pageNumber: number;
    key: string;
    canvas: HTMLCanvasElement;
    task: PdfRenderTask | null;
    page: { cleanup?: () => void } | null;
    seq: number;
  }

  function initialViewportWidth(): number {
    if (typeof window === 'undefined') return 1;
    const width = window.innerWidth || 0;
    return Math.max(1, Math.round(width));
  }

  function initialViewportHeight(): number {
    if (typeof window === 'undefined') return 1;
    const height = window.innerHeight || 0;
    return Math.max(1, Math.round(height));
  }

  let pdfjsMod = $state.raw<PdfJsModule | null>(null);
  let pdfDoc = $state.raw<PdfDocumentProxy | null>(null);
  let loadState = $state<'loading' | 'ready' | 'error'>('loading');
  let errorMsg = $state('');
  let numPages = $state(0);
  let currentPage = $state(1);
  let pagerInput = $state('1');
  let zoom = $state(1);
  let pinchZoom = $state<number | null>(null);
  let pinchOrigin = $state({ x: 0, y: 0 });
  let layoutMode = $state<MobilePdfLayoutMode>('single');
  let pageSizes = $state<Record<number, PdfPageSize>>({});
  let pageErrors = $state<Record<number, string>>({});
  let containerW = $state(initialViewportWidth());
  let containerH = $state(initialViewportHeight());
  let canvasVersion = $state(0);

  let hostEl = $state<HTMLDivElement | null>(null);
  let scrollEl = $state<HTMLDivElement | null>(null);

  const canvasEls = new Map<number, HTMLCanvasElement>();
  const activeRenders = new Map<number, PageRenderState>();
  const dimInFlight = new Set<number>();
  let dimToken = 0;
  let loadSeq = 0;
  let pageRenderSeq = 0;
  let lastProgress = -1;
  let pendingProgress = 0;
  let progressTimer: ReturnType<typeof setTimeout> | null = null;
  let previousPageTops: Record<number, number> = {};
  let lastAnchorPage = 1;
  let pinchStartDist = 0;
  let pinchStartZoom = 1;
  let hadPinch = false;
  let touchCandidate: { x: number; y: number; at: number } | null = null;
  let lastTapAt = 0;

  function normalizeMaterialBlob(value: unknown): Blob | null {
    if (!value) return null;
    if (typeof Blob !== 'undefined' && value instanceof Blob) return value;
    const nested = (value as { blob?: unknown }).blob;
    if (typeof Blob !== 'undefined' && nested instanceof Blob) return nested;
    const record = value as {
      data?: ArrayBuffer | ArrayBufferView;
      mimeType?: string;
      mime?: string;
      type?: string;
    };
    if (!record || !record.data) return null;
    let buffer: ArrayBuffer;
    if (record.data instanceof ArrayBuffer) {
      buffer = record.data;
    } else if (ArrayBuffer.isView(record.data)) {
      const view = record.data;
      buffer = view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength) as ArrayBuffer;
    } else {
      return null;
    }
    const type = record.mimeType || record.mime || record.type || 'application/pdf';
    return new Blob([buffer], { type });
  }

  async function readMaterialBlob(id: string): Promise<Blob | null> {
    if (!id) return null;
    const api = libApi as unknown as Record<string, unknown>;
    const getMaterialBlob = api.getMaterialBlob;
    if (typeof getMaterialBlob === 'function') {
      try {
        const direct = normalizeMaterialBlob(
          await (getMaterialBlob as (articleId: string) => Promise<unknown>)(id)
        );
        if (direct) return direct;
      } catch {
        // fall through to the bundled article blob getter
      }
    }
    const fallback = api.getArticleBlob;
    if (typeof fallback !== 'function') return null;
    try {
      return normalizeMaterialBlob(
        await (fallback as (articleId: string) => Promise<unknown>)(id)
      );
    } catch {
      return null;
    }
  }

  function flushProgress() {
    if (progressTimer) {
      clearTimeout(progressTimer);
      progressTimer = null;
    }
    const id = articleId;
    const value = pendingProgress;
    if (!id || value <= 0) return;
    const api = libApi as unknown as Record<string, unknown>;
    const update = api.updateProgress;
    if (typeof update !== 'function') return;
    try {
      void Promise.resolve(
        (update as (articleId: string, progress: number) => unknown)(id, value)
      ).catch(() => {});
    } catch {
      // progress persistence is best-effort
    }
  }

  function scheduleProgressPersist() {
    if (progressTimer) return;
    progressTimer = setTimeout(() => {
      progressTimer = null;
      flushProgress();
    }, 400);
  }

  function reportProgress(pageNumber: number, total: number, fraction: number, persist: boolean) {
    const value = computeMobilePdfProgress(pageNumber, total, fraction);
    if (Math.abs(value - lastProgress) < 0.001) return;
    lastProgress = value;
    onProgress?.(value);
    if (persist) {
      pendingProgress = value;
      scheduleProgressPersist();
    }
  }

  function currentTotal(): number {
    return Math.max(1, numPages);
  }

  function scrollToPage(target: number, smooth = false) {
    const el = scrollEl;
    if (!el) return;
    const layout = untrack(() => pdfLayout);
    const top = layout.tops[target];
    if (top === undefined) return;
    const viewportH = el.clientHeight || containerH || 1;
    const max = Math.max(0, layout.totalHeight - viewportH);
    const nextTop = Math.min(max, Math.max(0, top));
    if (smooth && typeof el.scrollTo === 'function') {
      try {
        el.scrollTo({ top: nextTop, behavior: 'smooth' });
        return;
      } catch {
        // fall through to direct assignment
      }
    }
    el.scrollTop = nextTop;
  }

  function goToPage(target: number, opts: { haptic?: boolean; persist?: boolean } = {}) {
    const total = currentTotal();
    const next = Math.min(total, Math.max(1, Math.floor(Number.isFinite(target) ? target : currentPage)));
    pagerInput = String(next);
    if (next === currentPage) {
      scrollToPage(next);
      if (opts.haptic !== false) androidBridge.haptic('selection');
      return;
    }
    currentPage = next;
    scrollToPage(next, true);
    if (opts.haptic !== false) androidBridge.haptic('selection');
    onPageChange?.(next, total);
    lastProgress = -1;
    reportProgress(next, total, 0, opts.persist !== false);
  }

  function goPrevPage() {
    if (currentPage <= 1) return;
    goToPage(currentPage - 1);
  }

  function goNextPage() {
    if (currentPage >= currentTotal()) return;
    goToPage(currentPage + 1);
  }

  function submitPageJump() {
    const parsed = Number.parseInt(pagerInput, 10);
    if (!Number.isFinite(parsed)) {
      pagerInput = String(currentPage);
      return;
    }
    const target = Math.min(currentTotal(), Math.max(1, parsed));
    pagerInput = String(target);
    goToPage(target);
  }

  function handlePageInput(e: Event) {
    pagerInput = (e.currentTarget as HTMLInputElement).value;
  }

  function handlePageKeydown(e: KeyboardEvent) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    submitPageJump();
  }

  function setZoom(next: number, haptic = true) {
    const clamped = clampMobilePdfZoom(next);
    pinchZoom = null;
    if (Math.abs(clamped - zoom) < 0.001) return;
    zoom = clamped;
    if (haptic) androidBridge.haptic('selection');
  }

  function zoomIn() {
    setZoom(zoom + MOBILE_PDF_ZOOM_STEP);
  }

  function zoomOut() {
    setZoom(zoom - MOBILE_PDF_ZOOM_STEP);
  }

  function resetZoomToFit() {
    const changed = Math.abs(zoom - 1) > 0.001 || pinchZoom !== null;
    pinchZoom = null;
    zoom = 1;
    if (changed) androidBridge.haptic('selection');
  }

  function toggleLayoutMode() {
    if (!canUsePdfSpread(containerW)) return;
    layoutMode = layoutMode === 'spread' ? 'single' : 'spread';
    androidBridge.haptic('toggle');
    const page = currentPage;
    void tick().then(() => {
      if (seqStillMounted()) scrollToPage(page);
    });
  }

  function seqStillMounted(): boolean {
    return loadState === 'ready' && pdfDoc !== null;
  }

  function handleDoubleClick(e: MouseEvent) {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, select, textarea, a, label')) return;
    resetZoomToFit();
  }

  function touchDistance(a: Touch, b: Touch): number {
    const dx = a.clientX - b.clientX;
    const dy = a.clientY - b.clientY;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function beginPinch(e: TouchEvent) {
    if (e.touches.length !== 2 || pinchStartDist > 0) return;
    const distance = touchDistance(e.touches[0], e.touches[1]);
    if (!(distance > 0)) return;
    hadPinch = true;
    pinchStartDist = distance;
    pinchStartZoom = zoom;
    const el = scrollEl;
    if (el) {
      const rect = el.getBoundingClientRect();
      const midX = (e.touches[0].clientX + e.touches[1].clientX) / 2 - rect.left + el.scrollLeft;
      const midY = (e.touches[0].clientY + e.touches[1].clientY) / 2 - rect.top + el.scrollTop;
      pinchOrigin = { x: Math.max(0, midX), y: Math.max(0, midY) };
    }
    pinchZoom = clampMobilePdfZoom(zoom);
  }

  function updatePinch(e: TouchEvent) {
    if (e.touches.length !== 2 || pinchStartDist <= 0) return;
    e.preventDefault();
    const distance = touchDistance(e.touches[0], e.touches[1]);
    if (!(distance > 0)) return;
    pinchZoom = clampMobilePdfZoom(pinchStartZoom * (distance / pinchStartDist));
  }

  function commitPinch() {
    const next = pinchZoom;
    pinchStartDist = 0;
    hadPinch = false;
    touchCandidate = null;
    lastTapAt = 0;
    if (next === null) return;
    const committed = clampMobilePdfZoom(next);
    pinchZoom = null;
    if (Math.abs(committed - zoom) > 0.001) {
      zoom = committed;
      androidBridge.haptic('selection');
    }
  }

  function handleTouchStart(e: TouchEvent) {
    if (e.touches.length === 2) {
      touchCandidate = null;
      beginPinch(e);
      return;
    }
    if (e.touches.length === 1) {
      touchCandidate = {
        x: e.touches[0].clientX,
        y: e.touches[0].clientY,
        at: Date.now()
      };
    }
  }

  function handleTouchMove(e: TouchEvent) {
    if (e.touches.length === 2) {
      if (pinchStartDist <= 0) beginPinch(e);
      updatePinch(e);
      return;
    }
    if (touchCandidate && e.touches.length === 1) {
      const dx = e.touches[0].clientX - touchCandidate.x;
      const dy = e.touches[0].clientY - touchCandidate.y;
      if (dx * dx + dy * dy > 100) touchCandidate = null;
    }
  }

  function handleTouchEnd(e: TouchEvent) {
    if (hadPinch) {
      if (e.touches.length < 2) commitPinch();
      return;
    }
    if (e.touches.length > 0) return;
    const candidate = touchCandidate;
    touchCandidate = null;
    if (!candidate) return;
    if (Date.now() - candidate.at > 300) return;
    const now = Date.now();
    if (lastTapAt > 0 && now - lastTapAt < 320) {
      lastTapAt = 0;
      resetZoomToFit();
    } else {
      lastTapAt = now;
    }
  }

  function handleTouchCancel(e: TouchEvent) {
    if (hadPinch && e.touches.length < 2) commitPinch();
    else {
      touchCandidate = null;
      pinchStartDist = 0;
    }
  }

  function handleScroll() {
    const el = scrollEl;
    if (!el || !pdfDoc) return;
    const layout = untrack(() => pdfLayout);
    if (layout.rows.length === 0) return;
    const viewportH = el.clientHeight || containerH || 1;
    const scrollTop = el.scrollTop || 0;
    const maxScroll = Math.max(0, layout.totalHeight - viewportH);
    const readingLine = scrollTop + viewportH * 0.35;
    let chosen = layout.rows[0];
    for (const row of layout.rows) {
      if (readingLine >= row.top - 1) chosen = row;
      else break;
    }
    if (maxScroll > 0 && scrollTop >= maxScroll - 2) {
      chosen = layout.rows[layout.rows.length - 1];
    }
    const fraction = Math.min(1, Math.max(0, (readingLine - chosen.top) / Math.max(1, chosen.height)));
    const pageNumber = chosen.pages[0];
    if (pageNumber !== currentPage) {
      currentPage = pageNumber;
      pagerInput = String(pageNumber);
      onPageChange?.(pageNumber, numPages);
    }
    reportProgress(pageNumber, numPages, fraction, true);
  }

  function registerCanvas(node: HTMLCanvasElement, pageNumber: number) {
    canvasEls.set(pageNumber, node);
    canvasVersion += 1;
    let current = pageNumber;
    return {
      update(nextPage: number) {
        if (nextPage === current) return;
        if (canvasEls.get(current) === node) canvasEls.delete(current);
        current = nextPage;
        canvasEls.set(current, node);
        canvasVersion += 1;
      },
      destroy() {
        if (canvasEls.get(current) === node) canvasEls.delete(current);
        canvasVersion += 1;
      }
    };
  }

  function cancelPageRender(pageNumber: number) {
    const state = activeRenders.get(pageNumber);
    if (!state) return;
    state.seq = -1;
    try {
      state.task?.cancel?.();
    } catch {
      // ignore cancellation errors
    }
    state.task = null;
    try {
      state.page?.cleanup?.();
    } catch {
      // ignore cleanup errors
    }
    state.page = null;
    try {
      if (state.canvas.width > 0 || state.canvas.height > 0) {
        state.canvas.width = 0;
        state.canvas.height = 0;
      }
    } catch {
      // canvas may already be detached
    }
    activeRenders.delete(pageNumber);
  }

  function cancelAllRenders() {
    for (const pageNumber of [...activeRenders.keys()]) {
      cancelPageRender(pageNumber);
    }
  }

  function setPageError(pageNumber: number, message: string) {
    const currentErrors = untrack(() => pageErrors);
    if (!message && !(pageNumber in currentErrors)) return;
    const next = { ...currentErrors };
    if (message) next[pageNumber] = message;
    else delete next[pageNumber];
    pageErrors = next;
  }

  function startPageRender(
    doc: PdfDocumentProxy,
    pageNumber: number,
    canvas: HTMLCanvasElement,
    cssWidth: number,
    cssHeight: number,
    key: string
  ) {
    cancelPageRender(pageNumber);
    const state: PageRenderState = {
      pageNumber,
      key,
      canvas,
      task: null,
      page: null,
      seq: ++pageRenderSeq
    };
    activeRenders.set(pageNumber, state);
    const seq = state.seq;
    void (async () => {
      try {
        const pdfPage = await doc.getPage(pageNumber);
        if (activeRenders.get(pageNumber) !== state || state.seq !== seq) {
          (pdfPage as { cleanup?: () => void }).cleanup?.();
          return;
        }
        state.page = pdfPage as { cleanup?: () => void };
        const base = pdfPage.getViewport({ scale: 1 });
        if (!(base.width > 0) || !(base.height > 0)) {
          setPageError(pageNumber, `第 ${pageNumber} 页尺寸异常，无法渲染`);
          return;
        }
        const displayScale = cssWidth / base.width;
        const dpr = Math.min(
          Math.max(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 1),
          3
        );
        const viewport = pdfPage.getViewport({ scale: displayScale });
        canvas.width = Math.max(1, Math.floor(cssWidth * dpr));
        canvas.height = Math.max(1, Math.floor(cssHeight * dpr));
        canvas.style.width = `${Math.max(1, Math.round(cssWidth))}px`;
        canvas.style.height = `${Math.max(1, Math.round(cssHeight))}px`;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
        const renderTask = pdfPage.render({
          canvas,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined
        });
        state.task = renderTask;
        await renderTask.promise;
        if (activeRenders.get(pageNumber) !== state || state.seq !== seq) return;
        state.task = null;
        setPageError(pageNumber, '');
      } catch (err) {
        if (activeRenders.get(pageNumber) !== state || state.seq !== seq) return;
        const name = (err as { name?: string } | null)?.name;
        if (name === 'RenderingCancelledException' || name === 'AbortException') return;
        state.task = null;
        setPageError(
          pageNumber,
          err instanceof Error ? `第 ${pageNumber} 页渲染失败：${err.message}` : '页面渲染失败'
        );
      }
    })();
  }

  $effect(() => {
    const el = hostEl;
    if (!el) return;
    const applySize = (widthInput?: number, heightInput?: number) => {
      const width = Math.round(
        widthInput && widthInput > 0 ? widthInput : el.clientWidth || 0
      );
      const height = Math.round(
        heightInput && heightInput > 0 ? heightInput : el.clientHeight || 0
      );
      if (width > 0) containerW = width;
      if (height > 0) containerH = height;
    };
    applySize();
    if (typeof ResizeObserver === 'undefined') {
      if (typeof window === 'undefined') return;
      const onResize = () => applySize();
      window.addEventListener('resize', onResize);
      return () => window.removeEventListener('resize', onResize);
    }
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      const rect = entry?.contentRect;
      applySize(rect?.width, rect?.height);
    });
    observer.observe(el);
    return () => observer.disconnect();
  });

  $effect(() => {
    const direct = normalizeMaterialBlob(blob);
    const id = articleId;
    const startProgress = untrack(() => initialProgress ?? 0);
    const startPage = untrack(() => initialPage ?? 1);
    const seq = ++loadSeq;
    let task: PdfLoadingTask | null = null;
    let disposed = false;

    cancelAllRenders();
    dimInFlight.clear();
    dimToken += 1;
    previousPageTops = {};
    lastAnchorPage = 1;
    loadState = 'loading';
    errorMsg = '';
    pdfDoc = null;
    numPages = 0;
    currentPage = 1;
    pagerInput = '1';
    zoom = 1;
    pinchZoom = null;
    layoutMode = 'single';
    pageSizes = {};
    pageErrors = {};
    lastProgress = -1;
    if (progressTimer) {
      clearTimeout(progressTimer);
      progressTimer = null;
    }

    void (async () => {
      try {
        let source = direct;
        if (!source && id) source = await readMaterialBlob(id);
        if (disposed || seq !== loadSeq) return;
        if (!source) {
          loadState = 'error';
          errorMsg = '未找到 PDF 原件，请重新导入或同步该资料。';
          return;
        }
        const buffer = await source.arrayBuffer();
        if (disposed || seq !== loadSeq) return;
        if (!buffer || buffer.byteLength === 0) {
          loadState = 'error';
          errorMsg = 'PDF 原件为空，无法读取。';
          return;
        }

        let mod = untrack(() => pdfjsMod);
        if (!mod) {
          const [pdfjs, worker] = await Promise.all([
            import('pdfjs-dist'),
            import('pdfjs-dist/build/pdf.worker.min.mjs?url')
          ]);
          pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
          mod = { ...pdfjs } as PdfJsModule;
          pdfjsMod = mod;
        }
        if (disposed || seq !== loadSeq || !mod) return;

        const loadingTask = mod.getDocument({
          data: new Uint8Array(buffer.slice(0)),
          useWasm: false,
          cMapUrl: './pdfjs/cmaps/',
          cMapPacked: true
        });
        task = loadingTask;
        const doc = await loadingTask.promise;
        if (disposed || seq !== loadSeq) {
          void loadingTask.destroy().catch(() => {});
          return;
        }
        if (!doc || doc.numPages <= 0) {
          void loadingTask.destroy().catch(() => {});
          loadState = 'error';
          errorMsg = 'PDF 没有可呈现的页面。';
          return;
        }

        let firstSize: PdfPageSize = { ...PDF_DEFAULT_PAGE_SIZE };
        try {
          const firstPage = await doc.getPage(1);
          const firstViewport = firstPage.getViewport({ scale: 1 });
          if (firstViewport.width > 0 && firstViewport.height > 0) {
            firstSize = { width: firstViewport.width, height: firstViewport.height };
          }
        } catch {
          // fall back to Letter dimensions
        }
        if (disposed || seq !== loadSeq) {
          void loadingTask.destroy().catch(() => {});
          return;
        }

        pageSizes = { 1: firstSize };
        pdfDoc = doc;
        numPages = doc.numPages;
        const fromProgress = startProgress > 0.001
          ? Math.round(startProgress * doc.numPages)
          : 0;
        const initial = Math.min(
          doc.numPages,
          Math.max(1, fromProgress > 0 ? fromProgress : Math.round(startPage) || 1)
        );
        currentPage = initial;
        pagerInput = String(initial);
        loadState = 'ready';
        onPageChange?.(initial, doc.numPages);
        const initialValue = computeMobilePdfProgress(initial, doc.numPages, 0);
        lastProgress = initialValue;
        onProgress?.(initialValue);
        if (initial > 1) {
          await tick();
          if (!disposed && seq === loadSeq) scrollToPage(initial);
        }
      } catch (err) {
        if (disposed || seq !== loadSeq) return;
        loadState = 'error';
        errorMsg = err instanceof Error ? `无法加载 PDF：${err.message}` : '无法加载原版 PDF 文件';
      }
    })();

    return () => {
      disposed = true;
      if (seq === loadSeq) loadSeq += 1;
      cancelAllRenders();
      const pendingTask = task;
      task = null;
      if (pendingTask) void pendingTask.destroy().catch(() => {});
    };
  });

  const canSpread = $derived(canUsePdfSpread(containerW));
  const effectiveMode = $derived<MobilePdfLayoutMode>(
    layoutMode === 'spread' && canSpread ? 'spread' : 'single'
  );
  const pdfLayout = $derived(
    computeMobilePdfLayout({
      numPages,
      pageSizes,
      defaultSize: pageSizes[1] ?? PDF_DEFAULT_PAGE_SIZE,
      containerWidth: containerW,
      zoom,
      mode: effectiveMode
    })
  );
  const renderedPages = $derived.by<number[]>(() => {
    if (numPages <= 0) return [];
    return effectiveMode === 'spread'
      ? computeSpreadVirtualPages(currentPage, numPages)
      : computeVirtualPdfPages(currentPage, numPages, PDF_VIRTUAL_RADIUS);
  });
  const renderedSet = $derived(new Set(renderedPages));
  const slotByPage = $derived.by(() => {
    const map = new Map<number, PdfLayoutSlot>();
    for (const row of pdfLayout.rows) {
      for (const slot of row.slots) map.set(slot.page, slot);
    }
    return map;
  });
  const effectiveZoom = $derived(pinchZoom ?? zoom);
  const gestureScale = $derived(pinchZoom !== null && zoom > 0 ? pinchZoom / zoom : 1);
  const gestureTransform = $derived(
    pinchZoom !== null ? `scale(${gestureScale.toFixed(4)})` : 'none'
  );
  const flowStyle = $derived(
    `height:${pdfLayout.totalHeight}px;transform:${gestureTransform};transform-origin:${pinchOrigin.x}px ${pinchOrigin.y}px;`
  );
  const zoomPercent = $derived(Math.round(effectiveZoom * 100));
  const totalPages = $derived(Math.max(1, numPages));
  const canPrev = $derived(currentPage > 1);
  const canNext = $derived(currentPage < totalPages);
  const label = $derived(title ? `PDF 原版：${title}` : 'PDF 原版');

  // Fetch real page dimensions lazily for the pages currently near the viewport.
  $effect(() => {
    const doc = pdfDoc;
    const pages = renderedPages;
    if (!doc || pages.length === 0) return;
    const missing = pages.filter(
      (pageNumber) => !(pageNumber in untrack(() => pageSizes)) && !dimInFlight.has(pageNumber)
    );
    if (missing.length === 0) return;
    const token = dimToken;
    for (const pageNumber of missing) dimInFlight.add(pageNumber);
    void (async () => {
      const updates: Record<number, PdfPageSize> = {};
      for (const pageNumber of missing) {
        try {
          const page = await doc.getPage(pageNumber);
          const viewport = page.getViewport({ scale: 1 });
          if (viewport.width > 0 && viewport.height > 0) {
            updates[pageNumber] = { width: viewport.width, height: viewport.height };
          }
        } catch {
          // keep estimated dimensions
        } finally {
          dimInFlight.delete(pageNumber);
        }
      }
      if (token !== dimToken || untrack(() => pdfDoc) !== doc) return;
      if (Object.keys(updates).length > 0) {
        pageSizes = { ...untrack(() => pageSizes), ...updates };
      }
    })();
  });

  // Render only the virtualized window (current ±1 page; spread: pair ±1 page).
  $effect(() => {
    const doc = pdfDoc;
    const pages = renderedPages;
    const slots = slotByPage;
    const currentZoom = zoom;
    void canvasVersion;
    if (!doc) {
      cancelAllRenders();
      return;
    }
    const wanted = new Set(pages);
    for (const pageNumber of [...activeRenders.keys()]) {
      if (!wanted.has(pageNumber)) cancelPageRender(pageNumber);
    }
    for (const pageNumber of pages) {
      const canvas = canvasEls.get(pageNumber);
      const slot = slots.get(pageNumber);
      if (!canvas || !slot) continue;
      const width = Math.max(1, Math.round(slot.width));
      const height = Math.max(1, Math.round(slot.height));
      const key = `${pageNumber}:${width}x${height}:${currentZoom.toFixed(2)}`;
      const existing = activeRenders.get(pageNumber);
      if (existing && existing.key === key && existing.canvas === canvas) continue;
      startPageRender(doc, pageNumber, canvas, width, height, key);
    }
  });

  // Preserve the reading position when page sizes or zoom reflow the continuous layout.
  $effect(() => {
    const layout = pdfLayout;
    const el = scrollEl;
    const pageNumber = currentPage;
    if (!el) {
      previousPageTops = layout.tops;
      lastAnchorPage = pageNumber;
      return;
    }
    const nextTop = layout.tops[pageNumber];
    const prevTop = previousPageTops[pageNumber];
    if (
      pageNumber === lastAnchorPage &&
      nextTop !== undefined &&
      prevTop !== undefined &&
      Math.abs(nextTop - prevTop) > 0.5
    ) {
      el.scrollTop = Math.max(0, el.scrollTop + (nextTop - prevTop));
    }
    previousPageTops = layout.tops;
    lastAnchorPage = pageNumber;
  });

  onDestroy(() => {
    loadSeq += 1;
    dimToken += 1;
    dimInFlight.clear();
    cancelAllRenders();
    canvasEls.clear();
    if (progressTimer) {
      clearTimeout(progressTimer);
      progressTimer = null;
    }
    flushProgress();
  });
</script>

<div
  class="m-pdf-canvas"
  class:is-loading={loadState === 'loading'}
  class:is-error={loadState === 'error'}
  bind:this={hostEl}
  data-pdf-page={currentPage}
  data-pdf-pages={numPages}
  data-zoom={effectiveZoom.toFixed(2)}
  data-layout-mode={effectiveMode}
  data-can-spread={canSpread ? 'true' : 'false'}
  data-container-width={Math.round(containerW)}
  data-rendered-pages={renderedPages.join(',')}
  aria-label={label}
>
  <div class="m-pdf-toolbar" role="toolbar" aria-label="PDF 翻页与缩放">
    {#if toolbarLeading}
      <div class="m-pdf-leading">{@render toolbarLeading()}</div>
    {/if}
    <div class="m-pdf-pager">
      <button
        type="button"
        class="m-pdf-btn m-pressable"
        aria-label="上一页"
        disabled={!canPrev || loadState !== 'ready'}
        onclick={goPrevPage}
      >
        <Icon name="back" size={15} />
        <span>上一页</span>
      </button>
      <span class="m-pdf-page-indicator" aria-live="polite">
        <input
          class="m-pdf-page-input"
          aria-label="页码"
          type="number"
          inputmode="numeric"
          min="1"
          max={totalPages}
          value={pagerInput}
          disabled={loadState !== 'ready'}
          oninput={handlePageInput}
          onkeydown={handlePageKeydown}
        />
        <span class="m-pdf-page-total">/ {numPages || '…'}</span>
      </span>
      <button
        type="button"
        class="m-pdf-btn m-pressable"
        aria-label="下一页"
        disabled={!canNext || loadState !== 'ready'}
        onclick={goNextPage}
      >
        <span>下一页</span>
        <Icon name="play" size={13} />
      </button>
      <button
        type="button"
        class="m-pdf-jump m-pressable"
        aria-label="跳转到指定页"
        disabled={loadState !== 'ready'}
        onclick={submitPageJump}
      >
        跳转
      </button>
      {#if canSpread}
        <button
          type="button"
          class="m-pdf-spread-toggle m-pressable"
          class:is-on={effectiveMode === 'spread'}
          aria-label={effectiveMode === 'spread' ? '切换单页模式' : '切换双页对开'}
          aria-pressed={effectiveMode === 'spread'}
          data-action="toggle-layout"
          onclick={toggleLayoutMode}
        >
          <Icon name="columns" size={14} />
          <span>{effectiveMode === 'spread' ? '单页' : '双页'}</span>
        </button>
      {/if}
    </div>

    <div class="m-pdf-zoomer">
      <button
        type="button"
        class="m-pdf-icon-btn m-pressable"
        aria-label="缩小"
        disabled={effectiveZoom <= MOBILE_PDF_ZOOM_MIN + 0.001}
        onclick={zoomOut}
      >
        <Icon name="minus" size={14} />
      </button>
      <button
        type="button"
        class="m-pdf-zoom-readout m-pressable"
        aria-label="重置缩放"
        onclick={resetZoomToFit}
      >
        {zoomPercent}%
      </button>
      <button
        type="button"
        class="m-pdf-icon-btn m-pressable"
        aria-label="放大"
        disabled={effectiveZoom >= MOBILE_PDF_ZOOM_MAX - 0.001}
        onclick={zoomIn}
      >
        <Icon name="plus" size={14} />
      </button>
    </div>
  </div>

  <div class="m-pdf-viewport">
    {#if loadState === 'error'}
      <div class="m-pdf-state is-error" role="alert">
        <Icon name="note" size={20} />
        <span>{errorMsg}</span>
      </div>
    {:else if loadState === 'loading' || !pdfDoc}
      <div class="m-pdf-state" role="status">
        <span class="m-pdf-spinner" aria-hidden="true"></span>
        <span>正在解析原版 PDF…</span>
      </div>
    {/if}

    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div
      class="m-pdf-scroll"
      class:is-hidden={loadState !== 'ready'}
      class:is-pinching={pinchZoom !== null}
      bind:this={scrollEl}
      role="region"
      aria-label="PDF 连续页面"
      onscroll={handleScroll}
      ondblclick={handleDoubleClick}
      ontouchstart={handleTouchStart}
      ontouchmove={handleTouchMove}
      ontouchend={handleTouchEnd}
      ontouchcancel={handleTouchCancel}
    >
      {#if loadState === 'ready' && pdfDoc}
        <div class="m-pdf-flow" style={flowStyle} data-pdf-flow="true">
          {#each pdfLayout.rows as row (row.index)}
            {#each row.slots as slot (slot.page)}
              {@const isRendered = renderedSet.has(slot.page)}
              <div
                class="m-pdf-page-slot"
                class:is-rendered={isRendered}
                data-pdf-page={slot.page}
                data-pdf-rendered={isRendered ? 'true' : 'false'}
                style={`left:${slot.left}px;top:${slot.top}px;width:${slot.width}px;height:${slot.height}px;`}
              >
                {#if isRendered}
                  <canvas
                    class="m-pdf-canvas-el"
                    use:registerCanvas={slot.page}
                    aria-label={title ? `${title} 第 ${slot.page} 页` : `第 ${slot.page} 页`}
                  ></canvas>
                  {#if pageErrors[slot.page]}
                    <p class="m-pdf-render-error" role="alert">{pageErrors[slot.page]}</p>
                  {/if}
                {:else}
                  <div class="m-pdf-page-placeholder" data-pdf-placeholder={slot.page} aria-hidden="true">
                    <span>{slot.page}</span>
                  </div>
                {/if}
              </div>
            {/each}
          {/each}
        </div>
      {/if}
    </div>
  </div>
</div>

<style>
  .m-pdf-canvas {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 0;
    color: var(--m-ink);
  }

  .m-pdf-toolbar {
    flex-shrink: 0;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: calc(var(--m-reader-safe-top, 0px) + 8px) var(--m-margin) 8px;
  }

  .m-pdf-leading {
    flex: 1 1 auto;
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .m-pdf-pager,
  .m-pdf-zoomer {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .m-pdf-zoomer {
    margin-left: auto;
  }

  .m-pdf-btn,
  .m-pdf-jump,
  .m-pdf-icon-btn,
  .m-pdf-zoom-readout,
  .m-pdf-spread-toggle {
    min-height: 36px;
    border: 1px solid var(--m-rule);
    border-radius: var(--m-radius-pill);
    background: var(--m-surface);
    color: var(--m-ink-2);
    font-family: inherit;
    font-size: var(--m-type-meta);
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    cursor: pointer;
  }

  .m-pdf-btn,
  .m-pdf-spread-toggle {
    padding: 0 8px;
  }

  .m-pdf-jump {
    padding: 0 8px;
    color: var(--m-primary);
    background: var(--m-accent-wash);
    border-color: transparent;
  }

  .m-pdf-spread-toggle.is-on {
    background: var(--m-accent-wash);
    border-color: transparent;
    color: var(--m-accent);
  }

  .m-pdf-icon-btn {
    width: 36px;
    padding: 0;
  }

  .m-pdf-zoom-readout {
    min-width: 58px;
    padding: 0 8px;
    font-variant-numeric: tabular-nums;
    color: var(--m-ink);
  }

  .m-pdf-btn:disabled,
  .m-pdf-jump:disabled,
  .m-pdf-icon-btn:disabled {
    opacity: 0.42;
    cursor: not-allowed;
  }

  .m-pdf-page-indicator {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-ink-2);
    font-variant-numeric: tabular-nums;
  }

  .m-pdf-page-input {
    width: 48px;
    height: 36px;
    padding: 0 8px;
    border: 1px solid var(--m-rule);
    border-radius: var(--m-radius-sm);
    background: var(--m-surface);
    color: var(--m-ink);
    font: inherit;
    font-weight: 600;
    text-align: center;
    -moz-appearance: textfield;
    appearance: textfield;
  }

  .m-pdf-page-input::-webkit-inner-spin-button,
  .m-pdf-page-input::-webkit-outer-spin-button {
    -webkit-appearance: none;
    margin: 0;
  }

  .m-pdf-viewport {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }

  .m-pdf-scroll {
    width: 100%;
    height: 100%;
    overflow: auto;
    -webkit-overflow-scrolling: touch;
    touch-action: pan-x pan-y;
    overscroll-behavior: contain;
    padding: 0 0 calc(var(--m-reader-safe-bottom, 0px) + 64px);
    scrollbar-width: none;
  }

  .m-pdf-scroll::-webkit-scrollbar {
    display: none;
  }

  .m-pdf-scroll.is-hidden {
    visibility: hidden;
  }

  .m-pdf-flow {
    position: relative;
    width: 100%;
    min-width: 100%;
    transition: transform 60ms linear;
  }

  .m-pdf-scroll.is-pinching .m-pdf-flow {
    transition: none;
    will-change: transform;
  }

  .m-pdf-page-slot {
    position: absolute;
    display: flex;
    align-items: flex-start;
    justify-content: center;
    contain: layout style;
  }

  .m-pdf-canvas-el {
    display: block;
    width: 100%;
    height: 100%;
    background: #ffffff;
    border-radius: 4px;
    box-shadow: 0 2px 12px rgba(19, 57, 106, 0.16);
  }

  .m-pdf-page-placeholder {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 4px;
    background: var(--m-surface-soft);
    border: 1px solid var(--m-rule-soft);
    color: var(--m-ink-3);
    font-size: var(--m-type-meta);
    font-variant-numeric: tabular-nums;
  }

  .m-pdf-render-error {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    margin: 0;
    padding: 8px;
    border-radius: var(--m-radius-sm);
    background: var(--m-danger-wash);
    color: var(--m-danger);
    font-size: var(--m-type-meta);
    font-weight: 600;
    text-align: center;
    max-width: 90%;
  }

  .m-pdf-state {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    max-width: calc(100% - 40px);
    padding: 16px;
    border-radius: var(--m-radius-md);
    background: var(--m-surface-solid);
    border: 1px solid var(--m-rule-soft);
    box-shadow: var(--m-card-shadow);
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    text-align: center;
    z-index: 2;
  }

  .m-pdf-state.is-error {
    color: var(--m-danger);
    background: var(--m-danger-wash);
  }

  .m-pdf-spinner {
    width: 18px;
    height: 18px;
    border-radius: 50%;
    border: 2px solid var(--m-rule);
    border-top-color: var(--m-accent);
    animation: m-pdf-spin 0.8s linear infinite;
  }

  @keyframes m-pdf-spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .m-pdf-spinner {
      animation: none;
    }
    .m-pdf-flow {
      transition: none;
    }
  }
</style>
