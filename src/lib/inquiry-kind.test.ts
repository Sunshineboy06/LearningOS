import { expect, it } from 'vitest';
import { mockAI, seedCourses } from './study-fixture';
import { db } from './db';
import { classifyInquiryKind } from './inquiry-kind';
import { createInquiry, listInquiries, updateInquiry, classifyInquiryGap } from './inquiries';
import { insightReadiness } from './insights';
import { createExamPlan, collectExamScope } from './exam-plans';
import { getTodayDigest } from './today';

it('distinguishes overview, requests and greetings from mastery questions', () => {
  for (const text of ['这门课主要学什么','概率论讲什么','微积分是什么课','有哪些章节','谢谢你！','你好','总结本页',
    '帮我概括一下','把这句翻译一下','润色作文','列出重点','请生成提纲','出几道题','给我出三道题',
    '画个图','帮我画一张示意图','这段在说什么？','这页讲了什么','挑几个生词讲讲','带我做第一题','随便问问']) {
    expect(classifyInquiryKind(text),text).toBe('general');
  }
  for (const text of ['怎么证明','为什么要用换元法','二阶导数是什么','怎么求极限','如何理解这个定义','这里不懂',
    '能解释一下吗','为什么翻译成这个词','矩阵的秩','生成函数是什么','我哪里错了','你好，这题怎么做','推导一下']) {
    expect(classifyInquiryKind(text),text).toBe('knowledge');
  }
});
it('reclassifies legacy starter prompts and backfills the excerpt they refer to', async () => {
  await seedCourses('s');
  await db.materialPages.put({ articleId: 'art', page: 2, text: '这一段讲的是导数的定义和几何意义。' });
  await db.inquiries.add({
    id: 'legacy', text: '这段在说什么', articleId: 'art', page: 2, source: 'reader',
    kind: 'knowledge', kindSource: 'rule', status: 'open', createdAt: 1, updatedAt: 1
  });
  const [row] = await listInquiries();
  expect(row).toMatchObject({ kind: 'general', kindSource: 'rule', excerpt: '这一段讲的是导数的定义和几何意义。' });
  const q = await createInquiry({ source: 'reader', text: '为什么这里取极限？', articleId: 'art', page: 2, excerpt: '这一段讲的是导数的定义和几何意义。' });
  expect(q.excerpt).toBe('这一段讲的是导数的定义和几何意义。');
});

it('keeps general questions in history but removes them from mastery evidence and revisits', async () => {
  await seedCourses('s');
  const p = await createExamPlan({title:'考试',date:'2030-01-01',spaceIds:['s']});
  const q = await createInquiry({source:'chat',text:'总结这章',spaceId:'s',examPlanId:p.id});
  expect(q).toMatchObject({kind:'general',kindSource:'rule'});
  await db.inquiries.update(q.id,{createdAt:Date.now()-2*86400000,gapKind:'fluency'});
  expect(await listInquiries()).toHaveLength(1);
  expect(await listInquiries({status:'open'})).toHaveLength(0);
  expect((await getTodayDigest()).revisit).toHaveLength(0);
  expect((await insightReadiness()).evidenceCount).toBe(0);
  expect((await collectExamScope(p.id)).inquiries).toHaveLength(0);
  const requests = mockAI({kind:'knowledge',gapKind:'fluency'});
  expect(await classifyInquiryGap(q.id)).toMatchObject({kind:'knowledge',kindSource:'ai'});
  expect(requests).toHaveLength(1);
  expect((await getTodayDigest()).revisit).toHaveLength(1);
  expect((await insightReadiness()).evidenceCount).toBe(1);
  expect((await collectExamScope(p.id)).inquiries).toHaveLength(1);
  await updateInquiry(q.id,{kind:'general'});
  expect(await classifyInquiryGap(q.id)).toMatchObject({kind:'general',kindSource:'user'});
});
