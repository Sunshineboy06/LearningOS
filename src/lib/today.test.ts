import { expect, it } from 'vitest';
import { seedCourses } from './study-fixture';
import { createLesson } from './lessons';
import { createExamPlan } from './exam-plans';
import { getTodayDigest } from './today';
import { saveLastLearningLocation } from './location';
import { createChatSession } from './chat';
import { createSpace } from './spaces';
import { createArticle } from './articles';

it('stays quiet when empty and switches on the local 14/21 day boundaries', async () => {
  await seedCourses('s');
  const digest = (day: number) => getTodayDigest(new Date(2026, 11, day));
  expect((await digest(1)).suggestion).toBeNull();
  const l = await createLesson({ spaceId: 's', status: 'pending' });
  saveLastLearningLocation({ route: '#/lessons/' + l.id, label:'课堂' });
  const s = await createChatSession({lessonId:l.id});
  const plan = await createExamPlan({title:'期末',date:'2026-12-25',spaceIds:['s']});
  expect((await digest(3)).upcomingExam).toBeNull();
  expect((await digest(4)).upcomingExam?.id).toBe(plan.id);
  expect((await digest(10)).suggestion?.mode).toBe('calm');
  expect((await digest(11)).suggestion).toMatchObject({ mode:'sprint',daysLeft:14,route:'/exam/' + plan.id });
  expect((await digest(25)).resume?.sessionId).toBe(s.id);
});

it('measures the digest with 50 articles and 20 courses', async () => {
  const courses = await Promise.all(Array.from({length:20}, (_,i) => createSpace({name:'课程' + i})));
  const articles = await Promise.all(Array.from({length:50}, (_,i) => createArticle({
    title:'文章' + i,kind:'pdf',spaceId:courses[i%20].id,blocks:[{type:'p',text:'正文'}]
  })));
  saveLastLearningLocation({ route:'#/reader/' + articles[0].id,articleId:articles[0].id,label:'阅读' });
  const times = [];
  for (let i = 0; i < 30; i++) {
    const start = performance.now();
    await getTodayDigest();
    times.push(performance.now() - start);
  }
  const first = times[0];
  times.sort((a,b) => a-b);
  console.log('今天摘要 ms', { first, median:times[14], p95:times[28], max:times[29] });
  expect(times[28]).toBeLessThan(50);
});