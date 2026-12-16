import { describe, expect, it } from 'vitest';
import {
  alignedWindowPages,
  buildAlignedPairs,
  normalizeAlignedTranslation
} from './alignedInline';
import type { AlignedPageRecord } from '../../lib';

function record(page: number, status: AlignedPageRecord['status']): AlignedPageRecord {
  return { page, originalText: `page ${page}`, translatedText: '', status, updatedAt: 0 };
}

describe('alignedWindowPages', () => {
  const pages = (statuses: AlignedPageRecord['status'][]) => statuses.map((s, i) => record(i + 1, s));

  it('returns the pages around the reading page, nearest first', () => {
    expect(alignedWindowPages(pages(Array(10).fill('pending')), 5)).toEqual([5, 4, 6, 3, 7]);
  });

  it('clamps to the available page range', () => {
    expect(alignedWindowPages(pages(Array(3).fill('pending')), 1)).toEqual([1, 2, 3]);
  });

  it('never returns a page that is already translated', () => {
    const list = pages(['done', 'pending', 'done', 'pending', 'pending']);
    expect(alignedWindowPages(list, 2)).toEqual([2, 4]);
  });

  it('does not retry failed pages automatically', () => {
    const list = pages(['error', 'pending', 'pending']);
    expect(alignedWindowPages(list, 1)).toEqual([2, 3]);
  });

  it('returns nothing when every page in the window is translated', () => {
    const list = pages(['done', 'done', 'done', 'done', 'done']);
    expect(alignedWindowPages(list, 3)).toEqual([]);
  });

  it('returns nothing without pages', () => {
    expect(alignedWindowPages([], 1)).toEqual([]);
  });
});

describe('normalizeAlignedTranslation', () => {
  it('keeps blank-line separated paragraphs', () => {
    expect(normalizeAlignedTranslation('第一段\n\n第二段')).toBe('第一段\n\n第二段');
  });

  it('turns single newlines into paragraph breaks', () => {
    expect(normalizeAlignedTranslation('第一段\n第二段\n第三段')).toBe('第一段\n\n第二段\n\n第三段');
  });

  it('collapses extra blank lines and trailing spaces', () => {
    expect(normalizeAlignedTranslation('  第一段  \n\n\n\n第二段 ')).toBe('第一段\n\n第二段');
  });

  it('returns an empty string for blank input', () => {
    expect(normalizeAlignedTranslation('   \n  ')).toBe('');
  });
});

describe('buildAlignedPairs', () => {
  it('pairs each original paragraph with its translation', () => {
    const pairs = buildAlignedPairs(
      'First paragraph.\n\nSecond paragraph.',
      '第一段。\n第二段。'
    );
    expect(pairs.map((p) => p.original)).toEqual(['First paragraph.', 'Second paragraph.']);
    expect(pairs.map((p) => p.translated)).toEqual(['第一段。', '第二段。']);
  });

  it('returns nothing when there is no translation yet', () => {
    expect(buildAlignedPairs('First paragraph.', '   ')).toEqual([]);
  });
});
