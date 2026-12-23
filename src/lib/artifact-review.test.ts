import { describe, expect, it } from 'vitest';
import type { IceToolStep } from './types';
import {
  ARTIFACT_CONTINUE_PROMPT,
  analyzeArtifactOutput,
  artifactContinuePrompt,
  artifactWorkspacePaths,
  collectWrittenFileTexts,
  isFlashModel
} from './artifact-review';

function step(name: string, data: Record<string, unknown>, args: Record<string, unknown> = {}, id = `${name}-${Math.random()}`): IceToolStep {
  return {
    id,
    name,
    title: name,
    status: 'done',
    ...(Object.keys(args).length ? { args } : {}),
    result: { ok: true, data }
  };
}

const compact = (text: string) => text.replace(/\s+/g, '').length;
const chinese = (text: string) => text.match(/[\u3400-\u4DBF\u4E00-\u9FFF]/g)?.length ?? 0;

describe('artifact review detection', () => {
  it('marks ordinary Q&A and plain save actions as not required', () => {
    expect(analyzeArtifactOutput({ request: '这两个概念有什么区别？', reply: '它们不一样。' }).required).toBe(false);
    expect(analyzeArtifactOutput({ request: '把刚才那段保存到笔记', reply: '已保存。' }).required).toBe(false);
    expect(analyzeArtifactOutput({ request: '把这份讲义存成笔记', reply: '已保存。' }).required).toBe(false);
    expect(analyzeArtifactOutput({ request: '整理一下', reply: '好的。' }).required).toBe(false);
    expect(analyzeArtifactOutput({ request: '', reply: '' }).required).toBe(false);
  });

  it('accepts lecture notes and mock exam requests', () => {
    expect(analyzeArtifactOutput({ request: '读取第四次测试并生成完整讲义和模拟题', reply: '如下' }).required).toBe(true);
    expect(analyzeArtifactOutput({ request: '出一份10道题的模拟试卷，附参考答案', reply: '如下' }).required).toBe(true);
    expect(analyzeArtifactOutput({ request: '帮我整理一份复习总结', reply: '如下' }).required).toBe(true);
  });
});

describe('artifact review counting rules', () => {
  it('counts non-whitespace chars, Chinese chars, sections, questions and answers from reply + file', () => {
    const reply = '已生成讲义。';
    const file = [
      '# 第一章 极限',
      '',
      '极限的定义。',
      '',
      '1. 求极限',
      '求 $\\lim_{x\\to0} x$',
      '',
      '答案：0',
      '',
      '# 第二章 连续',
      '',
      '连续的定义。',
      '',
      '（1）第一小问',
      '（2）第二小问'
    ].join('\n');
    const review = analyzeArtifactOutput({
      request: '生成一份完整讲义，共2章，带答案',
      reply,
      steps: [step('files.write', { path: '讲义.md', mode: 'create', totalChars: file.length }, { path: '讲义.md', content: file })]
    });

    // Fixed rule: non-whitespace characters across reply + the single written file.
    expect(review.chars).toBe(compact(reply) + compact(file));
    expect(review.replyChars).toBe(compact(reply));
    expect(review.fileChars).toBe(compact(file));
    expect(review.chineseChars).toBe(chinese(reply) + chinese(file));
    expect(review.chineseChars).toBe(39);
    expect(review.sections).toBe(2);
    // Lines: "1. 求极限", "（1）", "（2）"; "答案：0" is an inline answer, not a question.
    expect(review.questions).toBe(3);
    expect(review.hasAnswers).toBe(true);
    expect(review.targets.chapters).toBe(2);
    expect(review.targets.questions).toBeUndefined();
    expect(review.missingHints).toEqual([]);
  });

  it('does not count ordinary prose, code fences, duplicate headings or sub-point text as sections', () => {
    const text = [
      '## 第一章 极限',
      '第一章介绍了极限的直观意义。',
      '## 第二章 连续',
      '### 连续的定义',
      '```md',
      '# 不是标题',
      '```',
      '## 第一章 极限'
    ].join('\n');
    const review = analyzeArtifactOutput({ request: '整理一份讲义', reply: text });
    // Headings: 第一章, 第二章, 连续的定义. The prose sentence, fenced line and duplicate heading do not add.
    expect(review.sections).toBe(3);
    expect(review.hasAnswers).toBe(false);
  });

  it('counts line-leading question patterns and skips numbered answers in an answer block', () => {
    const text = [
      '一、选择题',
      '1. 第一题',
      '2、第二题',
      '二、填空与解答',
      '3. 第三题',
      '（1）小问一',
      '第4题 计算题',
      '例1 证明题',
      '',
      '## 参考答案',
      '1. A',
      '2. B',
      '3. C',
      '4. D',
      '（1）略'
    ].join('\n');
    const review = analyzeArtifactOutput({ request: '出4道模拟题，附答案', reply: text });
    expect(review.questions).toBe(6);
    expect(review.hasAnswers).toBe(true);
    expect(review.missing.questions).toBe(0);
  });

  it('counts markdown question headings like 第 1 题 and 题目 1 while ignoring generic numbered headings', () => {
    const text = [
      '# 模拟题（10 题，含详细答案与解析）',
      '## 第 1 题',
      '题干一',
      '**答案**：略',
      '## 第 2 题',
      '题干二',
      '## 题目 3',
      '题干三',
      '## 1. 普通小节',
      '不是题号'
    ].join('\n');
    const review = analyzeArtifactOutput({ request: '出3道模拟题，附答案', reply: text });
    expect(review.questions).toBe(3);
    expect(review.missing.questions).toBe(0);
  });

  it('does not treat decimals or question types without answer markers as answers', () => {
    const plain = analyzeArtifactOutput({
      request: '出一套练习题',
      reply: '1. 求值\n2. 讨论\n三、解答题\n3. 证明'
    });
    expect(plain.hasAnswers).toBe(false);
    expect(plain.questions).toBe(3);
    expect(plain.missing.answers).toBe(true);
    expect(plain.missingHints).toContain('未检测到答案/解析');
    // 1.5 is a decimal, not a question number.
    const decimal = analyzeArtifactOutput({ request: '整理讲义', reply: '1.5 倍长度\n2. 下一个' });
    expect(decimal.questions).toBe(1);
  });
});

