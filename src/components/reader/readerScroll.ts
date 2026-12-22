/**
 * Pure reading-navigation and continuous-PDF layout helpers.
 * Kept free of DOM/Svelte so the direction semantics and scroll/page sync can be unit tested.
 */

export type PdfFitMode = 'fit-width' | 'fit-page' | 'manual';

export interface PdfBaseSize {
  width: number;
  height: number;
}

export interface PdfLayoutBox {
  width: number;
  height: number;
}

export interface PdfLayoutPage {
  page: number;
  /** Offset from the top of the page flow (gap after the previous page included in later tops). */
  top: number;
  width: number;
  height: number;
  scale: number;
}

export interface PdfLayout {
  entries: PdfLayoutPage[];
  totalHeight: number;
  gap: number;
}

export const PDF_PAGE_GAP = 14;
export const PDF_ZOOM_MIN = 0.25;
export const PDF_ZOOM_MAX = 4;

export function clampPdfScale(value: number): number {
  // Floor so fit-width/fit-page never round past the available box and spawn a scrollbar.
  return Math.min(PDF_ZOOM_MAX, Math.max(PDF_ZOOM_MIN, Math.floor(value * 100) / 100));
}

export function rotatedBaseSize(size: PdfBaseSize, rotation = 0): PdfBaseSize {
  const normalized = ((Math.round(rotation / 90) * 90) % 360 + 360) % 360;
  return normalized === 90 || normalized === 270
    ? { width: size.height, height: size.width }
    : { width: size.width, height: size.height };
}

export function pdfPageScale(
  size: PdfBaseSize,
  fitMode: PdfFitMode,
  manualScale: number,
  box: PdfLayoutBox,
  rotation = 0
): number {
  const base = rotatedBaseSize(size, rotation);
  const padX = 36;
  const padY = 44;
  const availW = Math.max(240, (box.width || 760) - padX);
  const availH = Math.max(240, (box.height || 640) - padY);
  if (fitMode === 'fit-width') {
    return clampPdfScale(availW / Math.max(1, base.width));
  }
  if (fitMode === 'fit-page') {
    return clampPdfScale(
      Math.min(availW / Math.max(1, base.width), availH / Math.max(1, base.height))
    );
  }
  return clampPdfScale(manualScale);
}

export interface PdfLayoutInput {
  pageCount: number;
  sizeFor: (page: number) => PdfBaseSize;
  fitMode: PdfFitMode;
  manualScale: number;
  box: PdfLayoutBox;
  rotation?: number;
  gap?: number;
}

/**
 * Layout for continuous vertical reading. Every page gets a deterministic box height so the
 * viewport can virtualize pages outside the visible window and still know exact scroll offsets.
 */
export function computePdfLayout(input: PdfLayoutInput): PdfLayout {
  const gap = input.gap ?? PDF_PAGE_GAP;
  const rotation = input.rotation ?? 0;
  const count = Math.max(0, Math.floor(input.pageCount));
  const entries: PdfLayoutPage[] = [];
  let top = 0;
  for (let page = 1; page <= count; page += 1) {
    const size = input.sizeFor(page);
    const scale = pdfPageScale(size, input.fitMode, input.manualScale, input.box, rotation);
    const rotated = rotatedBaseSize(size, rotation);
    const width = Math.max(1, Math.round(rotated.width * scale));
    const height = Math.max(1, Math.round(rotated.height * scale));
    entries.push({ page, top, width, height, scale });
    top += height + (page < count ? gap : 0);
  }
  const last = entries[entries.length - 1];
  return {
    entries,
    totalHeight: last ? last.top + last.height : 0,
    gap
  };
}

/**
 * Pages intersecting the viewport, expanded by `overscan` pages on both sides.
 * Returns 0-based indices into `entries`, or null when there are no pages.
 */
