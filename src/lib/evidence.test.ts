import { afterEach, expect, it, vi } from 'vitest';
import { setAiSettings } from './ai';
import { createArticle } from './articles';
import { createChatSession, sendChatMessageStream } from './chat-store';
import { db } from './db';
import { createExamPlan } from './exam-plans';
import { confirmLessonNotes, createLesson, updateLesson } from './lessons';
import { retrieveCompanionEvidence, splitParagraphs } from './evidence';
import { seedCourses } from './study-fixture';
import type { LessonAsset } from './types';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

let n = 0;
function asset(lessonId: string, spaceId: string, kind: LessonAsset['kind'], text: string, takenAt = 1): LessonAsset {
  n += 1;
  return {
    id: `asset-${n}`, lessonId, spaceId, kind, name: `${kind}-${n}`, mime: 'text/plain', size: text.length,
    sha256: `sha-${n}`, takenAt, text, processState: 'done', verified: false, createdAt: takenAt, updatedAt: takenAt
  };
}

it('splits notes into paragraph chunks, keeping short headings with what follows', () => {
  expect(splitParagraphs('# 标题\n\n正文第一段，讲条件概率的定义与乘法公式。\n\n\n第二段')).toEqual([
    '# 标题\n正文第一段，讲条件概率的定义与乘法公式。',
    '第二段'
  ]);
  expect(splitParagraphs('x'.repeat(1300))).toHaveLength(3);
});

it('finds evidence across lessons, boards and transcripts of the same course and favours the current lesson', async () => {
  await seedCourses('prob', 'other');
  const l1 = await createLesson({ spaceId: 'prob', title: '第一讲 古典概型' });
  const l2 = await createLesson({ spaceId: 'prob', title: '第二讲 条件概率' });
  const foreign = await createLesson({ spaceId: 'other', title: '别的课' });
  await confirmLessonNotes(l1.id, '# 古典概型\n\n贝叶斯公式在第一讲只是提了一句，下节课细讲。');
  await confirmLessonNotes(l2.id, '# 条件概率\n\n贝叶斯公式：P(A|B) = P(B|A)P(A)/P(B)，用全概率公式展开分母。');
  await confirmLessonNotes(foreign.id, '贝叶斯公式在别的课里也出现过。');
  await db.lessonAssets.bulkAdd([
    asset(l2.id, 'prob', 'board', '板书：贝叶斯公式推导，先写全概率公式', 5),
    asset(l2.id, 'prob', 'board', '第二张板书：独立性的定义', 9),
    asset(l2.id, 'prob', 'transcript', '老师说：贝叶斯公式考试一定会考，要会用全概率公式'),
    { ...asset(l2.id, 'prob', 'board', '已删除的板书：贝叶斯'), deletedAt: 3 }
  ]);

  const hits = await retrieveCompanionEvidence('贝叶斯公式怎么推导', { lessonId: l2.id });
  expect(hits.length).toBeGreaterThanOrEqual(3);
  expect(hits.every((h) => h.lessonId !== foreign.id)).toBe(true);
  expect(hits.some((h) => h.excerpt.includes('已删除'))).toBe(false);
  // The current lesson outranks the earlier lesson that only mentions the term.
  expect(hits[0].lessonId).toBe(l2.id);
  const board = hits.find((h) => h.source === 'board');
  expect(board).toMatchObject({ label: '第二讲 条件概率 · 板书 1', lessonId: l2.id });
  expect(board?.assetId).toBeDefined();
  expect(hits.find((h) => h.source === 'transcript')?.label).toBe('第二讲 条件概率 · 转写');
  expect(hits.find((h) => h.lessonId === l1.id)?.label).toBe('第一讲 古典概型 · 课堂笔记');

  // Nothing related in the course: no padding.
  expect(await retrieveCompanionEvidence('傅里叶变换的收敛性', { lessonId: l2.id })).toEqual([]);
});

it('includes linked materials with page labels and falls back to the open page only', async () => {
  await seedCourses('calc');
  const article = await createArticle({
    title: '高数讲义', spaceId: 'calc', kind: 'text',
    blocks: [{ type: 'p', text: 'Placeholder' }]
  });
  await db.materialPages.bulkPut([
    { articleId: article.id, page: 1, text: '第一章 极限的定义与 epsilon-delta 语言' },
    { articleId: article.id, page: 2, text: '第二章 导数：切线斜率与瞬时变化率' }
  ]);
  const lesson = await createLesson({ spaceId: 'calc', title: '第三讲 导数' });
  await updateLesson(lesson.id, { articleIds: [article.id] });

  const hits = await retrieveCompanionEvidence('导数的几何意义是切线斜率吗', { lessonId: lesson.id });
  expect(hits[0]).toMatchObject({ source: 'material', articleId: article.id, page: 2, label: '《高数讲义》第 2 页 · 第 1 段' });

  // No lexical match, but the student is looking at page 1: that page is the honest context.
  const fallback = await retrieveCompanionEvidence('这一段我看不懂', { lessonId: lesson.id, articleId: article.id, page: 1 });
  expect(fallback).toHaveLength(1);
  expect(fallback[0]).toMatchObject({ articleId: article.id, page: 1 });
});