describe('artifact append merging and deduplication', () => {
  it('merges repeated append writes to one path instead of only counting the last chunk', () => {
    const first = '# 第一章 极限\n1. 题一\n';
    const second = '# 第二章 连续\n2. 题二\n';
    const merged = first + second;
    const steps = [
      step('files.write', { path: '高数/讲义.md', mode: 'create', chars: compact(first), totalChars: compact(first) }, { path: '高数/讲义.md', content: first }, 'w1'),
      step('files.write', { path: '高数/讲义.md', mode: 'append', chars: compact(second), totalChars: compact(merged) }, { path: '高数/讲义.md', mode: 'append', content: second }, 'w2')
    ];
    expect(collectWrittenFileTexts(steps).get('高数/讲义.md')).toBe(merged);
    expect(artifactWorkspacePaths(steps)).toEqual(['高数/讲义.md']);

    const review = analyzeArtifactOutput({ request: '生成一份讲义', reply: '', steps });
    expect(review.files).toHaveLength(1);
    expect(review.files[0]).toMatchObject({ kind: 'file', path: '高数/讲义.md', chars: compact(merged), mode: 'append' });
    expect(review.sections).toBe(2);
    expect(review.questions).toBe(2);
    expect(review.chars).toBe(compact(merged));
    expect(review.chars).toBeLessThan(compact(first) + compact(second) + compact(merged));
  });

  it('prefers actual workspace file text over step arguments and avoids duplicated reply/file text', () => {
    const actual = '# 第一章 极限\n1. 题干一\n# 第二章 连续\n2. 题干二\n';
    const truncatedArgs = '# 第一章 极限\n1. 题干一';
    const steps = [
      step('files.write', { path: '讲义.md', mode: 'create', totalChars: actual.length }, { path: '讲义.md', content: truncatedArgs })
    ];
    const withFile = analyzeArtifactOutput({
      request: '生成讲义',
      reply: '已完成。',
      steps,
      fileTexts: { '讲义.md': actual }
    });
    expect(withFile.sections).toBe(2);
    expect(withFile.questions).toBe(2);
    expect(withFile.chars).toBe(compact('已完成。') + compact(actual));

    // Reply that republishes the full file must not double count the same content.
    const echoed = analyzeArtifactOutput({
      request: '生成讲义',
      reply: actual,
      steps,
      fileTexts: { '讲义.md': actual }
    });
    expect(echoed.chars).toBe(compact(actual));
    expect(echoed.sections).toBe(2);
    expect(echoed.questions).toBe(2);

    // Identical files under two paths count once.
    const duplicated = analyzeArtifactOutput({
      request: '生成讲义',
      reply: '',
      steps,
      fileTexts: { '讲义.md': actual, 'copy.md': actual }
    });
    expect(duplicated.chars).toBe(compact(actual));
  });
});

