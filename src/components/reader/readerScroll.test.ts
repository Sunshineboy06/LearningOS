import { describe, expect, it } from 'vitest';
import {
  clampPage,
  computePdfLayout,
  detectHorizontalSwipe,
  horizontalWheelDirection,
  pageAtReadingLine,
  pageTurnForKey,
  pickAdjacentHeadingIndex,
  resolvePageForBlockIndex,
  resolvePdfRestoreScroll,
  scrollProgressFromMetrics,
  scrollTopForPage,
  scrollTopForProgress,
  verticalScrollForKey,
  visiblePageRange
} from './readerScroll';

const letter = { width: 612, height: 792 };

function layoutOf(count: number, size = letter, box = { width: 796, height: 764 }) {
  return computePdfLayout({
    pageCount: count,
    sizeFor: () => size,
    fitMode: 'fit-width',
    manualScale: 1,
    box,
    rotation: 0
  });
}

describe('continuous PDF layout', () => {
  it('lays pages out vertically with deterministic offsets and bounded fit-width', () => {
    const layout = layoutOf(4);
    expect(layout.entries).toHaveLength(4);
    for (let i = 0; i < layout.entries.length; i += 1) {
      const entry = layout.entries[i];
      expect(entry.width).toBeLessThanOrEqual(796 - 36);
      expect(entry.scale).toBeGreaterThan(0);
      if (i > 0) {
        const prev = layout.entries[i - 1];
        expect(entry.top).toBe(prev.top + prev.height + layout.gap);
      }
    }
    const last = layout.entries[3];
    expect(layout.totalHeight).toBe(last.top + last.height);
  });

  it('handles zero pages and rotation', () => {
    expect(layoutOf(0).entries).toEqual([]);
    const rotated = computePdfLayout({
      pageCount: 1,
      sizeFor: () => letter,
      fitMode: 'fit-width',
      manualScale: 1,
      box: { width: 796, height: 764 },
      rotation: 90
    });
    expect(rotated.entries[0].width).toBeGreaterThan(rotated.entries[0].height);
  });
});

describe('continuous PDF virtualization', () => {
  it('renders only the visible window plus overscan around the current page', () => {
    const layout = layoutOf(100);
    const pageHeight = layout.entries[0].height + layout.gap;
    // Put page 40 at the top of the viewport.
    const scrollTop = layout.entries[39].top;
    const range = visiblePageRange(layout.entries, scrollTop, 600, 54, 1);
    expect(range).not.toBeNull();
    expect(range!.start).toBeGreaterThanOrEqual(37);
    expect(range!.end).toBeLessThanOrEqual(42);
    const rendered = range!.end - range!.start + 1;
    expect(rendered).toBeLessThan(8);
    // Even after scrolling to the end, the rendered window stays small.
    const endRange = visiblePageRange(layout.entries, layout.totalHeight, 600, 54, 1);
    expect(endRange).not.toBeNull();
    expect(endRange!.end - endRange!.start + 1).toBeLessThan(8);
    expect(pageHeight).toBeGreaterThan(0);
  });
});

describe('PDF page / progress <-> scroll sync', () => {
  it('finds the page crossing the reading line and updates with scroll position', () => {
    const layout = layoutOf(5);
    const height = layout.entries[0].height;
    const paddingTop = 54;
    expect(pageAtReadingLine(layout.entries, 0, 600, paddingTop)).toBe(1);
    expect(pageAtReadingLine(layout.entries, layout.entries[1].top, 600, paddingTop)).toBe(2);
    expect(pageAtReadingLine(layout.entries, layout.entries[4].top + 100, 600, paddingTop)).toBe(5);
    expect(pageAtReadingLine(layout.entries, layout.totalHeight, 600, paddingTop)).toBe(5);
    expect(height).toBeGreaterThan(600);
  });

  it('computes scroll offset for a page jump and progress round trips', () => {
    const layout = layoutOf(5);
    const height = layout.entries[0].height;
    expect(scrollTopForPage(layout.entries, 1, 600, 54)).toBe(0);
    expect(scrollTopForPage(layout.entries, 3, 600, 54)).toBe(layout.entries[2].top);
    expect(scrollTopForPage(layout.entries, 99, 600, 54)).toBe(layout.entries[4].top);
    expect(scrollTopForPage(layout.entries, 3, 600, 54, 'center')).toBeGreaterThan(0);

    const scrollHeight = layout.totalHeight + 54 + 24;
    const clientHeight = 600;
    const progress = scrollProgressFromMetrics(layout.entries[2].top, scrollHeight, clientHeight);
    expect(progress).toBeGreaterThan(0);
    expect(progress).toBeLessThan(1);
    expect(scrollTopForProgress(progress, scrollHeight, clientHeight)).toBe(layout.entries[2].top);
    expect(scrollProgressFromMetrics(0, 100, 100)).toBe(0);
    expect(scrollTopForProgress(0.5, 1000, 200)).toBe(400);
  });
});

