import { describe, expect, it } from 'vitest';
import {
  canRecordDwellRead,
  countHanChars,
  displayCountFromBlocks,
  formatDisplayCount,
  getReadRatioV2,
  readingProgressForDisplay,
  readingUnitsFromBlocks,
  setReadRatioV2
} from './materialText';

describe('reader material display helpers', () => {
  it('counts Chinese characters for display without changing stored wordCount', () => {
    const blocks = [{ text: '这是一段纯中文短文，用来检查字数显示。' }, { type: 'p', text: '没有英文单词。' }];
    const characters = countHanChars(blocks[0].text) + countHanChars(blocks[1].text);
    const count = displayCountFromBlocks(0, blocks);
    expect(count).toEqual({ value: characters, unit: '字' });
    expect(formatDisplayCount(count)).toBe(`${characters} 字`);

    const english = displayCountFromBlocks(42, [{ text: 'A short English paragraph.' }]);
    expect(english).toEqual({ value: 42, unit: '词' });
    expect(formatDisplayCount(english)).toBe('42 词');
  });

  it('uses Chinese characters as reading units for Chinese materials and words otherwise', () => {
    expect(readingUnitsFromBlocks([{ text: '中文测' }, { text: '试字' }])).toEqual([3, 2]);
    expect(readingUnitsFromBlocks([{ text: 'Two words' }, { text: 'one' }])).toEqual([2, 1]);
  });

  it('does not count initial-screen dwell before a scroll in a scrollable article', () => {
    expect(canRecordDwellRead({ hasUserScrolled: false, scrollable: true })).toBe(false);
    expect(canRecordDwellRead({ hasUserScrolled: true, scrollable: true })).toBe(true);
    expect(canRecordDwellRead({ hasUserScrolled: false, scrollable: false })).toBe(true);
  });

  it('ignores legacy un-scrolled readRatio values and uses the v2 reading record', () => {
    localStorage.clear();
    localStorage.setItem('lo.readRatio.legacy-article', '0.43');
    expect(readingProgressForDisplay({ id: 'legacy-article', progress: 0 })).toBe(0);

    setReadRatioV2('legacy-article', 0.6);
    expect(getReadRatioV2('legacy-article')).toBe(0.6);
    expect(readingProgressForDisplay({ id: 'legacy-article', progress: 0.2 })).toBe(0.6);
    localStorage.clear();
  });
});
