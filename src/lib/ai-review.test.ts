import { describe, expect, it, vi } from 'vitest';
import { AI_REVIEW_PROMPT, reviewGeneratedText, reviewTextLocally } from './ai-review';

describe('AI output review', () => {
  it('reviews clean free-form Markdown without calling the model or imposing a template', async () => {
    const input = '# 我的考点\n\n| 概念 | 公式 |\n| --- | --- |\n| 极限 | $\\lim_{x \\to a} f(x)$ |';
    const repair = vi.fn(async () => '不应调用');
    const review = await reviewGeneratedText(input, { repair });
    expect(review.ok).toBe(true);
    expect(review.text).toBe(input);
    expect(review.aiReviewed).toBe(false);
    expect(repair).not.toHaveBeenCalled();
    expect(AI_REVIEW_PROMPT).toContain('不限制输出格式');
  });

  it('repairs locally recoverable mojibake in one pass', async () => {
    const repair = vi.fn(async () => '不应调用');
    const review = await reviewGeneratedText('# 标题\n\n- \u00ce\u00c4\u00b5\u00b5\u00b1\u00ea\u00cc\u00e2', { repair });
    expect(review.ok).toBe(true);
    expect(review.text).toContain('文档标题');
    expect(review.repaired).toBe(true);
    expect(repair).not.toHaveBeenCalled();
  });

  it('asks the model to proofread garbled text and broken LaTeX, then accepts the fixed version', async () => {
    const issuesSeen: string[][] = [];
    const repair = vi.fn(async (text: string, issues: string[]) => {
      issuesSeen.push(issues);
      expect(text).toContain('坏公式');
      return '# 梳理\n\n坏公式已修复：$\\frac{1}{2}$ 与 $\\alpha$。';
    });
    const review = await reviewGeneratedText('# 梳理\n\n坏公式 \uFFFD 与 \\frac{1}{2}', { repair });
    expect(repair).toHaveBeenCalledTimes(1);
    expect(issuesSeen[0]).toEqual(expect.arrayContaining(['garbled-text']));
    expect(review.ok).toBe(true);
    expect(review.aiReviewed).toBe(true);
    expect(review.text).toContain('$\\frac{1}{2}$');
    expect(review.text).not.toContain('\uFFFD');
  });

  it('uses one repair pass for unknown commands while preserving the original format', async () => {
    const original = '## 自定义版式\n\n- 公式：$\\badcmd{x}$\n- 说明保留';
    const issuesSeen: string[][] = [];
    const repair = vi.fn(async (_text: string, issues: string[]) => {
      issuesSeen.push(issues);
      return '## 自定义版式\n\n- 公式：$\\sqrt{x}$\n- 说明保留';
    });
    const review = await reviewGeneratedText(original, { repair });
    expect(repair).toHaveBeenCalledTimes(1);
    expect(issuesSeen[0]).toContain('unknown-command:\\badcmd');
    expect(review.text).toBe('## 自定义版式\n\n- 公式：$\\sqrt{x}$\n- 说明保留');
    expect(review.text).toContain('## 自定义版式');
    expect(review.text).toContain('- 说明保留');
  });

  it('does not pretend an unfixed output passed review', async () => {
    const repair = vi.fn(async (text: string) => text);
    const review = await reviewGeneratedText('坏内容 \uFFFD\uFFFD\uFFFD', { repair });
    expect(repair).toHaveBeenCalledTimes(1);
    expect(review.ok).toBe(false);
    expect(review.issues).toContain('garbled-text');
  });

  it('supports local-only review for structured outputs that must not receive prose from a repair model', () => {
    const review = reviewTextLocally('题干 $\\frac{1}{2}$ 与 \\frac{3}{4}');
    expect(review.text).toContain('$\\frac{1}{2}$');
    expect(review.ok).toBe(true);
    expect(review.aiReviewed).toBe(false);
  });
});