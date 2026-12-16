import { expect, it, vi } from 'vitest';
import { mockAI, seedCourses } from './study-fixture';
import { db } from './db';
import { createExamPlan, onExamPlansChanged } from './exam-plans';
import { createLesson, confirmLessonNotes } from './lessons';
import { createKnowledgePoint } from './knowledge';
import { createInquiry } from './inquiries';
import { createNote } from './notes';
import { setModelTiers } from './model-tiers';
import {
  onExamsChanged, saveExamDraft, startMockExam, submitDiagnosticAnswer, submitMockExam, submitQuestionAttempt
} from './exams';
import {
  assembleExamMock, generateExamQuestions, getExamDrillQueue, getExamPracticeOverview, startExamDiagnostic,
  type ScopedQuestion
} from './exam-practice';

const planInput = { title: '联合期末', spaceIds: ['a', 'b'], date: '2099-01-01' };
async function setup() {
  await seedCourses('a', 'b', 'c');
  const a = await createLesson({ spaceId: 'a', title: '第一讲' });
  const b = await createLesson({ spaceId: 'b', title: '另一门课' });
  const outside = await createLesson({ spaceId: 'a', title: '第七讲' });
  const ka = await createKnowledgePoint({ spaceId: 'a', name: '极限' });
  const kb = await createKnowledgePoint({ spaceId: 'b', name: '导数' });
  const plan = await createExamPlan({ ...planInput, lessonIds: [a.id, b.id], knowledgePointIds: [ka.id] });
  return { a, b, outside, ka, kb, id: plan.id };
}

function question(id: string, spaceId: string, lessonId?: string, knowledgePointId?: string): ScopedQuestion {
  return { id, spaceId, lessonId, knowledgePointId, type: 'fill_blank', prompt: id, answer: '1',
    difficulty: 3, createdAt: 1, updatedAt: 1 };
}

it('applies course, lesson, point, unassigned and deletion rules without stale-scope widening', async () => {
  const { a, b, outside, ka, id } = await setup();
  const all = await createExamPlan(planInput);
  await db.questionBank.bulkAdd([
    question('a', 'a', a.id), question('b', 'b', b.id), question('c', 'c'),
    question('far', 'a', outside.id), question('kp', 'a', outside.id, ka.id),
    question('manual', 'a', undefined, ka.id), question('bad-space', 'a', b.id),
    { ...question('deleted', 'a', a.id), deletedAt: 3 }
  ]);
  expect(await getExamPracticeOverview(id)).toMatchObject({ questionCount: 3, unassignedCount: 1 });
  expect((await getExamPracticeOverview(id, { includeUnassigned: true })).questionCount).toBe(4);
  expect(await getExamPracticeOverview(all.id)).toMatchObject({ questionCount: 5, unassignedCount: 0 });
  await db.knowledgePoints.update(ka.id, { deletedAt: 1 });
  await db.spaces.update('b', { deletedAt: 2 });
  await db.lessons.update(a.id, { deletedAt: 3 });
  expect(await getExamPracticeOverview(id)).toMatchObject({ questionCount: 0, unassignedCount: 1, byLesson: [] });
  await expect(startExamDiagnostic(id)).rejects.toThrow(/出题.*导入/);
  await expect(assembleExamMock(id)).rejects.toThrow(/出题.*导入/);
  await db.examPlans.update(id, { deletedAt: 4 });
  await expect(getExamPracticeOverview(id)).rejects.toThrow(/考试/);
});

it('keeps the adaptive pool across submissions and reports the second course by name', async () => {
  const { a, b, outside, ka, kb, id } = await setup();
  await db.questionBank.bulkAdd([
    question('q1', 'a', a.id, ka.id), question('q2', 'b', b.id, kb.id),
    question('q3', 'a', outside.id), question('q4', 'b')
  ]);
  const start = await startExamDiagnostic(id, { maxQuestions: 9 });
  expect(start.session).toMatchObject({ examPlanId: id, targetQuestionCount: 2, spaceId: 'a' });
  const step = await submitDiagnosticAnswer(start.session.id, '1');
  expect(step.session.currentDifficulty).toBe(4);
  expect([start.nextQuestion.id, step.nextQuestion?.id].sort()).toEqual(['q1', 'q2']);
  const done = await submitDiagnosticAnswer(start.session.id, '0');
  expect(done.completed).toBe(true);
  expect(done.result?.knowledgeAccuracy.map(k => k.knowledgePointName)).toContain('导数');
  expect(await db.diagnosticSessions.get(start.session.id)).toMatchObject({ examPlanId: id });
  expect((await getExamPracticeOverview(id)).latestDiagnostic).toMatchObject({ accuracy: 50, weak: [] });
  const withManual = await startExamDiagnostic(id, { includeUnassigned: true });
  for (let i = 0; i < 3; i++) await submitDiagnosticAnswer(withManual.session.id, '1');
  expect((await db.diagnosticSessions.get(withManual.session.id))?.askedQuestionIds.sort()).toEqual(['q1','q2','q4']);
});

