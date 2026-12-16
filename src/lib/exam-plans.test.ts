import { expect, it } from 'vitest';
import { mockAI } from './study-fixture';
import { createExamPlan, collectExamScope, generateExamSheet, getExamPlan, listExamPlans } from './exam-plans';
import { createLesson, confirmLessonNotes, createLessonMark } from './lessons';
import { createInquiry } from './inquiries';
import { createArticle } from './articles';
import { db } from './db';

it('respects scope and never auto-advances a plan', async () => {
  const doc = await createArticle({title:'课件',kind:'pdf',blocks:[{type:'p',text:'第一章'}]});
  const l = await createLesson({spaceId:'s',articleIds:[doc.id]});
  await createLesson({spaceId:'s'});
  await confirmLessonNotes(l.id,'定义 $x$');
  await createLessonMark({ lessonId:l.id, text:'符号',kind:'important' });
  const input = { title:'期末',spaceIds:['s'],date:'2099-01-01' };
  const plan = await createExamPlan({...input,lessonIds:[l.id]});
  const all = await createExamPlan({...input,date:'2001-01-01'});
  await createExamPlan({...input,date:'2002-01-01'});
  expect((await listExamPlans()).map(p => p.date)).toEqual(['2099-01-01','2002-01-01','2001-01-01']);
  expect((await collectExamScope(all.id)).lessons).toHaveLength(2);
  for (const spaceId of ['s','other']) await createInquiry({spaceId, source:'chat',text:'什么是极限', examPlanId:plan.id});
  const scope = await collectExamScope(plan.id);
  for (const rows of [scope.lessons,scope.notes,scope.marks,scope.materials,scope.inquiries]) expect(rows).toHaveLength(1);
  for (const kind of ['outline','night_before','morning','review_pdf'] as const) {
    const sheet = await generateExamSheet(plan.id,kind);
    expect(sheet.origin).toBe('local');
    expect(sheet.markdown).toContain(kind === 'night_before' ? '什么是极限' : kind === 'outline' ? '课件' : '定义 $x$');
    expect(sheet.sources.some(s => s.id === l.id)).toBe(true);
  }
  mockAI('复习提纲');
  expect((await generateExamSheet(plan.id,'outline')).origin).toBe('ai');
  expect((await getExamPlan(plan.id))?.stage).toBe('outline');
  expect((await db.aiUsageLogs.toArray())[0].feature).toBe('exam_prep');
});