export function visiblePageRange(
  entries: PdfLayoutPage[],
  scrollTop: number,
  viewportHeight: number,
  paddingTop = 0,
  overscan = 1
): { start: number; end: number } | null {
  if (entries.length === 0) return null;
  const viewTop = Math.max(0, scrollTop);
  const viewBottom = viewTop + Math.max(1, viewportHeight);
  let first = -1;
  let last = -1;
  for (let i = 0; i < entries.length; i += 1) {
    const top = paddingTop + entries[i].top;
    const bottom = top + entries[i].height;
    if (bottom > viewTop && top < viewBottom) {
      if (first < 0) first = i;
      last = i;
    }
  }
  if (first < 0) {
    // Viewport is in a gap or past the content: anchor on the nearest page.
    let best = 0;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (let i = 0; i < entries.length; i += 1) {
      const top = paddingTop + entries[i].top;
      const bottom = top + entries[i].height;
      const distance = viewTop < top ? top - viewTop : viewTop > bottom ? viewTop - bottom : 0;
      if (distance < bestDistance) {
        bestDistance = distance;
        best = i;
      }
    }
    first = best;
    last = best;
  }
  return {
    start: Math.max(0, first - Math.max(0, overscan)),
    end: Math.min(entries.length - 1, last + Math.max(0, overscan))
  };
}

/** The page covering the reading line (35% down the viewport by default), 1-based. */
export function pageAtReadingLine(
  entries: PdfLayoutPage[],
  scrollTop: number,
  viewportHeight: number,
  paddingTop = 0,
  ratio = 0.35
): number {
  if (entries.length === 0) return 1;
  const y = Math.max(0, scrollTop) + Math.max(1, viewportHeight) * Math.min(1, Math.max(0, ratio)) - paddingTop;
  for (const entry of entries) {
    if (y >= entry.top && y <= entry.top + entry.height) return entry.page;
  }
  let best = entries[0];
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const entry of entries) {
    const distance = y < entry.top ? entry.top - y : y > entry.top + entry.height ? y - (entry.top + entry.height) : 0;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = entry;
    }
  }
  return best.page;
}

export function scrollProgressFromMetrics(scrollTop: number, scrollHeight: number, clientHeight: number): number {
  const max = scrollHeight - clientHeight;
  if (!(max > 0)) return 0;
  return Math.min(1, Math.max(0, scrollTop / max));
}

export function scrollTopForProgress(progress: number, scrollHeight: number, clientHeight: number): number {
  const max = Math.max(0, scrollHeight - clientHeight);
  const p = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 0;
  return Math.round(p * max);
}

/**
 * Scroll offset that puts `page` at the top of the viewport (below the viewport's padding-top, which
 * reserves room for the floating top capsule) or centered when requested.
 */
export function scrollTopForPage(
  entries: PdfLayoutPage[],
  page: number,
  viewportHeight: number,
  paddingTop = 0,
  align: 'start' | 'center' = 'start'
): number {
  if (entries.length === 0) return 0;
  const clampedPage = Math.max(1, Math.min(entries.length, Math.round(page)));
  const entry = entries[clampedPage - 1];
  if (align === 'center') {
    const target = paddingTop + entry.top - Math.max(0, (Math.max(1, viewportHeight) - entry.height) / 2);
    return Math.max(0, Math.round(target));
  }
  // entry.top is measured inside the flow; the viewport padding-top stays visible above the page.
  return Math.max(0, Math.round(entry.top));
}

export interface PdfRestoreParams {
  progress?: number | null;
  page?: number | null;
  entries: PdfLayoutPage[];
  totalHeight?: number;
  paddingTop?: number;
  paddingBottom?: number;
  viewportHeight: number;
  align?: 'start' | 'center';
}

/**
 * Restore target for a PDF: the stored overall scroll progress wins (exact within-page location);
 * otherwise fall back to the stored page. Returns 0 when there is nothing to restore.
 */
