import { describe, expect, it } from 'vitest';
import { cleanImportedTitle, isGarbledText, repairGarbledText } from './text-garble';

describe('garbled text detection and repair', () => {
  it('leaves normal Chinese, English accents and math untouched', () => {
    for (const text of [
      '概率论期末复习资料',
      '大学物理电磁学重点整理',
      'Français déjà vu, naïve café, über',
      '矩阵 $A$ 的特征值 $\\lambda$ 满足 $|A| \\neq 0$',
      '材料力学 第 3 章 轴向拉伸与压缩'
    ]) {
      const result = repairGarbledText(text);
      expect(result.text, text).toBe(text);
      expect(result.garbled, text).toBe(false);
      expect(result.repaired, text).toBe(false);
      expect(result.remaining, text).toBe(false);
    }
  });

  it('does not turn typographic punctuation in English titles into CJK characters', () => {
    for (const text of [
      'What does it take to see the world with a skater’s eye?',
      'China’s economy — and what’s next',
      '“Quoted” headlines and it’s fine',
      'A skateboarder’s guide to risk'
    ]) {
      const result = repairGarbledText(text);
      expect(result.text, text).toBe(text);
      expect(result.garbled, text).toBe(false);
      expect(result.repaired, text).toBe(false);
      expect(cleanImportedTitle([text], 'fallback')).toBe(text);
    }
  });

  it('repairs UTF-8 decoded as Latin-1/Windows-1252', () => {
    const mojibake = '\u00e8\u00b5\u0084\u00e6\u0096\u0099\u00e5\u00af\u00bc\u00e5\u0085\u00a5\u00e5\u0091\u00bd\u00e5\u0090\u008d\u00e6\u00b5\u008b\u00e8\u00af\u0095';
    const result = repairGarbledText(mojibake);
    expect(result.text).toBe('资料导入命名测试');
    expect(result.garbled).toBe(true);
    expect(result.repaired).toBe(true);
    expect(result.remaining).toBe(false);
  });

  it('repairs UTF-8 decoded as GBK when the common-character ratio is low', () => {
    const mojibake = '\u74a7\u52ec\u67a1\u7035\u714e\u53c6\u935b\u85c9\u6095\u5a34\u5b2d\u762f';
    const result = repairGarbledText(mojibake);
    expect(result.text).toBe('资料导入命名测试');
    expect(result.garbled).toBe(true);
    expect(result.repaired).toBe(true);
    expect(result.remaining).toBe(false);
  });

  it('repairs GBK bytes decoded as Latin-1 (PDF metadata titles)', () => {
    const mojibake = '\u00ce\u00c4\u00b5\u00b5\u00b1\u00ea\u00cc\u00e2';
    const result = repairGarbledText(mojibake);
    expect(result.text).toBe('文档标题');
    expect(result.garbled).toBe(true);
    expect(result.remaining).toBe(false);
    expect(isGarbledText(mojibake)).toBe(true);
  });

  it('flags replacement characters as unrepairable instead of hiding them', () => {
    const result = repairGarbledText('考试重点 \uFFFD\uFFFD 第一章');
    expect(result.garbled).toBe(true);
    expect(result.remaining).toBe(true);
  });

  it('keeps technical Chinese with rare characters and does not flag it as leftover garble', () => {
    for (const text of [
      '使用 DFT、FFT 与 Laplace 变换求解偏微分方程，注意 ε-δ 语言。',
      '光学：衍射、干涉、偏振；场强通量 Ψ，量子态叠加原理。',
      '线性代数：矩阵的秩、特征多项式、Jordan 标准形。'
    ]) {
      const result = repairGarbledText(text);
      expect(result.text, text).toBe(text);
      expect(result.remaining, text).toBe(false);
    }
  });

  it('picks clean imported titles and skips garbled metadata', () => {
    expect(cleanImportedTitle(['\u00ce\u00c4\u00b5\u00b5\u00b1\u00ea\u00cc\u00e2', '第二个候选'], '文件.pdf')).toBe('文档标题');
    expect(cleanImportedTitle(['\uFFFD\uFFFD乱码', undefined], '课程讲义.pdf')).toBe('课程讲义.pdf');
    expect(cleanImportedTitle(['', '  '], '默认标题')).toBe('默认标题');
  });
});