describe('artifact file and PDF entries', () => {
  it('extracts workspace files, PDF links and library articles from successful steps only', () => {
    const steps: IceToolStep[] = [
      step('files.write', { path: '讲义.md', mode: 'create', totalChars: 120 }, { path: '讲义.md' }),
      step('files.write', { path: '讲义.md', mode: 'append', totalChars: 180 }, { path: '讲义.md', mode: 'append' }),
      step('files.export_pdf', { path: '讲义.pdf', title: '高数讲义', size: 2048, articleId: 'art-1', url: '#/read/art-1', spaceId: 'sp1' }),
      step('files.export_pdf', { path: '无链接.pdf', title: '无资料库链接', size: 512 }),
      step('library.save_markdown', { id: 'art-2', title: '模拟题', url: '#/read/art-2', spaceId: 'sp2' }),
      step('library.import', { id: 'art-3', title: '导入资料' }),
      step('study.save', { savedTo: 'library', id: 'art-5', title: '保存资料', url: '#/read/art-5', spaceId: 'sp3' }),
      step('notes.create', { id: 'note-1', title: '课堂笔记' }),
      // Failed steps and javascript URLs are ignored.
      {
        id: 'fail',
        name: 'files.write',
        title: '写入',
        status: 'error',
        result: { ok: false, code: 'denied', message: '不允许', recoverable: true, suggestions: [] }
      },
      step('library.save_markdown', { id: 'art-4', title: '可疑', url: 'javascript:alert(1)' })
    ];
    const review = analyzeArtifactOutput({ request: '生成讲义并导出 PDF', reply: '', steps });
    const file = review.files.find((item) => item.kind === 'file');
    expect(file).toMatchObject({ kind: 'file', path: '讲义.md', chars: 180 });
    expect(review.files.filter((item) => item.path === '讲义.md')).toHaveLength(1);
    expect(review.files.find((item) => item.path === '讲义.pdf')).toMatchObject({
      kind: 'pdf', url: '#/read/art-1', articleId: 'art-1', size: 2048, spaceId: 'sp1'
    });
    expect(review.files.find((item) => item.path === '无链接.pdf')).toMatchObject({ kind: 'pdf' });
    expect(review.files.find((item) => item.path === '无链接.pdf')?.url).toBeUndefined();
    expect(review.files.find((item) => item.id === 'art-2')).toMatchObject({
      kind: 'article', url: '#/read/art-2', spaceId: 'sp2'
    });
    expect(review.files.find((item) => item.id === 'art-3')).toMatchObject({
      kind: 'article', url: '#/read/art-3'
    });
    expect(review.files.find((item) => item.id === 'art-5')).toMatchObject({
      kind: 'article', url: '#/read/art-5', spaceId: 'sp3'
    });
    expect(review.files.find((item) => item.kind === 'note')).toMatchObject({
      kind: 'note', url: '#/footprints?tab=notes&note=note-1'
    });
    expect(review.files.find((item) => item.id === 'art-4')?.url).toBe('#/read/art-4');
    expect(review.files.some((item) => item.url?.startsWith('javascript:'))).toBe(false);
    expect(review.files.filter((item) => item.path === '讲义.md').length).toBe(1);
  });
});

