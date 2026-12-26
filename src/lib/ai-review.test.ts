import { describe, expect, it, vi } from 'vitest';
import { AI_REVIEW_PROMPT, reviewGeneratedText, reviewRepairPrompt, reviewTextLocally } from './ai-review';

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

  it('flags invalid lo-diagram / lo-scene3d fences, repairs once through the model, and leaves valid diagrams alone', async () => {
    const broken = '正文\n\n```lo-diagram\n{"version":1,"type":"plot","elements":[{"kind":"point","x":"missingVar","y":0}]}\n```\n\n继续解释';
    const fixed = '正文\n\n```lo-diagram\n{"version":1,"type":"plot","elements":[{"kind":"point","x":0,"y":0}]}\n```\n\n继续解释';
    const issuesSeen: string[][] = [];
    const repair = vi.fn(async (_text: string, issues: string[]) => {
      issuesSeen.push(issues);
      return fixed;
    });
    const review = await reviewGeneratedText(broken, { repair });
    expect(repair).toHaveBeenCalledTimes(1);
    expect(issuesSeen[0]?.some((issue) => issue.includes('【图示校验】lo-diagram'))).toBe(true);
    expect(review.aiReviewed).toBe(true);
    expect(review.text).toBe(fixed);
    expect(review.issues.some((issue) => issue.includes('【图示校验】'))).toBe(false);

    const valid = '正文\n\n```lo-scene3d\n{"version":1,"elements":[{"kind":"point","at":[0,0,0]}]}\n```';
    const untouched = vi.fn(async () => '不应调用');
    const clean = await reviewGeneratedText(valid, { repair: untouched });
    expect(untouched).not.toHaveBeenCalled();
    expect(clean.aiReviewed).toBe(false);
    expect(clean.issues).toEqual([]);

    const unclosed = '前文\n```lo-scene3d\n{"version":1,"elements":[]';
    const unclosedRepair = vi.fn(async () => '前文\n```lo-scene3d\n{"version":1,"elements":[]}\n```');
    const unclosedReview = await reviewGeneratedText(unclosed, { repair: unclosedRepair });
    expect(unclosedRepair).toHaveBeenCalledTimes(1);
    expect(unclosedReview.issues).toEqual([]);
  });

  it('supports local-only review for structured outputs that must not receive prose from a repair model', () => {
    const review = reviewTextLocally('题干 $\\frac{1}{2}$ 与 \\frac{3}{4}');
    expect(review.text).toContain('$\\frac{1}{2}$');
    expect(review.ok).toBe(true);
    expect(review.aiReviewed).toBe(false);
  });

  it('turns an ASCII-only answer into a real lo-diagram when the turn explicitly required drawing', async () => {
    const ascii = '## 向量场\n\n```\n↑  ↑\n←  →\n```\n字符画示意';
    const fixed = '## 向量场\n\n```lo-diagram\n{"version":1,"type":"plot","view":{"xMin":-2,"xMax":2,"yMin":-2,"yMax":2},"elements":[{"kind":"vectorField","exprX":"-y","exprY":"x","cols":5,"rows":5}]}\n```\n箭头表示方向。';
    const issuesSeen: string[][] = [];
    const repair = vi.fn(async (_text: string, issues: string[]) => {
      issuesSeen.push(issues);
      return fixed;
    });
    const review = await reviewGeneratedText(ascii, { repair, requiredDiagram: {} });
    expect(repair).toHaveBeenCalledTimes(1);
    expect(issuesSeen[0]?.some((issue) => issue.includes('【图示校验】') && issue.includes('lo-diagram') && issue.includes('缺少可渲染'))).toBe(true);
    expect(review.aiReviewed).toBe(true);
    expect(review.text).toBe(fixed);
    expect(review.issues).toEqual([]);
    expect(reviewRepairPrompt(issuesSeen[0] ?? [])).toContain('坐标范围给元素留');
    expect(reviewRepairPrompt(['garbled-text'])).not.toContain('坐标范围给元素留');
  });

  it('requires the 3D engine for 3D requests and accepts an existing diagram without repair', async () => {
    const repair3d = vi.fn(async () => '正文\n```lo-scene3d\n{"version":1,"elements":[{"kind":"point","at":[0,0,0]}]}\n```');
    const review3d = await reviewGeneratedText('三维球面只用文字说明', { repair: repair3d, requiredDiagram: { is3D: true } });
    expect(repair3d).toHaveBeenCalledTimes(1);
    expect(review3d.text).toContain('```lo-scene3d');
    expect(review3d.issues).toEqual([]);

    const valid = '正文\n```lo-diagram\n{"version":1,"type":"plot","elements":[{"kind":"point","x":0,"y":0}]}\n```';
    const untouched = vi.fn(async () => '不应调用');
    const clean = await reviewGeneratedText(valid, { repair: untouched, requiredDiagram: {} });
    expect(untouched).not.toHaveBeenCalled();
    expect(clean.issues).toEqual([]);
  });

  it('repairs a single broken diagram fence locally in a long answer without sending the whole prose', async () => {
    const longProse = '这里是很长的数学推导正文，包含完整步骤。'.repeat(100);
    const badFence = '```lo-diagram\n{"version":1,"type":"plot","elements":[{"kind":"point","x":"missingVar","y":0}]}\n```';
    const goodFence = '```lo-diagram\n{"version":1,"type":"plot","elements":[{"kind":"point","x":0,"y":0}]}\n```';
    const full = `${longProse}\n\n${badFence}\n\n结尾总结。`;
    const repair = vi.fn(async (payload: string) => {
      expect(payload.length).toBeLessThan(300);
      expect(payload).toContain('missingVar');
      return goodFence;
    });
    const reviewed = await reviewGeneratedText(full, { repair });
    expect(repair).toHaveBeenCalledTimes(1);
    expect(reviewed.aiReviewed).toBe(true);
    expect(reviewed.text).toContain(longProse);
    expect(reviewed.text).toContain(goodFence);
    expect(reviewed.text).toContain('结尾总结。');
    expect(reviewed.issues).toEqual([]);
  });

  it('repairs a single broken diagram fence locally even with one non-fatal math warning', async () => {
    const longProse = '这里是很长的数学推导正文，包含完整步骤。'.repeat(100);
    const badFence = '```lo-diagram\n{"version":1,"type":"plot","elements":[{"kind":"point","x":"missingVar","y":0}]}\n```';
    const goodFence = '```lo-diagram\n{"version":1,"type":"plot","elements":[{"kind":"point","x":0,"y":0}]}\n```';
    const full = `${longProse}\n\n公式 $\\badcmd{x}$\n\n${badFence}\n\n结尾总结。`;
    const repair = vi.fn(async (payload: string) => {
      expect(payload.length).toBeLessThan(300);
      expect(payload).toContain('missingVar');
      return goodFence;
    });
    const reviewed = await reviewGeneratedText(full, { repair });
    expect(repair).toHaveBeenCalledTimes(1);
    expect(reviewed.aiReviewed).toBe(true);
    expect(reviewed.ok).toBe(true);
    expect(reviewed.text).toContain(longProse);
    expect(reviewed.text).toContain(goodFence);
    expect(reviewed.issues).toContain('unknown-command:\\badcmd');
    expect(reviewed.issues.some((issue) => issue.includes('【图示校验】'))).toBe(false);
  });

  it('accepts valid lo-visual interactive widgets for drawing requests and flags unsafe external URLs', async () => {
    const valid = '讲解：\n```lo-visual\n<!-- title: 驻波演示 -->\n<svg viewBox="0 0 400 200"><path d="M0 100 Q 100 20 200 100"/></svg>\n```';
    const untouched = vi.fn(async () => '不应调用');
    const clean = await reviewGeneratedText(valid, { repair: untouched, requiredDiagram: {} });
    expect(untouched).not.toHaveBeenCalled();
    expect(clean.issues).toEqual([]);

    const unsafe = '讲解：\n```lo-visual\n<svg><image href="https://evil.example/a.png"/></svg>\n```';
    const repair = vi.fn(async () => valid);
    const fixed = await reviewGeneratedText(unsafe, { repair, requiredDiagram: {} });
    expect(repair).toHaveBeenCalledTimes(1);
    expect(fixed.issues).toEqual([]);
  });
});