it('loads linked course materials with bounded concurrency while loading every article', async () => {
  await seedCourses('calc');
  const articles = [];
  for (let i = 0; i < 8; i++) {
    articles.push(await createArticle({
      title: `讲义 ${i}`, spaceId: 'calc', kind: 'text',
      blocks: [{ type: 'p', text: `Placeholder ${i}` }]
    }));
  }
  const lesson = await createLesson({ spaceId: 'calc', title: '第三讲 导数' });
  await updateLesson(lesson.id, { articleIds: articles.map((article) => article.id) });

  let inFlight = 0;
  let maxInFlight = 0;
  const loaded: string[] = [];
  vi.spyOn(db.materialPages, 'where').mockImplementation((() => ({
    equals: (articleId: string) => ({
      toArray: async () => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 15));
        inFlight -= 1;
        loaded.push(articleId);
        return [{ articleId, page: 1, text: `导数与切线斜率 ${articleId}` }];
      }
    })
  })) as unknown as typeof db.materialPages.where);

  const hits = await retrieveCompanionEvidence('导数的几何意义是切线斜率吗', { lessonId: lesson.id });
  expect(loaded.sort()).toEqual(articles.map((article) => article.id).sort());
  expect(maxInFlight).toBeGreaterThan(1);
  expect(maxInFlight).toBeLessThanOrEqual(4);
  expect(hits.length).toBeGreaterThan(0);
});

it('keeps exam evidence inside the exam scope and names the course when several are in scope', async () => {
  await seedCourses('ma', 'mb');
  const inA = await createLesson({ spaceId: 'ma', title: '第一讲' });
  const outA = await createLesson({ spaceId: 'ma', title: '第九讲' });
  const inB = await createLesson({ spaceId: 'mb', title: '第一讲' });
  await confirmLessonNotes(inA.id, '拉格朗日中值定理的条件：闭区间连续、开区间可导。');
  await confirmLessonNotes(outA.id, '拉格朗日乘数法（不在考试范围）。');
  await confirmLessonNotes(inB.id, '拉格朗日插值多项式。');
  const plan = await createExamPlan({ title: '期中', spaceIds: ['ma', 'mb'], date: '2099-01-01', lessonIds: [inA.id, inB.id] });

  const hits = await retrieveCompanionEvidence('拉格朗日', { examPlanId: plan.id });
  const lessons = hits.map((h) => h.lessonId);
  expect(lessons).toContain(inA.id);
  expect(lessons).toContain(inB.id);
  expect(lessons).not.toContain(outA.id);
  expect(hits.find((h) => h.lessonId === inA.id)?.label).toBe('ma · 第一讲 · 课堂笔记');
});

it('sends course evidence to the AI from a lesson conversation and stores the citations', async () => {
  await seedCourses('stat');
  const lesson = await createLesson({ spaceId: 'stat', title: '第四讲 大数定律' });
  await confirmLessonNotes(lesson.id, '切比雪夫不等式给出了偏离期望的概率上界。');
  setAiSettings({ baseUrl: 'https://example.test/v1', apiKey: 'k', model: 'm' });
  const bodies: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    bodies.push(String(init.body));
    const line = `data: ${JSON.stringify({ choices: [{ delta: { content: '见 [1]。' } }] })}\n\ndata: [DONE]\n\n`;
    return new Response(new TextEncoder().encode(line), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  }));

  const session = await createChatSession({ spaceId: 'stat', lessonId: lesson.id, sourceMode: 'chat' });
  const reply = await sendChatMessageStream({
    sessionId: session.id, lessonId: lesson.id, content: '切比雪夫不等式是干什么的', sourceMode: 'chat',
    context: { spaceId: 'stat', lessonId: lesson.id }
  });
  expect(reply.citations?.[0]).toMatchObject({ source: 'lesson_notes', lessonId: lesson.id, label: '第四讲 大数定律 · 课堂笔记' });
  expect(bodies[0]).toContain('[1] (第四讲 大数定律 · 课堂笔记)');
  expect(bodies[0]).toContain('必须用 [1]、[2] 标注');

  const none = await sendChatMessageStream({
    sessionId: session.id, lessonId: lesson.id, content: '量子纠缠是什么', sourceMode: 'chat',
    context: { spaceId: 'stat', lessonId: lesson.id }
  });
  expect(none.citations).toBeUndefined();
  expect(bodies[1]).toContain('没有检索到与问题直接相关的内容');
});
