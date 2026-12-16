import { expect, it } from 'vitest';
import { mockAI, seedCourses } from './study-fixture';
import { db } from './db';
import { createInquiry, updateInquiry } from './inquiries';
import { insightReadiness, generateInsights, getGrowthStories } from './insights';

it('gates total and cross-course evidence independently, filters and deduplicates', async () => {
  await seedCourses('a', 'b');
  const ids = [];
  for (let i = 0; i < 11; i++) {
    const q = await createInquiry({ text: '第' + i + '个问题', spaceId: i < 9 ? 'a' : 'b', source: 'manual' });
    ids.push(q.id);
    await updateInquiry(q.id, { gapKind: 'fluency' });
  }
  expect((await insightReadiness()).ready).toBe(false);
  await expect(generateInsights()).rejects.toThrow('证据还不够');
  await db.lessonMarks.add({id:'mark', lessonId:'l', spaceId:'a',kind:'confused',text:'疑问', resolved:false,createdAt:1,updatedAt:1});
  expect((await insightReadiness()).ready).toBe(true);
  const item = { title: '计算不熟练', summary: '练习', gapKind: 'fluency', spaceIds:['bad'],
    evidenceIds: [ids[0],ids[1],ids[10],ids[0],'bad'] };
  mockAI([item, { ...item,title:'无效', evidenceIds:[ids[0],ids[1],'bad'] }]);
  expect(await generateInsights()).toEqual([]);
  await db.lessonMarks.update('mark',{spaceId:'b'});
  const [result] = await generateInsights();
  expect(result.evidence).toHaveLength(3);
  expect(result.spaceIds).toEqual(['a','b']);
  expect(await generateInsights()).toEqual([]);
});

it('derives real steps from subsequent questions and recovered mistakes', async () => {
  const q = await createInquiry({ text: '第一次', source: 'manual', lessonId: 'l' });
  await db.inquiries.update(q.id, {createdAt: 1});
  await createInquiry({ text: '再次', source: 'lesson', lessonId: 'l' });
  await updateInquiry(q.id, {status:'verified'});
  await db.wrongQuestions.add({id:'w',spaceId:'s',questionId:'q',status:'mastered', wrongCount:1,
    consecutiveCorrect:2, lastWrongAnswer:'a', createdAt:10, updatedAt:30,lastAttemptAt:30});
  const stories = await getGrowthStories();
  expect(stories).toHaveLength(2);
  expect(stories[0].steps[0].text).toBe('再次');
  expect(stories[1].after.at).toBe(30);
});