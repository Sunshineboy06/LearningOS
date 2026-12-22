import { describe, expect, it, vi } from 'vitest';
import './study-fixture';
import { seedCourses } from './study-fixture';
import { setAiSettings } from './ai';
import { createArticle, getArticle, listArticles, updateArticleMeta } from './articles';
import { db } from './db';
import { createExamPlan, generateExamSheet, getExamOutlineMaterial, listExamSheets, updateExamPlan } from './exam-plans';
import { confirmLessonNotes, createLesson } from './lessons';

const LOCAL_HEADINGS = [
  '## 一、范围与资料',
  '## 二、考点总览',
  '## 三、分章节考点',
  '## 四、重点概念与公式',
  '## 五、复习优先级',
  '## 六、自测清单'
];

function expectLocalFallbackLayout(markdown: string) {
  for (const heading of LOCAL_HEADINGS) expect(markdown).toContain(heading);
  expect(markdown.match(/^## /gm) ?? []).toHaveLength(6);
}

async function seedExam() {
  await seedCourses('course-1');
  const material = await createArticle({
    title: '高数讲义',
    kind: 'text',
    spaceId: 'course-1',
    sourceType: 'notes',
    blocks: [
      { type: 'h2', text: '第一章 极限的定义与性质' },
      { type: 'p', text: '极限的定义：当 x 趋近于 a 时 f(x) 趋近于 L。公式 $\\lim_{x\\to a} f(x)=L$。' },
      { type: 'h2', text: '第二章 导数与微分' },
      { type: 'p', text: '导数的定义是函数变化率的极限。' }
    ]
  });
  const lesson = await createLesson({ spaceId: 'course-1', articleIds: [material.id], title: '第一章 极限' });
  await confirmLessonNotes(lesson.id, '# 极限定义\n- **ε-δ 定义**：任意 ε 存在 δ\n- 极限的唯一性');
  const plan = await createExamPlan({
    title: '高数期末',
    date: '2099-01-10',
    spaceIds: ['course-1'],
    lessonIds: [lesson.id],
    scopeText: '第一章、第二章'
  });
  return { material, lesson, plan };
}

function jsonResponse(content: string, finishReason = 'stop'): Response {
  return new Response(JSON.stringify({
    choices: [{ message: { content }, finish_reason: finishReason }]
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

function sseResponse(chunks: string[], finishReason: string): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        const line = `data: ${JSON.stringify({ choices: [{ delta: { content: chunk } }] })}\n\n`;
        controller.enqueue(encoder.encode(line));
      }
      controller.enqueue(
        encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: finishReason }] })}\n\n`)
      );
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    }
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' }
  });
}

describe('outline generation, style reuse and course material', () => {
  it('renders the grounded local fallback template and auto-saves/updates one course material', async () => {
    const { plan } = await seedExam();
    const first = await generateExamSheet(plan.id, 'outline', { useAi: false });
    expect(first.origin).toBe('local');
    expectLocalFallbackLayout(first.markdown);
    expect(first.markdown).toContain('高数讲义');
    expect(first.markdown).toContain('第一章 极限的定义与性质');
    expect(first.markdown).toContain('导数与微分');
    expect(first.markdown).toContain('\\lim_{x\\to a} f(x)=L');
    expect(first.markdown).not.toContain('题型与分值分布');
    expect(first.markdown).not.toContain('常见题型');
    expect(first.markdown).not.toContain('常见分值');
    expect(first.sources.some((source) => source.type === 'article')).toBe(true);

    const material = await getExamOutlineMaterial(plan.id);
    expect(material).toBeDefined();
    expect(material).toMatchObject({
      title: '高数期末 · 考点梳理',
      kind: 'markdown',
      spaceId: 'course-1',
      sourceType: 'notes',
      rawMarkdown: first.markdown
    });
    expect((await listArticles({ spaceId: 'course-1' })).filter((a) => a.id === material!.id)).toHaveLength(1);
    expect((await getArticle(material!.id))?.blocks.length).toBeGreaterThan(0);

    await updateExamPlan(plan.id, { scopeText: '第一章到第三章' });
    const second = await generateExamSheet(plan.id, 'outline', { useAi: false });
    expectLocalFallbackLayout(second.markdown);
    expect(second.markdown).toContain('第一章到第三章');
    const updated = await getExamOutlineMaterial(plan.id);
    expect(updated?.id).toBe(material?.id);
    expect(updated?.rawMarkdown).toBe(second.markdown);
    const outlines = (await listArticles({ spaceId: 'course-1' }))
      .filter((a) => a.title === '高数期末 · 考点梳理');
    expect(outlines).toHaveLength(1);
  });

  it('works with uploaded reading materials only: no paper, no fabricated question types or scores', async () => {
    await seedCourses('reading-only');
    const article = await createArticle({
      title: '认知心理学阅读材料',
      kind: 'text',
      spaceId: 'reading-only',
      sourceType: 'textbook',
      blocks: [
        { type: 'h2', text: '第一章 记忆的基本过程' },
        { type: 'p', text: '记忆包括编码、存储和提取三个基本过程。编码是把信息转化为可存储形式的过程。' },
        { type: 'h2', text: '第二章 间隔与提取练习' },
        { type: 'p', text: '间隔练习让每次提取都需要付出努力，从而增强长期保持。' }
      ]
    });
    const plan = await createExamPlan({
      title: '认知心理学期末',
      date: '2099-01-12',
      spaceIds: ['reading-only'],
      scopeText: '整门课'
    });
    const sheet = await generateExamSheet(plan.id, 'outline', { useAi: false });
    expectLocalFallbackLayout(sheet.markdown);
    expect(sheet.markdown).toContain('《认知心理学阅读材料》');
    expect(sheet.markdown).toContain('记忆包括编码、存储和提取三个基本过程');
    expect(sheet.markdown).toContain('间隔练习让每次提取都需要付出努力');
    expect(sheet.markdown).not.toContain('题型与分值分布');
    expect(sheet.markdown).not.toContain('常见题型');
    expect(sheet.markdown).not.toContain('常见分值');
    expect(sheet.markdown).not.toContain('以试卷为准');
    expect(sheet.markdown).not.toContain('高频');
    expect(sheet.sources.some((source) => source.id === article.id)).toBe(true);
    const material = await getExamOutlineMaterial(plan.id);
    expect(material).toMatchObject({
      title: '认知心理学期末 · 考点梳理',
      spaceId: 'reading-only',
      kind: 'markdown'
    });
    // The auto-saved outline is excluded from the next scope collection.
    const regenerated = await generateExamSheet(plan.id, 'outline', { useAi: false });
    expect(regenerated.markdown).not.toContain('自动保存');
  });

  it('preserves manual edits and rolls back course material changes if version storage fails', async () => {
    const { plan } = await seedExam();
    const first = await generateExamSheet(plan.id, 'outline', { useAi: false });
    const original = (await getExamOutlineMaterial(plan.id))!;
    const failure = vi.spyOn(db.examSheets, 'add').mockRejectedValueOnce(new Error('模拟存储失败'));
    try {
      await updateExamPlan(plan.id, { scopeText: '新考纲' });
      await expect(generateExamSheet(plan.id, 'outline', { useAi: false })).rejects.toThrow('模拟存储失败');
    } finally { failure.mockRestore(); }
    expect((await getExamOutlineMaterial(plan.id))?.rawMarkdown).toBe(first.markdown);
    expect((await getArticle(original.id))?.blocks).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ text: expect.stringContaining('新考纲') })
    ]));
    await updateArticleMeta(original.id, { rawMarkdown: '手动补充', blocks: [{ type: 'p', text: '手动补充' }] });
    await generateExamSheet(plan.id, 'outline', { useAi: false });
    expect((await getExamOutlineMaterial(plan.id))?.id).not.toBe(original.id);
    expect((await getArticle(original.id))?.rawMarkdown).toBe('手动补充');
  });

  it('keeps the saved draft on cancellation, invalid base, model failure and concurrent scope edits', async () => {
    const { plan } = await seedExam();
    const original = await generateExamSheet(plan.id, 'outline', { useAi: false });
    const revision = { request: '改一下', brief: '压缩篇幅', planUpdatedAt: plan.updatedAt, baseId: original.id };
    setAiSettings({ baseUrl: 'https://example.test/v1', apiKey: 'test-key', model: 'test-model' });
    const revise = (signal?: AbortSignal) => generateExamSheet(plan.id, 'outline', { revision, signal });
    await expect(generateExamSheet(plan.id, 'outline', { revision: { ...revision, baseId: 'foreign' } }))
      .rejects.toThrow('不可用');
    const cancel = new AbortController();
    vi.stubGlobal('fetch', vi.fn(async () => {
      cancel.abort();
      return jsonResponse('取消的版本');
    }));
    await expect(revise(cancel.signal)).rejects.toThrow();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('error', { status: 400 })));
    await expect(revise()).rejects.toThrow();
    vi.stubGlobal('fetch', vi.fn(async () => {
      await updateExamPlan(plan.id, { scopeText: '第一章' });
      return jsonResponse('范围过期的版本');
    }));
    await expect(revise()).rejects.toThrow('考试已更新');
    expect(await listExamSheets(plan.id)).toHaveLength(1);
    expect((await getExamOutlineMaterial(plan.id))?.rawMarkdown).toBe(original.markdown);
  });

  it('lets every AI generation choose its own layout and never carries a previous or other subject outline forward', async () => {
    const { plan: planA } = await seedExam();
    setAiSettings({ baseUrl: 'https://example.test/v1', apiKey: 'test-key', model: 'test-model' });
    const freeA = '# 高数期末 · 自由版考点\n\n## 第一章 极限\n| 要点 | 说明 |\n| --- | --- |\n| 极限定义 | 来自高数讲义 |\n\n> 复习顺序：先看定义';
    const freeB = '```markdown\n# 线代期末·清单版\n\n1. 矩阵的秩\n2. 线性方程组\n```';
    const freeC = '# 高数期末·刷新后的另一种版式\n\n- 极限\n- 导数\n- 自测：复述定义';
    const freeD = '# 概率期末·沿用清单版\n\n## 随机变量\n- 分布函数';
    const responses = [freeA, freeB, freeC, freeD];
    const calls: Array<{ model: string; messages: Array<{ role: string; content: string }>; max_tokens: number }> = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)));
      return jsonResponse(responses[calls.length - 1] ?? freeD);
    }));

    // 1. First ever outline: free layout, no fixed template instructions.
    const sheetA = await generateExamSheet(planA.id, 'outline');
    expect(sheetA.origin).toBe('ai');
    expect(sheetA.markdown).toBe(freeA);
    expect(sheetA.markdown).not.toContain('一、范围与资料');
    const firstSystem = calls[0].messages[0].content;
    expect(firstSystem).toContain('自由选择');
    expect(firstSystem).toContain('不套固定模板');
    expect(firstSystem).toContain('不要推断题型');
    expect(firstSystem).toContain('排版与公式要求');
    expect(firstSystem).toContain('规范 LaTeX 排版');
    expect(firstSystem).toContain('行内公式用 $...$');
    expect(firstSystem).not.toContain('只输出中文');
    expect(firstSystem).not.toContain('不要用代码围栏');
    expect(firstSystem).not.toContain('使用 Markdown 多级标题');
    expect(firstSystem).not.toContain('必须严格保留下面六个二级标题');
    const firstInput = calls[0].messages[1].content;
    expect(firstInput).toContain('高数讲义');
    expect(firstInput).toContain('极限的定义');
    expect(firstInput).toContain('## 课堂笔记 · 第一章 极限');
    expect(firstInput).toContain('ε-δ 定义');
    expect(firstInput.indexOf('ε-δ 定义')).toBeLessThan(firstInput.indexOf('## 资料原文'));
    expect(firstInput).not.toContain('一、范围与资料');

    // 2. A new subject chooses its own layout: the first subject's outline is not a style reference.
    await seedCourses('course-2');
    await createArticle({
      title: '线代讲义',
      kind: 'text',
      spaceId: 'course-2',
      blocks: [{ type: 'p', text: '矩阵的秩与线性方程组。' }]
    });
    const planB = await createExamPlan({
      title: '线代期末',
      date: '2099-01-11',
      spaceIds: ['course-2'],
      scopeText: '矩阵'
    });
    const sheetB = await generateExamSheet(planB.id, 'outline');
    expect(sheetB.markdown).toBe(freeB.replace(/^```markdown\n|\n```$/g, ''));
    const secondSystem = calls[1].messages[0].content;
    expect(secondSystem).toContain('自由选择');
    expect(secondSystem).not.toContain('版式参考');
    expect(secondSystem).not.toContain('自由版考点');
    expect(secondSystem).not.toContain('只参考版式');

    // 3. Refreshing the same plan asks for a fresh layout without injecting the previous output.
    const refreshedA = await generateExamSheet(planA.id, 'outline');
    expect(refreshedA.markdown).toBe(freeC);
    const refreshSystem = calls[2].messages[0].content;
    expect(refreshSystem).toContain('重新梳理');
    expect(refreshSystem).toContain('自由选择');
    expect(refreshSystem).toContain('不套固定模板');
    expect(refreshSystem).toContain('不要照搬任何旧版');
    expect(refreshSystem).not.toContain('版式参考');
    expect(refreshSystem).not.toContain('自由版考点');
    expect(refreshSystem).not.toContain('换一种输出版式');
    expect(calls[2].messages[1].content).not.toContain('自由版考点');
    const planASheets = await listExamSheets(planA.id);
    expect(planASheets.map((sheet) => sheet.markdown)).toEqual(expect.arrayContaining([freeA, freeC]));
    expect((await getExamOutlineMaterial(planA.id))?.rawMarkdown).toBe(freeC);

    // 4. A refreshed outline is also not carried forward to the next new subject.
    await seedCourses('course-3');
    await createArticle({
      title: '概率讲义',
      kind: 'text',
      spaceId: 'course-3',
      blocks: [{ type: 'p', text: '随机变量的分布函数。' }]
    });
    const planC = await createExamPlan({
      title: '概率期末',
      date: '2099-01-13',
      spaceIds: ['course-3'],
      scopeText: '随机变量'
    });
    const sheetC = await generateExamSheet(planC.id, 'outline');
    expect(sheetC.markdown).toBe(freeD);
    const thirdSystem = calls[3].messages[0].content;
    expect(thirdSystem).toContain('自由选择');
    expect(thirdSystem).not.toContain('版式参考');
    expect(thirdSystem).not.toContain('刷新后的另一种版式');
    expect(thirdSystem).not.toContain('自由版考点');
  });

  it('does not feed the local fallback layout back as an AI style reference', async () => {
    const { plan } = await seedExam();
    await generateExamSheet(plan.id, 'outline', { useAi: false });
    await seedCourses('course-4');
    await createArticle({
      title: '光学讲义',
      kind: 'text',
      spaceId: 'course-4',
      blocks: [{ type: 'p', text: '光的折射与反射。' }]
    });
    const planNext = await createExamPlan({
      title: '光学期末',
      date: '2099-01-14',
      spaceIds: ['course-4'],
      scopeText: '光学'
    });
    setAiSettings({ baseUrl: 'https://example.test/v1', apiKey: 'test-key', model: 'test-model' });
    const calls: Array<{ messages: Array<{ role: string; content: string }> }> = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)));
      return jsonResponse('# 光学期末自由版\n\n## 折射\n- 来自光学讲义');
    }));
    const sheet = await generateExamSheet(planNext.id, 'outline');
    expect(sheet.origin).toBe('ai');
    const system = calls[0].messages[0].content;
    expect(system).toContain('自由选择');
    expect(system).not.toContain('版式参考');
    expect(system).not.toContain('一、范围与资料');
  });

  it('continues a length-truncated stream and preserves the model free-form output', async () => {
    const { plan } = await seedExam();
    setAiSettings({ baseUrl: 'https://example.test/v1', apiKey: 'test-key', model: 'test-model' });
    const firstPart = '# 高数期末·我的梳理\n\n## 第一部分 极限\n- 极限定义：当 x 趋近于 a 时 f(x) 趋近于 L';
    const rest = '\n\n### 易错提醒\n- 注意 ε 的任意性\n\n- [ ] 复述极限定义';
    const calls: Array<{ messages: Array<{ role: string; content: string }>; max_tokens: number }> = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      calls.push(body);
      return calls.length === 1 ? sseResponse([firstPart], 'length') : sseResponse([rest], 'stop');
    }));

    const sheet = await generateExamSheet(plan.id, 'outline');
    expect(sheet.origin).toBe('ai');
    expect(calls).toHaveLength(2);
    expect(calls[0].max_tokens).toBeGreaterThanOrEqual(8192);
    expect(calls[1].messages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ role: 'assistant', content: firstPart }),
        expect.objectContaining({ role: 'user', content: expect.stringContaining('从截断处直接继续') })
      ])
    );
    expect(sheet.markdown).toContain('我的梳理');
    expect(sheet.markdown).toContain('极限定义');
    expect(sheet.markdown).toContain('复述极限定义');
    expect(sheet.markdown).not.toContain('一、范围与资料');
    expect(sheet.markdown).not.toContain('## 二、考点总览');
    expect((await getExamOutlineMaterial(plan.id))?.rawMarkdown).toBe(sheet.markdown);
  });

  it('reviews garbled AI outline output and repairs it before saving', async () => {
    const { plan } = await seedExam();
    setAiSettings({ baseUrl: 'https://example.test/v1', apiKey: 'test-key', model: 'test-model' });
    const garbled = '# 高数期末\n\n## 第一章 极限\n- 考点 \uFFFD\uFFFD 乱码内容';
    const fixed = '# 高数期末\n\n## 第一章 极限\n- 极限定义与性质';
    const calls: Array<{ messages: Array<{ role: string; content: string }> }> = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)));
      return jsonResponse(calls.length === 1 ? garbled : fixed);
    }));

    const sheet = await generateExamSheet(plan.id, 'outline');
    expect(sheet.origin).toBe('ai');
    expect(calls).toHaveLength(2);
    expect(calls[1].messages[0].content).toContain('乱码');
    expect(sheet.markdown).toBe(fixed);
    expect(sheet.markdown).not.toContain('\uFFFD');
    expect((await getExamOutlineMaterial(plan.id))?.rawMarkdown).toBe(fixed);
  });

  it('repairs a garbled existing outline from a revision instruction and cleans garbled source input', async () => {
    const { plan, material } = await seedExam();
    setAiSettings({ baseUrl: 'https://example.test/v1', apiKey: 'test-key', model: 'test-model' });
    const original = '# 高数期末\n\n## 第一章 极限\n- 极限定义与性质';
    const calls: Array<{ messages: Array<{ role: string; content: string }> }> = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)));
      return jsonResponse(calls.length === 1 ? original : '# 高数期末\n\n## 第一章 极限\n- 极限定义与性质（修订）');
    }));
    const first = await generateExamSheet(plan.id, 'outline');
    expect(first.markdown).toBe(original);
    await db.articles.update(material.id, {
      blocks: [{ type: 'p', text: '资料里的乱码 \uFFFD\uFFFD 不应进入提示词' }]
    });
    const revised = await generateExamSheet(plan.id, 'outline', {
      revision: {
        brief: '修复排版乱码',
        request: '帮我修复排版乱码，重新排版',
        baseId: first.id,
        planUpdatedAt: plan.updatedAt
      }
    });
    expect(calls).toHaveLength(2);
    const revisionSystem = calls[1].messages[0].content;
    const revisionInput = calls[1].messages[1].content;
    expect(revisionSystem).toContain('修复排版或乱码');
    expect(revisionInput).toContain('编辑底稿');
    expect(revisionInput).toContain('修复排版乱码');
    expect(revisionInput).not.toContain('\uFFFD');
    expect(revised.markdown).toContain('修订');
    expect(revised.markdown).not.toContain('\uFFFD');
    expect(await listExamSheets(plan.id)).toHaveLength(2);
  });

  it('repairs locally repairable AI garble in one pass without a redundant review call', async () => {
    const { plan } = await seedExam();
    setAiSettings({ baseUrl: 'https://example.test/v1', apiKey: 'test-key', model: 'test-model' });
    const calls: unknown[] = [];
    // GBK bytes decoded as Latin-1: locally recoverable "文档标题".
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)));
      return jsonResponse('# 高数期末\n\n## 第一章\n- \u00ce\u00c4\u00b5\u00b5\u00b1\u00ea\u00cc\u00e2');
    }));
    const sheet = await generateExamSheet(plan.id, 'outline');
    expect(calls).toHaveLength(1);
    expect(sheet.origin).toBe('ai');
    expect(sheet.markdown).toContain('文档标题');
  });

  it('reviews broken LaTeX formulas in AI outlines before saving', async () => {
    const { plan } = await seedExam();
    setAiSettings({ baseUrl: 'https://example.test/v1', apiKey: 'test-key', model: 'test-model' });
    const calls: Array<{ messages: Array<{ role: string; content: string }> }> = [];
    vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
      calls.push(JSON.parse(String(init?.body)));
      return jsonResponse(calls.length === 1
        ? '# 高数期末\n\n- 公式 $\\badcommand{x}$ 写坏了'
        : '# 高数期末\n\n- 公式 $\\sqrt{x}$ 正常');
    }));

    const sheet = await generateExamSheet(plan.id, 'outline');
    expect(calls).toHaveLength(2);
    expect(calls[1].messages[0].content).toContain('审核');
    expect(sheet.origin).toBe('ai');
    expect(sheet.markdown).toContain('$\\sqrt{x}$');
    expect(sheet.markdown).not.toContain('\\badcommand');
  });

  it('reviews garbled AI output for other exam sheets before saving', async () => {
    const { plan } = await seedExam();
    setAiSettings({ baseUrl: 'https://example.test/v1', apiKey: 'test-key', model: 'test-model' });
    const calls: Array<{ messages: Array<{ role: string; content: string }> }> = [];
    vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
      calls.push(JSON.parse(String(init?.body)));
      return jsonResponse(calls.length === 1
        ? '## 考前一晚\n- 公式 \uFFFD\uFFFD 乱码'
        : '## 考前一晚\n- 公式 $\\lim_{x\\to a} f(x)=L$ 正常');
    }));

    const sheet = await generateExamSheet(plan.id, 'night_before');
    expect(calls).toHaveLength(2);
    expect(calls[1].messages[0].content).toContain('审核');
    expect(sheet.origin).toBe('ai');
    expect(sheet.markdown).toContain('$\\lim_{x\\to a} f(x)=L$');
    expect(sheet.markdown).not.toContain('\uFFFD');
    expect((calls[0].messages[0].content)).toContain('版式自由');
    expect(calls[0].messages[0].content).not.toContain('输出中文 Markdown 和 LaTeX');
  });

  it('falls back to the local outline when garbled AI output stays unrepairable', async () => {
    const { plan } = await seedExam();
    setAiSettings({ baseUrl: 'https://example.test/v1', apiKey: 'test-key', model: 'test-model' });
    const calls: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      calls.push(JSON.parse(String(init?.body)));
      return jsonResponse('# 高数期末\n\n## 第一章\n- \uFFFD\uFFFD\uFFFD');
    }));

    const sheet = await generateExamSheet(plan.id, 'outline');
    expect(calls).toHaveLength(2);
    expect(sheet.origin).toBe('local');
    expect(sheet.markdown).not.toContain('\uFFFD');
    expectLocalFallbackLayout(sheet.markdown);
  });

  it('keeps multi-course outline exam-only by default, syncs only to an explicit valid course, and never migrates or overwrites prior materials', async () => {
    await seedCourses('mc-calc', 'mc-analysis', 'mc-outside');
    await createArticle({
      title: '双科共享基础',
      kind: 'text',
      spaceId: 'mc-calc',
      blocks: [{ type: 'p', text: '高数核心：极限与导数。' }]
    });
    await createArticle({
      title: '数分讲义',
      kind: 'text',
      spaceId: 'mc-analysis',
      blocks: [{ type: 'p', text: '数学分析：ε-δ 定义。' }]
    });
    const plan = await createExamPlan({
      title: '高等数学与分析联考',
      date: '2099-03-10',
      spaceIds: ['mc-calc', 'mc-analysis'],
      scopeText: '极限与导数'
    });

    // 1. No targetSpaceId on multi-course exam -> saves ExamSheet only, zero writes to course materials.
    const examOnly = await generateExamSheet(plan.id, 'outline', { useAi: false });
    expect(examOnly.id).toBeTruthy();
    expect(await getExamOutlineMaterial(plan.id)).toBeUndefined();
    expect((await listArticles({ spaceId: 'mc-calc' })).filter((a) => a.title.includes('考点梳理'))).toHaveLength(0);
    expect((await listArticles({ spaceId: 'mc-analysis' })).filter((a) => a.title.includes('考点梳理'))).toHaveLength(0);

    // 2. Explicit invalid target (outside plan.spaceIds or archived/deleted) is rejected without falling back.
    await expect(
      generateExamSheet(plan.id, 'outline', { useAi: false, targetSpaceId: 'mc-outside' })
    ).rejects.toThrow('目标课程');
    await db.spaces.update('mc-outside', { status: 'archived' });
    await expect(
      generateExamSheet(plan.id, 'outline', { useAi: false, targetSpaceId: 'mc-outside' })
    ).rejects.toThrow('目标课程');

    // 3. Explicit valid targetSpaceId syncs cleanly to that chosen course.
    const syncedToAnalysis = await generateExamSheet(plan.id, 'outline', {
      useAi: false,
      targetSpaceId: 'mc-analysis'
    });
    const matAnalysis = await getExamOutlineMaterial(plan.id);
    expect(matAnalysis?.spaceId).toBe('mc-analysis');
    expect(matAnalysis?.rawMarkdown).toBe(syncedToAnalysis.markdown);
    expect((await listArticles({ spaceId: 'mc-calc' })).filter((a) => a.title.includes('考点梳理'))).toHaveLength(0);

    // 4. Subsequent exam-only generation preserves existing mapped course material intact without moving or overwriting.
    const laterExamOnly = await generateExamSheet(plan.id, 'outline', { useAi: false });
    expect(laterExamOnly.id).not.toBe(syncedToAnalysis.id);
    expect((await getExamOutlineMaterial(plan.id))?.id).toBe(matAnalysis!.id);
    expect((await getExamOutlineMaterial(plan.id))?.rawMarkdown).toBe(syncedToAnalysis.markdown);

    // 5. Targeting the other course creates a new material there without touching or deleting mc-analysis original.
    await updateArticleMeta(matAnalysis!.id, {
      rawMarkdown: '数分用户手改版',
      blocks: [{ type: 'p', text: '数分用户手改版' }]
    });
    const syncedToCalc = await generateExamSheet(plan.id, 'outline', {
      useAi: false,
      targetSpaceId: 'mc-calc'
    });
    const matCalc = await getExamOutlineMaterial(plan.id);
    expect(matCalc?.spaceId).toBe('mc-calc');
    expect(matCalc?.rawMarkdown).toBe(syncedToCalc.markdown);
    expect((await getArticle(matAnalysis!.id))?.rawMarkdown).toBe('数分用户手改版');

    // 6. Removing mapped target course from the exam invalidates getExamOutlineMaterial without deleting the article.
    await updateExamPlan(plan.id, { spaceIds: ['mc-calc', 'mc-analysis'] });
    await updateExamPlan(plan.id, { spaceIds: ['mc-analysis'] });
    expect(await getExamOutlineMaterial(plan.id)).toBeUndefined();
    expect((await getArticle(matCalc!.id))?.rawMarkdown).toBe(syncedToCalc.markdown);
  });
});
