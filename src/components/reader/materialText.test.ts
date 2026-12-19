import { describe, expect, it } from 'vitest';
import {
  canRecordDwellRead,
  countHanChars,
  displayCountFromBlocks,
  formatDisplayCount,
  getReadRatioV2,
  hasFormulaText,
  readingProgressForDisplay,
  readingUnitsFromBlocks,
  setReadRatioV2,
  splitFormulaSegments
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

  it('detects LaTeX formulas without treating ordinary currency as math', () => {
    expect(hasFormulaText('牛顿-莱布尼茨公式：$\\int_a^b f(x)dx = F(b)-F(a)$')).toBe(true);
    expect(hasFormulaText('公式 \\(x^2\\) 与分式')).toBe(true);
    expect(hasFormulaText('$$P(A\\mid B)=\\frac{P(AB)}{P(A)}$$')).toBe(true);
    expect(hasFormulaText('\\[a^2+b^2=c^2\\]')).toBe(true);
    expect(hasFormulaText('plain English paragraph without math')).toBe(false);
    expect(hasFormulaText('Tickets cost $5 and $10 today.')).toBe(false);
  });

  it('splits stored markdown blocks whose math delimiters were stripped into text and math segments', () => {
    const inline = splitFormulaSegments('牛顿-莱布尼茨公式：\\int_a^b f(x)dx = F(b)-F(a)。');
    expect(inline.map((segment) => segment.type)).toEqual(['text', 'math', 'text']);
    expect(inline[1].text).toBe('\\int_a^b f(x)dx = F(b)-F(a)');

    const display = splitFormulaSegments('P(B\\mid A)=\\frac{P(AB)}{P(A)}');
    expect(display).toEqual([
      { type: 'math', text: 'P(B\\mid A)=\\frac{P(AB)}{P(A)}', display: true }
    ]);

    const scripts = splitFormulaSegments('若 B_1,...,B_n 是样本空间的划分');
    expect(scripts.some((segment) => segment.type === 'math' && segment.text.includes('B_1'))).toBe(true);
    expect(scripts.some((segment) => segment.type === 'math' && segment.display)).toBe(false);
    expect(hasFormulaText('The variable my_var_name is just a snake_case identifier.')).toBe(false);
  });
});