describe('reading position restore', () => {
  it('prefers exact scroll progress, then stored page, then top', () => {
    const layout = layoutOf(5);
    const scrollHeight = layout.totalHeight + 54 + 24;
    const progressive = resolvePdfRestoreScroll({
      progress: 0.5,
      page: 4,
      entries: layout.entries,
      paddingTop: 54,
      paddingBottom: 24,
      viewportHeight: 600
    });
    expect(progressive.source).toBe('progress');
    expect(progressive.scrollTop).toBe(Math.round(0.5 * (scrollHeight - 600)));

    const paged = resolvePdfRestoreScroll({
      progress: 0,
      page: 3,
      entries: layout.entries,
      paddingTop: 54,
      paddingBottom: 24,
      viewportHeight: 600
    });
    expect(paged.source).toBe('page');
    expect(paged.scrollTop).toBe(layout.entries[2].top);

    expect(
      resolvePdfRestoreScroll({
        progress: 0,
        page: 1,
        entries: layout.entries,
        viewportHeight: 600
      })
    ).toEqual({ scrollTop: 0, source: 'none' });
  });
});

describe('direction semantics', () => {
  it('maps horizontal gestures and keys to page turns, vertical motion to scrolling', () => {
    expect(detectHorizontalSwipe(-120, 8)).toBe(1);
    expect(detectHorizontalSwipe(120, -6)).toBe(-1);
    expect(detectHorizontalSwipe(-120, 140)).toBe(0);
    expect(detectHorizontalSwipe(-30, 2)).toBe(0);

    expect(horizontalWheelDirection(48, 4)).toBe(1);
    expect(horizontalWheelDirection(-48, -4)).toBe(-1);
    expect(horizontalWheelDirection(3, 60)).toBe(0);

    expect(pageTurnForKey('ArrowRight')).toBe(1);
    expect(pageTurnForKey('ArrowLeft')).toBe(-1);
    expect(pageTurnForKey('ArrowUp')).toBe(0);
    expect(pageTurnForKey('ArrowDown')).toBe(0);
    expect(pageTurnForKey('PageDown')).toBe(0);

    expect(verticalScrollForKey('ArrowDown', 800)).toBe(90);
    expect(verticalScrollForKey('ArrowUp', 800)).toBe(-90);
    expect(verticalScrollForKey('PageDown', 800)).toBe(680);
    expect(verticalScrollForKey('PageUp', 800)).toBe(-680);
    expect(verticalScrollForKey('ArrowRight', 800)).toBe(0);
  });

  it('maps text scroll positions to page numbers and adjacent chapters', () => {
    expect(clampPage(0, 5)).toBe(1);
    expect(clampPage(9, 5)).toBe(5);
    expect(resolvePageForBlockIndex(0, [0, 3, 7])).toBe(1);
    expect(resolvePageForBlockIndex(3, [0, 3, 7])).toBe(2);
    expect(resolvePageForBlockIndex(20, [0, 3, 7])).toBe(3);
    expect(resolvePageForBlockIndex(2, [])).toBe(1);

    const headings = [{ index: 0 }, { index: 8 }, { index: 14 }];
    expect(pickAdjacentHeadingIndex(headings, 5, 1)).toBe(8);
    expect(pickAdjacentHeadingIndex(headings, 5, -1)).toBe(0);
    expect(pickAdjacentHeadingIndex(headings, 20, 1)).toBeNull();
    expect(pickAdjacentHeadingIndex([], 5, 1)).toBeNull();
  });
});
