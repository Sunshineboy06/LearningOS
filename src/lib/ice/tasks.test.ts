import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as lib from '../index';
import { db } from '../db';
import { saveIceResume } from './resume';

beforeEach(async () => {
  localStorage.clear();
  await db.open();
  await Promise.all(db.tables.map((table) => table.clear()));
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('unified IceTask aggregation and pre-resume revalidation', () => {
  it('aggregates background, interrupted, study (diagnostic/mock/lesson draft) and English Coach (draft/speaking/quiz) tasks', async () => {
    const now = Date.now();
    const space = await lib.createSpace({ name: '概率论与数理统计', category: 'math' });
    const plan = await lib.createExamPlan({
      title: '概率论期末',
      date: '2027-01-15',
      spaceIds: [space.id]
    });
    const lesson = await lib.createLesson({ spaceId: space.id, title: '第 2 讲 条件概率' });
    await db.lessons.update(lesson.id, {
      status: 'pending',
      draftMarkdown: '# 条件概率草稿\n贝叶斯公式推导…',
      updatedAt: now - 1000
    });

    // Unfinished diagnostic session
    await db.diagnosticSessions.put({
      id: 'diag-1',
      spaceId: space.id,
      examPlanId: plan.id,
      status: 'in_progress',
      targetQuestionCount: 8,
      currentDifficulty: 3,
      askedQuestionIds: ['q1', 'q2'],
      answers: [
        { questionId: 'q1', difficulty: 2, userAnswer: 'A', correct: true, answeredAt: now - 5000 },
        { questionId: 'q2', difficulty: 3, userAnswer: 'B', correct: false, answeredAt: now - 4000 }
      ],
      startedAt: now - 10_000,
      updatedAt: now - 2000
    });

    // Unsubmitted mock exam
    await db.exams.put({
      id: 'mock-1',
      spaceId: space.id,
      examPlanId: plan.id,
      title: '概率论考前模拟卷 A',
      durationMinutes: 60,
      totalPoints: 100,
      status: 'in_progress',
      items: [
        { questionId: 'q1', points: 20, userAnswer: 'A' },
        { questionId: 'q2', points: 20 }
      ],
      createdAt: now - 20_000,
      updatedAt: now - 3000
    });

    // Scheduled recurring background task
    const bg = await lib.scheduleBackgroundTask({
      title: '晨间错题梳理',
      prompt: '整理昨日未掌握错题',
      runAt: now + 3600_000,
      recurrence: 'daily'
    });

    // Interrupted cross-session Ice checkpoint
    await saveIceResume({
      sessionId: 'sess-math-1',
      turnId: 'turn-1',
      task: '整理贝叶斯定理例题对比表',
      steps: [
        {
          id: 'step-read',
          name: 'courses.list_materials',
          title: '列出课程资料',
          status: 'done',
          args: { spaceId: space.id },
          result: { ok: true, data: [{ id: 'a1', title: '讲义' }] }
        }
      ],
      draft: {
        text: '已经梳理出前两种典型贝叶斯应用场景…',
        status: 'cancelled',
        updatedAt: now - 500
      },
      scope: { spaceId: space.id, lessonId: lesson.id },
      now: now - 500
    });

    // English Coach: unfinished quiz, speaking practice, and writing draft
    await db.englishCoachSessions.put({
      id: 'coach-s-1',
      title: '四级精读与写作训练',
      mode: 'writing',
      activeTaskId: 'coach-t-quiz',
      createdAt: now - 30_000,
      updatedAt: now - 1000
    });
    await db.englishCoachMaterials.put({
      id: 'coach-m-1',
      sessionId: 'coach-s-1',
      sourceType: 'reading',
      title: 'AI in Higher Education',
      blocks: [{ type: 'p', text: 'Universities are adapting to new learning workflows.' }],
      language: 'en',
      createdAt: now - 30_000
    });
    await db.englishCoachTasks.bulkPut([
      {
        id: 'coach-t-quiz',
        sessionId: 'coach-s-1',
        mode: 'listening',
        status: 'active',
        materialId: 'coach-m-1',
        quiz: {
          id: 'quiz-1',
          materialId: 'coach-m-1',
          examStyle: 'cet4',
          delivery: 'one_by_one',
          currentIndex: 1,
          questions: [
            { id: 'qq1', index: 0, kind: 'choice', stem: 'Q1', attempts: [], status: 'correct' },
            { id: 'qq2', index: 1, kind: 'choice', stem: 'Q2', attempts: [], status: 'unanswered' }
          ],
          createdAt: now - 8000,
          updatedAt: now - 1500
        },
        createdAt: now - 15_000,
        updatedAt: now - 1500
      },
      {
        id: 'coach-t-speak',
        sessionId: 'coach-s-1',
        mode: 'speaking',
        status: 'paused',
        materialId: 'coach-m-1',
        lastPronunciation: {
          blockIndex: 0,
          targetText: 'Universities are adapting.',
          totalScore: 84,
          omittedWords: [],
          weakWords: [],
          createdAt: now - 4000
        },
        createdAt: now - 12_000,
        updatedAt: now - 4000
      }
    ]);
    await db.englishCoachDrafts.put({
      id: 'coach-d-1',
      sessionId: 'coach-s-1',
      mode: 'writing',
      materialId: 'coach-m-1',
      content: 'In recent years, artificial intelligence has transformed how students study.',
      updatedAt: now - 1200
    });

    const all = await lib.listIceTasks();
    const kinds = new Set(all.map((t) => t.kind));
    expect(kinds).toEqual(new Set(['background', 'interrupted', 'study', 'coach']));

    expect(all.find((t) => t.id === `bg:${bg.id}`)).toMatchObject({
      kind: 'background',
      subkind: 'background_recurring',
      cancellable: true
    });
    expect(all.find((t) => t.kind === 'interrupted')).toMatchObject({
      subkind: 'ice_checkpoint',
      resumable: true,
      route: expect.stringContaining(`#/lessons/${encodeURIComponent(lesson.id)}`)
    });
    expect(all.find((t) => t.id === 'study:diagnostic:diag-1')).toMatchObject({
      kind: 'study',
      subkind: 'diagnostic',
      summary: '已完成 2/8 题'
    });
    expect(all.find((t) => t.id === 'study:mock:mock-1')).toMatchObject({
      kind: 'study',
      subkind: 'mock_exam',
      summary: '已答 1/2 题，尚未交卷'
    });
    expect(all.find((t) => t.id === `study:lesson_draft:${lesson.id}`)).toMatchObject({
      kind: 'study',
      subkind: 'lesson_draft'
    });
    expect(all.find((t) => t.id === 'coach:quiz:coach-t-quiz')).toMatchObject({
      kind: 'coach',
      subkind: 'coach_quiz',
      summary: '英语测验进行中，已完成 1/2 题'
    });
    expect(all.find((t) => t.id === 'coach:speaking:coach-t-speak')).toMatchObject({
      kind: 'coach',
      subkind: 'coach_speaking'
    });
    expect(all.find((t) => t.id === 'coach:draft:coach-d-1')).toMatchObject({
      kind: 'coach',
      subkind: 'coach_draft'
    });

    // Valid tasks pass revalidation without replaying writes
    const coachValid = await lib.revalidateIceTask('coach:draft:coach-d-1');
    expect(coachValid).toMatchObject({
      ok: true,
      route: '#/english?from=tasks',
      coachResume: { sessionId: 'coach-s-1', mode: 'writing' },
      autoReplayedWrites: false
    });
  });

  it('rejects and safely cleans up interrupted checkpoint and study tasks after their course is deleted', async () => {
    const now = Date.now();
    const space = await lib.createSpace({ name: '线性代数', category: 'math' });
    const lesson = await lib.createLesson({ spaceId: space.id, title: '第 1 讲 矩阵' });
    await db.lessons.update(lesson.id, {
      status: 'pending',
      draftMarkdown: '# 矩阵草稿',
      updatedAt: now
    });
    await db.diagnosticSessions.put({
      id: 'diag-del',
      spaceId: space.id,
      status: 'in_progress',
      targetQuestionCount: 5,
      currentDifficulty: 2,
      askedQuestionIds: [],
      answers: [],
      startedAt: now,
      updatedAt: now
    });
    await saveIceResume({
      sessionId: 'sess-linalg',
      turnId: 'turn-linalg',
      task: '整理特征值错题',
      steps: [],
      draft: { text: '已经整理一半…', status: 'cancelled', updatedAt: now },
      scope: { spaceId: space.id, lessonId: lesson.id },
      now
    });

    const before = await lib.listIceTasks();
    const resumeTask = before.find((t) => t.kind === 'interrupted')!;
    const lessonTask = before.find((t) => t.id === `study:lesson_draft:${lesson.id}`)!;
    const diagTask = before.find((t) => t.id === 'study:diagnostic:diag-del')!;
    expect(resumeTask).toBeDefined();
    expect(lessonTask).toBeDefined();
    expect(diagTask).toBeDefined();

    // Soft-delete the course (moves to trash)
    await lib.deleteSpace(space.id);

    const resumeCheck = await lib.revalidateIceTask(resumeTask.id);
    expect(resumeCheck).toMatchObject({
      ok: false,
      cleaned: true,
      autoReplayedWrites: false,
      message: expect.stringContaining('原课程已删除或移入回收站')
    });
    expect(resumeCheck.missingResources).toContain(`space:${space.id}`);

    const lessonCheck = await lib.revalidateIceTask(lessonTask.id);
    expect(lessonCheck).toMatchObject({
      ok: false,
      cleaned: true,
      autoReplayedWrites: false,
      message: expect.stringContaining('原课程已删除或移入回收站')
    });

    const diagCheck = await lib.revalidateIceTask(diagTask.id);
    expect(diagCheck).toMatchObject({
      ok: false,
      cleaned: true,
      autoReplayedWrites: false,
      message: expect.stringContaining('原课程已删除或移入回收站')
    });

    // After revalidation cleaned/invalidated them, none should remain active in listIceTasks
    const after = await lib.listIceTasks();
    expect(after.find((t) => t.id === resumeTask.id)).toBeUndefined();
    expect(after.find((t) => t.id === lessonTask.id)).toBeUndefined();
    expect(after.find((t) => t.id === diagTask.id)).toBeUndefined();
  });

  it('rejects revalidation when linked article, examPlan, or Coach session is deleted or ownership mismatches', async () => {
    const now = Date.now();
    const spaceA = await lib.createSpace({ name: '高数 A', category: 'math' });
    const spaceB = await lib.createSpace({ name: '物理 B', category: 'science' });
    const article = await lib.importText('Sample reading paragraph for testing.', '高数阅读');
    await db.articleSummaries.update(article.id, { spaceId: spaceB.id });

    // Checkpoint references spaceA + article owned by spaceB -> ownership mismatch
    await saveIceResume({
      sessionId: 'sess-mismatch',
      turnId: 'turn-mismatch',
      task: '整理跨课程资料',
      steps: [],
      draft: { text: '草稿', status: 'cancelled', updatedAt: now },
      scope: { spaceId: spaceA.id, articleId: article.id },
      now
    });

    const mismatchTask = (await lib.listIceTasks({ kinds: ['interrupted'] }))[0];
    const mismatchRes = await lib.revalidateIceTask(mismatchTask.id);
    expect(mismatchRes).toMatchObject({
      ok: false,
      cleaned: true,
      autoReplayedWrites: false,
      message: expect.stringContaining('原资料所属课程已变更')
    });

    // Coach draft whose session gets deleted
    await db.englishCoachSessions.put({
      id: 'coach-del-s',
      title: '口语会话',
      mode: 'writing',
      activeTaskId: null,
      createdAt: now,
      updatedAt: now
    });
    await db.englishCoachDrafts.put({
      id: 'coach-del-d',
      sessionId: 'coach-del-s',
      mode: 'writing',
      content: 'Draft text',
      updatedAt: now
    });
    await db.englishCoachSessions.delete('coach-del-s');

    const coachRes = await lib.revalidateIceTask('coach:draft:coach-del-d');
    expect(coachRes).toMatchObject({
      ok: false,
      cleaned: true,
      autoReplayedWrites: false,
      message: expect.stringContaining('原英语 Coach 会话已删除')
    });
  });

  it('cancels background tasks and notifies subscribers via onIceTasksChanged', async () => {
    const events = vi.fn();
    const unsub = lib.onIceTasksChanged(events);
    try {
      const bg = await lib.scheduleBackgroundTask({
        title: '晚间复习',
        prompt: '列出到期闪卡',
        delayMinutes: 15,
        recurrence: 'daily'
      });
      expect(events).toHaveBeenCalled();
      const cancelled = await lib.cancelIceTask(`bg:${bg.id}`);
      expect(cancelled?.status).toBe('cancelled');
    } finally {
      unsub();
    }
  });
});