export function resolvePdfRestoreScroll(params: PdfRestoreParams): { scrollTop: number; source: 'progress' | 'page' | 'none' } {
  const paddingTop = params.paddingTop ?? 0;
  const paddingBottom = params.paddingBottom ?? 0;
  const progress = params.progress ?? 0;
  if (Number.isFinite(progress) && progress > 0.001 && params.entries.length > 0) {
    const total = params.totalHeight ?? params.entries[params.entries.length - 1].top + params.entries[params.entries.length - 1].height;
    const scrollHeight = total + paddingTop + paddingBottom;
    const max = Math.max(0, scrollHeight - params.viewportHeight);
    return {
      scrollTop: Math.round(Math.min(1, Math.max(0, progress)) * max),
      source: 'progress'
    };
  }
  const page = params.page ?? 0;
  if (page > 1) {
    return {
      scrollTop: scrollTopForPage(params.entries, page, params.viewportHeight, paddingTop, params.align ?? 'start'),
      source: 'page'
    };
  }
  return { scrollTop: 0, source: 'none' };
}

export function clampPage(page: number, pageCount: number): number {
  const count = Math.max(1, Math.floor(pageCount));
  if (!Number.isFinite(page)) return 1;
  return Math.max(1, Math.min(count, Math.round(page)));
}

/** Map a block index in the continuous text flow to its 1-based page. */
export function resolvePageForBlockIndex(blockIndex: number, pageStartIndex: number[]): number {
  if (pageStartIndex.length === 0) return 1;
  let page = 1;
  for (let i = 0; i < pageStartIndex.length; i += 1) {
    if (pageStartIndex[i] <= blockIndex) page = i + 1;
    else break;
  }
  return page;
}

export interface SwipeOptions {
  threshold?: number;
  ratio?: number;
}

/**
 * Horizontal swipe direction: swiping left (dx < 0) advances to the next page (+1), swiping right
 * returns to the previous page (-1). Vertical movement wins so vertical reading never flips pages.
 */
export function detectHorizontalSwipe(dx: number, dy: number, options: SwipeOptions = {}): -1 | 0 | 1 {
  const threshold = options.threshold ?? 48;
  const ratio = options.ratio ?? 1.4;
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return 0;
  if (Math.abs(dx) < threshold) return 0;
  if (Math.abs(dx) < Math.abs(dy) * ratio) return 0;
  return dx < 0 ? 1 : -1;
}

/** Trackpad horizontal wheel direction; dominant vertical wheel deltas return 0. */
export function horizontalWheelDirection(deltaX: number, deltaY: number): -1 | 0 | 1 {
  if (!Number.isFinite(deltaX) || !Number.isFinite(deltaY)) return 0;
  if (Math.abs(deltaX) <= 12 || Math.abs(deltaX) <= Math.abs(deltaY) * 1.2) return 0;
  return deltaX > 0 ? 1 : -1;
}

/** ArrowLeft / ArrowRight are the only keys that change page or chapter. */
export function pageTurnForKey(key: string): -1 | 0 | 1 {
  if (key === 'ArrowRight') return 1;
  if (key === 'ArrowLeft') return -1;
  return 0;
}

/**
 * Vertical keys only move the reading position. Returns the pixel delta (positive = down),
 * or 0 for keys that do not scroll.
 */
export function verticalScrollForKey(key: string, viewportHeight: number, lineStep = 90): number {
  const height = Math.max(1, viewportHeight || 0);
  const pageStep = Math.max(120, Math.round(height * 0.85));
  switch (key) {
    case 'ArrowDown':
      return lineStep;
    case 'ArrowUp':
      return -lineStep;
    case 'PageDown':
      return pageStep;
    case 'PageUp':
      return -pageStep;
    default:
      return 0;
  }
}

/** Next/previous heading index for chapter navigation in a single-page long text. */
export function pickAdjacentHeadingIndex(
  headings: Array<{ index: number }>,
  currentBlockIndex: number,
  direction: 1 | -1
): number | null {
  if (headings.length === 0) return null;
  if (direction > 0) {
    const next = headings.find((item) => item.index > currentBlockIndex);
    return next ? next.index : null;
  }
  for (let i = headings.length - 1; i >= 0; i -= 1) {
    if (headings[i].index < currentBlockIndex) return headings[i].index;
  }
  return null;
}
