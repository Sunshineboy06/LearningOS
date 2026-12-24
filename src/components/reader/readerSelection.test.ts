import { afterEach, expect, it } from 'vitest';
import {
  hasSelectableText,
  normalizeSelectionText,
  selectionTextFromRange
} from './readerSelection';

afterEach(() => {
  document.body.innerHTML = '';
});

it('accepts Chinese passages and MathML italic selections, but rejects single lookup tokens', () => {
  expect(hasSelectableText('二、计算下列曲线积分')).toBe(true);
  expect(hasSelectableText('求 ∫𝐿(𝑥+𝑦)2𝑑𝑠，其中 𝐿 为圆周 𝑥2+𝑦2=𝑎2。')).toBe(true);
  expect(hasSelectableText('hello')).toBe(false);
  expect(hasSelectableText('𝐿')).toBe(false);
  expect(hasSelectableText('求')).toBe(false);
});

it('normalizes MathML selection text for display and prompt context', () => {
  expect(normalizeSelectionText('  𝑥 +\n𝑦  ')).toBe('x + y');
  expect(normalizeSelectionText('𝐿')).toBe('L');
});

it('extracts clean text from a selected DOM range without MathML line breaks or italic codepoints', () => {
  document.body.innerHTML =
    '<ol><li><span class="body">求 <math><msub><mi>L</mi></msub></math> 为圆周，𝑥+𝑦=1。</span></li></ol>';
  const range = document.createRange();
  range.selectNodeContents(document.querySelector('.body')!);
  const text = selectionTextFromRange(range);
  expect(text).toContain('求 L 为圆周');
  expect(text).toContain('x+y=1');
  expect(text).not.toMatch(/\n/);
});
