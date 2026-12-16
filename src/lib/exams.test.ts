import { afterEach, describe, expect, it, vi } from 'vitest';
import { setAiSettings } from './ai';
import { db } from './db';
import {
  assembleMockExam,
  createQuestion,
  deleteQuestion,
  generateSpaceQuestions,
  getDiagnosticSession,
  getExam,
  listDiagnosticSessions,
  listExams,
  listQuestions,
  listWrongQuestions,
  onExamsChanged,
  resolveWrongQuestion,
  saveExamDraft,
  startDiagnostic,
  startMockExam,
  submitDiagnosticAnswer,
  submitMockExam,
  submitQuestionAttempt
} from './exams';
import { createKnowledgePoint } from './knowledge';
import { createSpace } from './spaces';

const AI_SETTINGS = {
  baseUrl: 'https://ai.example.test/v1',
  apiKey: 'exam-secret',
  model: 'deepseek-chat'
};

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  await db.delete({ disableAutoOpen: false });
});

describe('question bank, wrong book, mock exams & adaptive diagnostics (C7)', () => {
  it('supports question CRUD, attempt grading, wrong-book auto tracking, mastery linkage, and soft delete', async () => {
    const space = await createSpace({ name: '算法导论', category: 'programming' });
    const kp = await createKnowledgePoint({ spaceId: space.id, name: '快速排序' });
    const listener = vi.fn();
    const unsub = onExamsChanged(listener);

    const q1 = await createQuestion({
      spaceId: space.id,
      knowledgePointId: kp.id,
      type: 'choice',
      prompt: '快速排序的平均时间复杂度是多少？',
      options: ['A. O(n)', 'B. O(n log n)', 'C. O(n^2)', 'D. O(log n)'],
      answer: 'B',
      explanation: '分治划分平均递归深度 O(log n)，每层 O(n)。',
      difficulty: 2
    });

    expect(await listQuestions(space.id)).toHaveLength(1);

    // Wrong answer -> enters wrong book and updates knowledge point
    const miss = await submitQuestionAttempt(q1.id, 'C');
    expect(miss.correct).toBe(false);
    expect(miss.wrongQuestion?.status).toBe('open');
    expect(miss.wrongQuestion?.wrongCount).toBe(1);

    const kpAfterMiss = await db.knowledgePoints.get(kp.id);
    expect(kpAfterMiss!.attemptCount).toBeGreaterThan(0);
    expect(kpAfterMiss!.correctCount).toBe(0);

    // First correct retry -> reviewing; second consecutive correct -> mastered
    const retry1 = await submitQuestionAttempt(q1.id, 'O(n log n)');
    expect(retry1.correct).toBe(true);
    expect(retry1.wrongQuestion?.status).toBe('reviewing');

    const retry2 = await submitQuestionAttempt(q1.id, 'b.');
    expect(retry2.correct).toBe(true);
    expect(retry2.wrongQuestion?.status).toBe('mastered');

    // Manual resolve also works
    await submitQuestionAttempt(q1.id, 'A');
    const openWrongs = await listWrongQuestions(space.id, 'open');
    expect(openWrongs).toHaveLength(1);
    const resolved = await resolveWrongQuestion(openWrongs[0].id);
    expect(resolved?.status).toBe('mastered');

    // Soft delete enters trash
    expect(await deleteQuestion(q1.id)).toBe(true);
    expect(await listQuestions(space.id)).toHaveLength(0);
    expect((await db.trashItems.get(`question:${q1.id}`))?.entityType).toBe('question');
    expect(listener).toHaveBeenCalled();

    unsub();
  });

  it('generates questions via AI when configured and falls back cleanly offline', async () => {
    const space = await createSpace({ name: '深度学习', category: 'science' });
    const kp = await createKnowledgePoint({
      spaceId: space.id,
      name: '梯度消失',
      description: '深层网络反向传播中梯度逐层衰减导致浅层参数难以更新'
    });

    // Offline fallback without AI key
    const localRes = await generateSpaceQuestions(space.id, { count: 2 });
    expect(localRes.source).toBe('local');
    expect(localRes.questions).toHaveLength(1);
    expect(localRes.questions[0].knowledgePointId).toBe(kp.id);

    // AI generation path
    setAiSettings(AI_SETTINGS);
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        choices: [{
          message: {
            content: JSON.stringify({
              questions: [
                {
                  type: 'true_false',
                  prompt: 'ReLU 激活函数在正区间导数恒为 1，有助于缓解梯度消失。',
                  answer: 'true',
                  explanation: '相较 Sigmoid，ReLU 在正半轴不会饱和。',
                  difficulty: 3,
                  knowledgePointId: kp.id
                },
                {
                  type: 'fill_blank',
                  prompt: 'ResNet 引入 ____ 连接来缓解深层网络退化问题。',
                  answer: '残差|跳跃',
                  explanation: '残差连接使梯度可以直接回传。',
                  difficulty: 2,
                  knowledgePointId: kp.id
                }
              ]
            })
          }
        }]
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const aiRes = await generateSpaceQuestions(space.id, { count: 2 });
    expect(aiRes.source).toBe('ai');
    expect(aiRes.questions).toHaveLength(2);
    expect(await listQuestions(space.id)).toHaveLength(3);
  });

  it('assembles, runs, saves drafts, grades mock exams, generates detailed report, and syncs wrong book + mastery', async () => {
    const space = await createSpace({ name: '计算机组成', category: 'programming' });
    const kpCache = await createKnowledgePoint({ spaceId: space.id, name: 'Cache 映射' });
    const kpPipe = await createKnowledgePoint({ spaceId: space.id, name: '流水线冒险' });

    const qChoice = await createQuestion({
      spaceId: space.id,
      knowledgePointId: kpCache.id,
      type: 'choice',
      prompt: '哪种 Cache 映射方式冲突率最低？',
      options: ['A. 直接映射', 'B. 全相联映射', 'C. 二路组相联', 'D. 随机映射'],
      answer: 'B',
      difficulty: 2
    });
    const qTf = await createQuestion({
      spaceId: space.id,
      knowledgePointId: kpPipe.id,
      type: 'true_false',
      prompt: '转发（Bypassing）技术可以缓解数据冒险。',
      answer: 'true',
      difficulty: 3
    });
    const qFill = await createQuestion({
      spaceId: space.id,
      knowledgePointId: kpCache.id,
      type: 'fill_blank',
      prompt: 'Cache 利用了程序的空间局部性和 ____ 局部性。',
      answer: '时间',
      difficulty: 1
    });
    const qShort = await createQuestion({
      spaceId: space.id,
      knowledgePointId: kpPipe.id,
      type: 'short_answer',
      prompt: '简述流水线中结构冒险、数据冒险与控制冒险的含义。',
      answer: '结构冒险是硬件资源冲突，数据冒险是指令间数据依赖未就绪，控制冒险是分支跳转导致取指不确定。',
      difficulty: 4
    });

    const exam = await assembleMockExam(space.id, {
      title: '期中模拟测试',
      durationMinutes: 30,
      questionCount: 4,
      examType: 'mock'
    });
    expect(exam.items).toHaveLength(4);
    expect(exam.status).toBe('draft');
    expect(await listExams(space.id)).toHaveLength(1);

    const started = await startMockExam(exam.id);
    expect(started.status).toBe('in_progress');

    await saveExamDraft(exam.id, { [qChoice.id]: 'B', [qTf.id]: '对' });
    const drafted = await getExam(exam.id);
    expect(drafted?.items.find((i) => i.questionId === qChoice.id)?.userAnswer).toBe('B');

    const report = await submitMockExam(exam.id, {
      [qFill.id]: '错误答案',
      [qShort.id]: '结构冒险是硬件资源冲突，数据冒险是数据依赖，控制冒险由分支跳转引起。'
    });

    expect(report.examId).toBe(exam.id);
    expect(report.correctCount).toBe(3);
    expect(report.wrongCount).toBe(1);
    expect(report.unansweredCount).toBe(0);
    expect(report.accuracy).toBe(75);
    expect(report.knowledgePerformance).toHaveLength(2);
    expect(report.typePerformance).toHaveLength(4);
    expect(report.errorDistribution.wrongObjective).toBe(1);
    expect(report.suggestions.length).toBeGreaterThan(0);

    // Wrong question automatically logged
    const wrongs = await listWrongQuestions(space.id, 'open');
    expect(wrongs.some((w) => w.questionId === qFill.id)).toBe(true);

    // Knowledge mastery updated and exam timeline recorded
    const updatedPipe = await db.knowledgePoints.get(kpPipe.id);
    expect(updatedPipe!.attemptCount).toBeGreaterThan(0);
    expect(updatedPipe!.masteryScore).toBeGreaterThan(50);

    const events = await db.timelineEvents.toArray();
    expect(events.some((e) => e.type === 'exam_completed' && e.entityId === exam.id)).toBe(true);
  });

  it('runs adaptive diagnostic starting at difficulty 3, adjusting difficulty & prioritizing uncovered knowledge points', async () => {
    const space = await createSpace({ name: '高等数学', category: 'math' });
    const kp1 = await createKnowledgePoint({ spaceId: space.id, name: '极限' });
    const kp2 = await createKnowledgePoint({ spaceId: space.id, name: '导数' });
    const kp3 = await createKnowledgePoint({ spaceId: space.id, name: '定积分' });
    const kp4 = await createKnowledgePoint({ spaceId: space.id, name: '级数' });

    const qDiff3 = await createQuestion({
      spaceId: space.id, knowledgePointId: kp1.id, type: 'true_false', prompt: 'D3 极限题', answer: 'true', difficulty: 3
    });
    const qDiff4 = await createQuestion({
      spaceId: space.id, knowledgePointId: kp2.id, type: 'true_false', prompt: 'D4 导数题', answer: 'true', difficulty: 4
    });
    const qDiff2 = await createQuestion({
      spaceId: space.id, knowledgePointId: kp3.id, type: 'true_false', prompt: 'D2 积分题', answer: 'true', difficulty: 2
    });
    const qDiff5 = await createQuestion({
      spaceId: space.id, knowledgePointId: kp4.id, type: 'true_false', prompt: 'D5 级数题', answer: 'true', difficulty: 5
    });

    const started = await startDiagnostic(space.id, 4);
    expect(started.session.currentDifficulty).toBe(3);
    expect(started.nextQuestion.id).toBe(qDiff3.id);

    // Answer #1 correctly -> difficulty rises to 4 -> picks D4 (uncovered kp2)
    const step1 = await submitDiagnosticAnswer(started.session.id, 'true', { timeSpentMs: 3200 });
    expect(step1.completed).toBe(false);
    expect(step1.session.currentDifficulty).toBe(4);
    expect(step1.nextQuestion?.id).toBe(qDiff4.id);

    // Answer #2 incorrectly -> difficulty drops to 3 -> closest uncovered among {D2, D5} is D2 (kp3)
    const step2 = await submitDiagnosticAnswer(started.session.id, 'false');
    expect(step2.completed).toBe(false);
    expect(step2.session.currentDifficulty).toBe(3);
    expect(step2.nextQuestion?.id).toBe(qDiff2.id);

    // Answer #3 correctly -> difficulty rises to 4 -> picks remaining D5 (kp4)
    const step3 = await submitDiagnosticAnswer(started.session.id, 'true');
    expect(step3.completed).toBe(false);
    expect(step3.session.currentDifficulty).toBe(4);
    expect(step3.nextQuestion?.id).toBe(qDiff5.id);

    // Answer #4 correctly -> diagnostic finishes and produces full report + timeline event
    const step4 = await submitDiagnosticAnswer(started.session.id, 'true');
    expect(step4.completed).toBe(true);
    expect(step4.nextQuestion).toBeNull();
    expect(step4.result).toBeDefined();
    expect(step4.result!.totalQuestions).toBe(4);
    expect(step4.result!.correctCount).toBe(3);
    expect(step4.result!.accuracy).toBe(75);
    expect(step4.result!.estimatedTier).toBeGreaterThanOrEqual(1);
    expect(step4.result!.estimatedTier).toBeLessThanOrEqual(5);
    expect(step4.result!.weakKnowledgePointIds).toContain(kp2.id);
    expect(step4.result!.suggestions.length).toBeGreaterThan(0);

    const saved = await getDiagnosticSession(started.session.id);
    expect(saved?.status).toBe('completed');
    expect(await listDiagnosticSessions(space.id)).toHaveLength(1);

    const events = await db.timelineEvents.toArray();
    expect(events.some((e) => e.type === 'diagnostic_completed' && e.entityId === started.session.id)).toBe(true);
  });

  it('prioritizes open wrong questions when assembling exams and supports AI subjective grading', async () => {
    const space = await createSpace({ name: '操作系统', category: 'programming' });
    await expect(assembleMockExam(space.id)).rejects.toThrow(/题库为空/);

    const qWrong = await createQuestion({
      spaceId: space.id,
      type: 'choice',
      prompt: '死锁的四个必要条件不包括哪一项？',
      options: ['A. 互斥', 'B. 占有并等待', 'C. 可抢占', 'D. 循环等待'],
      answer: 'C',
      difficulty: 2
    });
    const qOther1 = await createQuestion({
      spaceId: space.id, type: 'true_false', prompt: '虚拟内存依赖局部性原理。', answer: 'true', difficulty: 2
    });
    const qShort = await createQuestion({
      spaceId: space.id,
      type: 'short_answer',
      prompt: '解释进程与线程的核心区别。',
      answer: '进程是资源分配的基本单位，线程是 CPU 调度的基本单位，同一进程内线程共享地址空间。',
      difficulty: 3
    });

    // Make qWrong an open wrong question
    await submitQuestionAttempt(qWrong.id, 'A');

    // Assemble a 2-question exam with includeWrong=true -> must include qWrong
    const exam = await assembleMockExam(space.id, { questionCount: 2, includeWrong: true, examType: 'practice' });
    expect(exam.items.map((i) => i.questionId)).toContain(qWrong.id);
    expect(exam.items).toHaveLength(2);
    expect(qOther1.id).toBeTruthy();

    // Test AI subjective grading on qShort
    setAiSettings(AI_SETTINGS);
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        choices: [{
          message: {
            content: JSON.stringify({
              scoreRatio: 0.9,
              correct: true,
              feedback: '准确区分了资源分配单位与调度单位。'
            })
          }
        }]
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const aiGraded = await submitQuestionAttempt(qShort.id, '进程分配资源，线程负责调度且共享内存');
    expect(aiGraded.gradedBy).toBe('ai');
    expect(aiGraded.correct).toBe(true);
    expect(aiGraded.scoreRatio).toBe(0.9);

    // Double submission of mock exam is rejected
    await startMockExam(exam.id);
    await submitMockExam(exam.id, { [qWrong.id]: 'C' });
    await expect(submitMockExam(exam.id)).rejects.toThrow(/已交卷/);
  });

  it('matches option text starting with English article "A " accurately and clears nextReviewAt on resolve', async () => {
    const space = await createSpace({ name: 'Data Structures', category: 'programming' });
    const q = await createQuestion({
      spaceId: space.id,
      type: 'choice',
      prompt: 'Which structure can represent arbitrary cyclic relationships?',
      options: ['A tree', 'A graph', 'A stack', 'A queue'],
      answer: 'B',
      difficulty: 2
    });

    const rightByText = await submitQuestionAttempt(q.id, 'A graph');
    expect(rightByText.correct).toBe(true);

    const wrongByText = await submitQuestionAttempt(q.id, 'A tree');
    expect(wrongByText.correct).toBe(false);
    expect(wrongByText.wrongQuestion?.nextReviewAt).toBeTypeOf('number');

    const resolved = await resolveWrongQuestion(wrongByText.wrongQuestion!.id);
    expect(resolved?.status).toBe('mastered');
    expect(resolved?.nextReviewAt).toBeUndefined();
  });

  it('prevents concurrent double-submit and leaves zero dirty state when exam grading is aborted mid-way', async () => {
    setAiSettings(AI_SETTINGS);
    const space = await createSpace({ name: '编译原理', category: 'programming' });
    const kp = await createKnowledgePoint({ spaceId: space.id, name: '词法分析' });

    const qObj = await createQuestion({
      spaceId: space.id,
      knowledgePointId: kp.id,
      type: 'true_false',
      prompt: 'DFA 与 NFA 表达能力等价。',
      answer: 'true',
      difficulty: 2
    });
    const qSubj = await createQuestion({
      spaceId: space.id,
      knowledgePointId: kp.id,
      type: 'short_answer',
      prompt: '简述子集构造法的用途。',
      answer: '将 NFA 等价转换为 DFA。',
      difficulty: 3
    });

    const exam = await assembleMockExam(space.id, { questionCount: 2 });
    await startMockExam(exam.id);

    // 1. Mid-way abort during subjective AI grading must not leave dirty DB mutations from qObj
    const controller = new AbortController();
    const fetchMock = vi.fn<typeof fetch>().mockImplementationOnce((_url, init) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
        controller.abort();
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      submitMockExam(exam.id, { [qObj.id]: 'false', [qSubj.id]: '把 NFA 转为 DFA' }, { signal: controller.signal })
    ).rejects.toThrow();

    expect((await getExam(exam.id))?.status).toBe('in_progress');
    expect(await listWrongQuestions(space.id)).toHaveLength(0);
    expect((await db.knowledgePoints.get(kp.id))?.attemptCount).toBe(0);

    // 2. Concurrent double-submit on the same exam: only one succeeds, counts applied exactly once
    fetchMock.mockResolvedValue(
      Response.json({
        choices: [{ message: { content: JSON.stringify({ scoreRatio: 1, correct: true, feedback: '正确' }) } }]
      })
    );

    const [r1, r2] = await Promise.allSettled([
      submitMockExam(exam.id, { [qObj.id]: 'false', [qSubj.id]: '把 NFA 转为 DFA' }),
      submitMockExam(exam.id, { [qObj.id]: 'false', [qSubj.id]: '把 NFA 转为 DFA' })
    ]);
    const fulfilled = [r1, r2].filter((r) => r.status === 'fulfilled');
    const rejected = [r1, r2].filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);

    const wrongs = await listWrongQuestions(space.id);
    expect(wrongs).toHaveLength(1);
    expect(wrongs[0].wrongCount).toBe(1);
    expect((await db.knowledgePoints.get(kp.id))?.attemptCount).toBe(2.75);

    // 3. Concurrent double-submit on diagnostic session
    const diag = await startDiagnostic(space.id, 2);
    const [d1, d2] = await Promise.allSettled([
      submitDiagnosticAnswer(diag.session.id, 'true', { useAiGrading: false }),
      submitDiagnosticAnswer(diag.session.id, 'true', { useAiGrading: false })
    ]);
    expect([d1, d2].filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect([d1, d2].filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect((await getDiagnosticSession(diag.session.id))?.answers).toHaveLength(1);
  });

  it('excludes long article titles from local fallback true/false question sentences', async () => {
    const space = await createSpace({ name: '系统架构', category: 'programming' });
    const now = Date.now();
    await db.articleSummaries.add({
      id: 'art-long-title',
      title: '这是一个非常长的文章标题用于测试绝不会被切分变成判断题题目',
      kind: 'text',
      wordCount: 30,
      createdAt: now,
      updatedAt: now,
      progress: 0,
      spaceId: space.id
    });
    await db.articles.add({
      id: 'art-long-title',
      blocks: [
        { type: 'p', text: '分布式系统在网络分区发生时需要在一致性与可用性之间做出权衡。' }
      ]
    });

    const res = await generateSpaceQuestions(space.id, { count: 3, articleId: 'art-long-title' });
    expect(res.source).toBe('local');
    expect(res.questions).toHaveLength(1);
    expect(res.questions[0].prompt).not.toContain('这是一个非常长的文章标题');
    expect(res.questions[0].prompt).toContain('分布式系统');
  });
});