it('scores both courses, including saved drafts, mastery, wrong book and the plan overview', async () => {
  const { a, b, outside, ka, kb, id } = await setup();
  await db.questionBank.bulkAdd([
    question('q1', 'a', a.id, ka.id), question('q2', 'b', b.id, kb.id),
    question('q3', 'a', outside.id), question('q4', 'b')
  ]);
  await submitQuestionAttempt('q3', '0');
  const exam = await assembleExamMock(id, { durationMinutes: 42, questionCount: 20 });
  expect(exam).toMatchObject({ spaceId: 'a', examPlanId: id, totalPoints: 12, durationMinutes: 42 });
  expect(exam.items.map(i => i.questionId).sort()).toEqual(['q1','q2']);
  await startMockExam(exam.id);
  await saveExamDraft(exam.id, { q1: '1' });
  const report = await submitMockExam(exam.id, { q2: '0' });
  expect(report).toMatchObject({ score: 6, correctCount: 1, wrongCount: 1, weakKnowledgePointIds: [kb.id] });
  expect(report.byKnowledgePoint[0].knowledgePointName).toBe('导数');
  expect((await db.knowledgePoints.get(kb.id))?.attemptCount).toBeGreaterThan(0);
  expect((await db.wrongQuestions.where('questionId').equals('q2').first())?.spaceId).toBe('b');
  expect(await db.exams.get(exam.id)).toMatchObject({ examPlanId: id, status: 'submitted' });
  expect(await getExamPracticeOverview(id)).toMatchObject({
    latestMock: { examId: exam.id, score: 6, totalPoints: 12 }, openWrong: 1
  });
  expect((await assembleExamMock(id, { questionCount: 1 })).items[0].questionId).toBe('q2');
  expect((await assembleExamMock(id, { includeUnassigned: true })).items).toHaveLength(3);
  expect(fetch).not.toHaveBeenCalled();
});

it('counts the last diagnostic once, then first-time correct attempts and mock answers, without duplicate wrong history', async () => {
  const { a, ka, id } = await setup();
  const rows = ['a','b','c','d','e'].map(key => question(key, 'a', a.id, ka.id));
  await db.questionBank.bulkAdd(rows);
  const previous = await startExamDiagnostic(id, { maxQuestions: 1 });
  await submitDiagnosticAnswer(previous.session.id, '1');
  const diag = await startExamDiagnostic(id, { maxQuestions: 2 });
  await submitDiagnosticAnswer(diag.session.id, '0');
  const done = await submitDiagnosticAnswer(diag.session.id, '0');
  const [one, two] = done.session.askedQuestionIds;
  const others = rows.filter(q => q.id !== one && q.id !== two);
  const weak = async () => (await getExamPracticeOverview(id)).latestDiagnostic!.weak;
  expect(await weak()).toHaveLength(2);
  expect((await weak())[0]).toMatchObject({ attempts: 2, accuracy: 0 });
  await submitQuestionAttempt(others[0].id, '1');
  expect((await weak())[0]).toMatchObject({ attempts: 3, accuracy: 1 / 3 });
  const wrongs = await db.wrongQuestions.toArray();
  for (const w of wrongs) await db.wrongQuestions.update(w.id, { nextReviewAt: 100, wrongCount: w.questionId === two ? 4 : 1 });
  const queue = await getExamDrillQueue(id);
  expect(queue.map(q => q.question.id)).toEqual([two, one, others[1].id, others[2].id]);
  expect(queue.map(q => q.reason)).toEqual(['wrong','wrong','weak_spot','weak_spot']);
  expect(await getExamDrillQueue(id, { limit: 1 })).toEqual(queue.slice(0,1));
  await submitQuestionAttempt(one, '1');
  await submitQuestionAttempt(one, '1');
  expect(await getExamPracticeOverview(id)).toMatchObject({ openWrong: 1, masteredWrong: 1 });
  expect((await getExamDrillQueue(id)).some(q => q.question.id === one)).toBe(false);
  const mock = await assembleExamMock(id, { questionCount: 1 });
  await submitMockExam(mock.id, { [two]: '0' });
  expect((await weak())[0]).toMatchObject({ attempts: 6, accuracy: 0.5 });
});

const longNotes = '函数在一点可导，则在这点连续。'.repeat(30);
const proposal = (id: string, prompt: string) => ({
  type: 'short_answer', prompt, answer: '连续', sources: [{ type:'lesson', id, label:'不可信标题' }]
});

