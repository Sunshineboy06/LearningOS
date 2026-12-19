import { describe, expect, it, vi } from 'vitest';
import './study-fixture';
import { seedCourses } from './study-fixture';
import { setAiSettings } from './ai';
import { createArticle, getArticle, listArticles } from './articles';
import { createExamPlan, generateExamSheet, getExamOutlineMaterial, updateExamPlan } from './exam-plans';
import { confirmLessonNotes, createLesson } from './lessons';

const HEADINGS = [
  '## 一、考试概览',
  '## 二、考点总览',
  '## 三、分章节考点',
  '## 四、题型与分值分布',
  '## 五、复习优先级',
  '## 六、自测清单'
];

function expectFixedLayout(markdown: string) {
  for (const heading of HEADINGS) expect(markdown).toContain(heading);
  const top = markdown.match(/^## /gm) ?? [];
  expect(top).toHaveLength(6);
  let cursor = -1;
  for (const heading of HEADINGS) {
    const at = markdown.indexOf(heading);
    expect(at).toBeGreaterThan(cursor);
    cursor = at;
  }
}

async function seedExam() {
  await seedCourses('course-1');
  const material = await createArticle({
    title: '高数讲义',
    kind: 'text',
    spaceId: 'course-1',
    sourceType: 'notes',
    blocks: [{ type: 'p', text: '第一章 极限的定义与性质；第二章 导数与微分。' }]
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

describe('fixed-format outline and course material', () => {
  it('renders the same six-part local template and auto-saves/updates one course material', async () => {
    const { plan } = await seedExam();
    const first = await generateExamSheet(plan.id, 'outline', { useAi: false });
    expect(first.origin).toBe('local');
    expectFixedLayout(first.markdown);
    expect(first.markdown).toContain('高数讲义');
    expect(first.markdown).toContain('第一章 极限');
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
    expectFixedLayout(second.markdown);
    expect(second.markdown).toContain('第一章到第三章');
    const updated = await getExamOutlineMaterial(plan.id);
    expect(updated?.id).toBe(material?.id);
    expect(updated?.rawMarkdown).toBe(second.markdown);
    const outlines = (await listArticles({ spaceId: 'course-1' }))
      .filter((a) => a.title === '高数期末 · 考点梳理');
    expect(outlines).toHaveLength(1);
  });

  it('continues when the stream stops at finish_reason=length, then normalizes to the fixed layout', async () => {
    const { plan } = await seedExam();
    setAiSettings({ baseUrl: 'https://example.test/v1', apiKey: 'test-key', model: 'test-model' });
    const firstPart = [
      '# 高数期末 · 考点与题型梳理',
      '## 一、考试概览',
      '- **考试范围**：第一章、第二章',
      '- **关联课程**：course-1',
      '- **覆盖内容**：1 节课堂、1 份资料',
      '- **资料依据**：《高数讲义》',
      '- **重点提醒**：极限定义',
      '## 二、考点总览',
      '| 章节 | 核心考点 | 常见题型 | 重要程度 | 复习建议 |',
      '| --- | --- | --- | --- | --- |',
      '| 第一章 极限 | ε-δ 定义 | 概念辨析 | 高 | 先看定义 |'
    ].join('\n');
    const rest = [
      '## 三、分章节考点',
      '### 1. 第一章 极限',
      '- **核心考点**：ε-δ 定义与极限唯一性',
      '- **必须掌握**：能写出 ε-δ 定义并判断极限',
      '- **常见题型**：概念辨析 / 证明',
      '- **易错提醒**：注意 ε 的任意性',
      '## 四、题型与分值分布',
      '| 题型 | 考查内容 | 常见分值 | 答题要点 |',
      '| --- | --- | --- | --- |',
      '| 概念辨析 | 极限定义 | 以试卷为准 | 先写定义 |',
      '## 五、复习优先级',
      '1. **先攻克**：极限定义',
      '2. **再巩固**：极限性质',
      '3. **最后查漏补缺**：错题',
      '## 六、自测清单',
      '- [ ] 能解释 ε-δ 定义',
      '- [ ] 能证明极限唯一性'
    ].join('\n');
    const calls: Array<{ model: string; messages: Array<{ role: string; content: string }>; max_tokens: number }> = [];
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as {
        model: string;
        messages: Array<{ role: string; content: string }>;
        max_tokens: number;
      };
      calls.push(body);
      return calls.length === 1 ? sseResponse([firstPart], 'length') : sseResponse([rest], 'stop');
    });
    vi.stubGlobal('fetch', fetchMock);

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
    expectFixedLayout(sheet.markdown);
    expect(sheet.markdown).toContain('ε-δ 定义与极限唯一性');
    expect(sheet.markdown).toContain('能证明极限唯一性');
    expect(sheet.markdown).not.toContain('## 三、分章节考点##');
    expect((await getExamOutlineMaterial(plan.id))?.rawMarkdown).toBe(sheet.markdown);
  });

  it('drops unknown AI sections and fills missing fixed sections from the local draft', async () => {
    const { plan } = await seedExam();
    const requests = vi.fn(async () => new Response(JSON.stringify({
      choices: [{
        message: {
          content: '# 自拟标题\n开局废话\n## 附录\n不该保留\n## 一、考试概览\n- **考试范围**：AI 概览\n## 二、考点总览\n这里不是表格\n'
        },
        finish_reason: 'stop'
      }]
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    setAiSettings({ baseUrl: 'https://example.test/v1', apiKey: 'test-key', model: 'test-model' });
    vi.stubGlobal('fetch', requests);

    const sheet = await generateExamSheet(plan.id, 'outline');
    expect(sheet.origin).toBe('ai');
    expectFixedLayout(sheet.markdown);
    expect(sheet.markdown).toContain('AI 概览');
    expect(sheet.markdown).not.toContain('## 附录');
    expect(sheet.markdown).not.toContain('不该保留');
    // Invalid table and missing sections fall back to fixed local shapes.
    expect(sheet.markdown).toContain('| 章节 | 核心考点 | 常见题型 | 重要程度 | 复习建议 |');
    expect(sheet.markdown).toContain('能独立完成「第一章 极限」的典型题并说明依据');
  });
});
