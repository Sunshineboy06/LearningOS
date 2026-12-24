import { describe, expect, it } from 'vitest';
import { ARTIFACT_CONTINUE_PROMPT, analyzeArtifactOutput, artifactContinuePrompt, isArtifactRequest } from './artifact-review';
import type { IceToolStep } from './types';

const writeHtmL = (content: string): IceToolStep => ({
  id: 'w1',
  name: 'files.write',
  title: '写入',
  status: 'done',
  args: { path: '讲义.html', content },
  result: { ok: true, data: { path: '讲义.html', mode: 'create', totalChars: content.length } }
});

describe('artifact review document length and omissions', () => {
  it('reports a character target shortfall but ignores upper bounds like “以内”', () => {
    const short = analyzeArtifactOutput({ request: '写一份不少于 3000 字的讲义', reply: '这是一份很短的讲义。' });
    expect(short.targets.chars).toBe(3000);
    expect(short.missingChars).toBeGreaterThan(0);
    expect(short.missingHints.some((hint) => hint.includes('字数不足（目标 3000 字'))).toBe(true);

    const upper = analyzeArtifactOutput({ request: '写一份 1000 字以内的总结', reply: '简短内容。' });
    expect(upper.targets.chars).toBeUndefined();
    expect(upper.missingHints.some((hint) => hint.includes('字数不足'))).toBe(false);

    const long = analyzeArtifactOutput({ request: '写一份 100 字左右的说明', reply: '内容'.repeat(80) });
    expect(long.targets.chars).toBe(100);
    expect(long.missingChars).toBe(0);
    expect(long.missingHints).toEqual([]);
  });

  it('flags placeholder omissions such as 其余同理 and 不再赘述', () => {
    const review = analyzeArtifactOutput({
      request: '生成一份完整讲义',
      reply: '# 第一章\n1. 例题一\n其余同理，此处省略。\n## 第二章\n2. 例题二\n不再赘述。'
    });
    expect(review.omissions).toBe(3);
    expect(review.missingHints).toContain('疑似省略 3 处');
    const clean = analyzeArtifactOutput({ request: '生成一份完整讲义', reply: '# 第一章\n完整的正文与推导。' });
    expect(clean.omissions).toBe(0);
    expect(clean.missingHints).toEqual([]);
  });

  it('counts visible content and structure inside generated HTML documents', () => {
    const html = `<article class="lo-doc"><header class="lo-cover"><h1 class="lo-cover-title">第一章 极限</h1></header>
      <section class="lo-section"><h2>第二章 连续</h2><p>1. 求极限</p><p>2. 判断连续</p>
      <div class="lo-callout is-answer"><p>答案：0</p></div></section></article>`;
    const review = analyzeArtifactOutput({
      request: '生成一份2章的完整讲义，附答案',
      reply: '',
      steps: [writeHtmL(html)]
    });
    expect(review.sections).toBeGreaterThanOrEqual(2);
    expect(review.questions).toBeGreaterThanOrEqual(2);
    expect(review.hasAnswers).toBe(true);
    expect(review.missingHints).toEqual([]);
    // Tag names and attributes are not counted as essay length.
    expect(review.chars).toBeLessThan(html.replace(/\s+/g, '').length);
  });

  it('flags conversational residue so delivered documents stay standalone', () => {
    const review = analyzeArtifactOutput({
      request: '生成一份完整讲义',
      reply: '根据你刚刚发来的试卷整理如下：\n# 第一章\n正文。\n上一条消息里的第 2 题见下。\n如果你需要我可以继续补全。'
    });
    expect(review.dialogueResidue).toBeGreaterThanOrEqual(2);
    expect(review.missingHints.some((hint) => hint.includes('疑似对话残留') && hint.includes('独立可读'))).toBe(true);
    const clean = analyzeArtifactOutput({ request: '生成一份完整讲义', reply: '# 第一章\n本文档适用于高数上册期末复习。' });
    expect(clean.dialogueResidue).toBe(0);
    expect(clean.missingHints).toEqual([]);
    // Ordinary Q&A may naturally offer follow-up help and must not be flagged.
    const chat = analyzeArtifactOutput({ request: '这一步怎么算？', reply: '先通分，如果需要我可以继续展开。' });
    expect(chat.required).toBe(false);
    expect(chat.dialogueResidue).toBe(0);
  });

  it('asks the continuation turn to stay in the original format and close detected gaps', () => {
    const review = analyzeArtifactOutput({ request: '写一份不少于 3000 字的讲义', reply: '这是一份很短的讲义，其余同理。' });
    const prompt = artifactContinuePrompt(review);
    expect(prompt).toContain('原格式');
    expect(prompt).toContain('字数不足');
    expect(prompt).toContain('疑似省略');
    // The review stays visible after the user clicks 继续补全.
    expect(isArtifactRequest(ARTIFACT_CONTINUE_PROMPT)).toBe(true);
  });
});