describe('artifact requested counts and missing hints', () => {
  it('reports missing questions and chapters when explicit targets are parsed', () => {
    const sixQuestions = ['1. 一', '2. 二', '3. 三', '4. 四', '5. 五', '6. 六', '', '参考答案', '1. A'].join('\n');
    const q = analyzeArtifactOutput({ request: '帮我出10道模拟题，附参考答案', reply: sixQuestions });
    expect(q.targets).toMatchObject({ questions: 10, answers: true });
    expect(q.questions).toBe(6);
    expect(q.missing.questions).toBe(4);
    expect(q.missing.answers).toBe(false);
    expect(q.missingHints).toContain('缺 4 题');

    const chapters = analyzeArtifactOutput({
      request: '写一份5章的复习资料',
      reply: '# 第一章\n内容\n# 第二章\n内容'
    });
    expect(chapters.targets).toMatchObject({ chapters: 5 });
    expect(chapters.missing.chapters).toBe(3);
    expect(chapters.missingHints).toContain('缺 3 章');
  });

  it('parses typed question targets, Chinese numerals and totals without counting references', () => {
    const typed = analyzeArtifactOutput({
      request: '出5道选择题和5道填空题',
      reply: ['1. a', '2. b', '3. c', '4. d', '5. e', '（1）f', '（2）g'].join('\n')
    });
    expect(typed.targets.questions).toBe(10);
    expect(typed.missing.questions).toBe(3);

    const withTotal = analyzeArtifactOutput({
      request: '共10道题，其中5道选择题',
      reply: ['1. a', '2. b'].join('\n')
    });
    expect(withTotal.targets.questions).toBe(10);
    expect(withTotal.missing.questions).toBe(8);

    const chinese = analyzeArtifactOutput({ request: '写五章讲义', reply: '# 第一章\n# 第二章' });
    expect(chinese.targets.chapters).toBe(5);
    expect(chinese.missing.chapters).toBe(3);

    const referenceOnly = analyzeArtifactOutput({ request: '生成讲义，重点写第3章和第5题', reply: '# 第一章\n内容' });
    expect(referenceOnly.targets).toMatchObject({ answers: false });
    expect(referenceOnly.targets.questions).toBeUndefined();
    expect(referenceOnly.targets.chapters).toBeUndefined();
    expect(referenceOnly.missing.chapters).toBe(0);
    expect(referenceOnly.missing.questions).toBe(0);
  });

  it('does not fabricate a missing count when the request parses no reliable target', () => {
    const review = analyzeArtifactOutput({
      request: '把这一章整理成完整讲义',
      reply: '# 极限\n1. 定义\n2. 性质'
    });
    expect(review.missing.questions).toBe(0);
    expect(review.missing.chapters).toBe(0);
    expect(review.missingHints).toEqual([]);
  });
});

describe('artifact review edge cases and helpers', () => {
  it('handles empty or malformed inputs without throwing', () => {
    const empty = analyzeArtifactOutput({ request: '', reply: '', steps: undefined });
    expect(empty).toMatchObject({
      required: false, chars: 0, chineseChars: 0, sections: 0, questions: 0, hasAnswers: false, files: [], missingHints: []
    });
    const malformed = analyzeArtifactOutput({
      request: '生成讲义',
      reply: '# 第一章',
      steps: [null as unknown as IceToolStep, {} as unknown as IceToolStep, { name: 'files.write' } as IceToolStep]
    });
    expect(malformed.required).toBe(true);
    expect(malformed.sections).toBe(1);
    expect(artifactWorkspacePaths(null)).toEqual([]);
    expect(artifactWorkspacePaths([null as unknown as IceToolStep])).toEqual([]);
    expect(artifactContinuePrompt(null)).toBe(ARTIFACT_CONTINUE_PROMPT);
  });

  it('detects flash model names case-insensitively and builds a fill-missing continue prompt', () => {
    expect(isFlashModel('gemini-2.5-flash')).toBe(true);
    expect(isFlashModel('Flash-Lite')).toBe(true);
    expect(isFlashModel('deepseek-chat')).toBe(false);
    expect(isFlashModel(undefined)).toBe(false);

    const review = analyzeArtifactOutput({
      request: '出10道模拟题',
      reply: '1. a\n2. b',
      model: 'gemini-2.5-FLASH'
    });
    expect(review.flashModel).toBe(true);
    expect(analyzeArtifactOutput({ request: '出10道模拟题', reply: '1. a', model: 'gpt-4o' }).flashModel).toBe(false);
    expect(analyzeArtifactOutput({ request: '出10道模拟题', reply: '1. a' }).flashModel).toBe(false);

    const prompt = artifactContinuePrompt(review);
    expect(prompt).toContain('补齐');
    expect(prompt).toContain('覆盖清单');
    expect(prompt).toContain('已有文件');
    expect(prompt).toContain('答案');
    expect(prompt).toContain('缺 8 题');
  });
});