it('uses the strong tier, orders real evidence and rejects forged, excluded and mixed sources', async () => {
  const { a, b, outside, id } = await setup();
  await confirmLessonNotes(a.id, longNotes);
  await confirmLessonNotes(b.id, '排除的第二门课');
  const common = { lessonId:a.id, spaceId:'a' };
  const asset = { ...common, sha256:'fixture', size:1, mime:'text/plain', processState:'done' as const,
    name:'课堂原件', verified:true, createdAt:1, updatedAt:1 };
  await db.lessonAssets.bulkAdd([
    { ...asset, id:'board', kind:'board', recognizedMarkdown:'核对后的板书' },
    { ...asset, id:'draft', kind:'board', verified:false, recognizedMarkdown:'未核对的板书' },
    { ...asset, id:'speech', kind:'transcript', text:'课堂转写' }
  ]);
  await createInquiry({ ...common, text:'课堂提问', source:'lesson' });
  await createNote({ ...common, layer:'knowledge', title:'笔记', markdown:'知识笔记' });
  await createNote({ ...common, layer:'raw', title:'原始', markdown:'私有原文' });
  const good = proposal(a.id, '可导能推出什么？');
  const requests = mockAI({ questions:[
    proposal('forged', '假来源'), proposal(outside.id, '范围外'), proposal(b.id,'未选课堂'),
    { ...good, sources:[...good.sources,{ type:'asset', id:'draft' }] },
    { ...good, spaceId:'b' }, { ...good, sources:[] }, good,
    { ...good, prompt:'复述板书', sources:[{ type:'asset', id:'board' }] }
  ] });
  setModelTiers({ strongModel:'strong-test' });
  const result = await generateExamQuestions(id, { lessonIds:[a.id, outside.id] });
  expect(requests[0].model).toBe('strong-test');
  const input = requests[0].messages[1].content;
  expect(input).not.toMatch(/排除的第二门课|未核对的板书|私有原文/);
  expect(JSON.parse(input).materials.map((m: {source:{type:string}}) => m.source.type))
    .toEqual(['lesson','asset','asset','inquiry','note']);
  expect(result.source).toBe('ai');
  expect(result.questions).toHaveLength(2);
  expect(await db.questionBank.get(result.questions[0].id)).toMatchObject({
    ...common, sourceType:'ai', sources:[{type:'lesson', id:a.id, label:a.title}]
  });
  expect((await getExamPracticeOverview(id)).questionCount).toBe(2);
});

it('returns local reasons without sending short or unconfigured material and caps the requested size', async () => {
  const { a, id } = await setup();
  expect(await generateExamQuestions(id)).toMatchObject({ source:'local', questions:[], fallbackReason:expect.stringMatching(/材料/) });
  await confirmLessonNotes(a.id, longNotes);
  expect(await generateExamQuestions(id)).toMatchObject({ source:'local', questions:[], fallbackReason:expect.stringMatching(/AI/) });
  expect(fetch).not.toHaveBeenCalled();
  mockAI({ questions:Array.from({ length:25 }, (_, i) => proposal(a.id, '问题' + i)) });
  expect((await generateExamQuestions(id, { count:100 })).questions).toHaveLength(20);
});

it('keeps already committed questions on abort and emits both existing signals', async () => {
  const { a, id } = await setup();
  await confirmLessonNotes(a.id, longNotes);
  mockAI({ questions:[proposal(a.id, '问题一'), proposal(a.id, '问题二')] });
  const controller = new AbortController();
  const notified = vi.fn();
  const stopPlan = onExamPlansChanged(notified);
  const stopExam = onExamsChanged(() => controller.abort());
  try {
    await expect(generateExamQuestions(id, { signal:controller.signal })).rejects.toMatchObject({ name:'AbortError' });
    expect((await db.questionBank.toArray()).map(q => q.prompt)).toEqual(['问题一']);
    expect(notified).toHaveBeenCalledTimes(1);
  } finally { stopExam(); stopPlan(); }
});

it('computes a local overview for two courses and 500 questions', async () => {
  const { id, a, b } = await setup();
  await db.questionBank.bulkAdd(Array.from({ length:500 }, (_, i) =>
    i % 2 ? question('a'+i, 'a', a.id) : question('b'+i, 'b', b.id)));
  const start = performance.now();
  const result = await getExamPracticeOverview(id);
  const ms = performance.now() - start;
  console.info('两门课 500 题单次概览耗时（毫秒）', ms.toFixed(2));
  expect(result.byLesson.map(l => l.questions)).toEqual([250,250]);
  expect(fetch).not.toHaveBeenCalled();
});
