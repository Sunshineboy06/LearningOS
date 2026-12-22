import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type {
  EnglishCoachMaterial,
  EnglishCoachMessage,
  EnglishCoachPronunciationAnalysis,
  EnglishCoachQuizQuestion,
  EnglishCoachQuizState,
  EnglishCoachSessionDetail,
  EnglishCoachTask
} from '../../../lib';
import CoachMessage from './CoachMessage.svelte';

const detail: EnglishCoachSessionDetail = {
  session: {
    id: 'session-1',
    title: '练习',
    mode: 'speaking',
    activeTaskId: null,
    createdAt: 1,
    updatedAt: 1
  },
  tasks: [],
  activeTask: null,
  material: null,
  materials: [],
  draft: null,
  messages: []
};

const analysis: EnglishCoachPronunciationAnalysis = {
  summary: {
    blockIndex: 0,
    targetText: 'A calm and deliberate review routine.',
    totalScore: 82,
    accuracy: 84,
    fluency: 80,
    omittedWords: [],
    weakWords: [{ word: 'deliberate', score: 61, weakPhones: ['d'] }],
    deltaTotal: 6,
    improvedWords: ['calm'],
    createdAt: 5
  },
  guidance: '注意 deliberate 的重音位置。',
  practiceTarget: {
    kind: 'pronunciation',
    title: '弱项句再练',
    targetText: 'A calm and deliberate review routine.'
  }
};

function makeGradeQuestion(overrides: Partial<EnglishCoachQuizQuestion> = {}): EnglishCoachQuizQuestion {
  return {
    id: 'q-1',
    index: 1,
    kind: 'open',
    stem: 'Why did the meeting start late?',
    attempts: [],
    status: 'unanswered',
    ...overrides
  };
}

function makeGradeDetail(question: EnglishCoachQuizQuestion): EnglishCoachSessionDetail {
  const quiz: EnglishCoachQuizState = {
    id: 'quiz-1',
    materialId: 'material-1',
    examStyle: 'free',
    delivery: 'one_by_one',
    currentIndex: 0,
    questions: [question],
    gradedCount: question.status === 'pending_grade' ? 0 : 1,
    correctCount: question.status === 'correct' ? 1 : 0,
    pendingGradeCount: question.status === 'pending_grade' ? 1 : 0,
    createdAt: 1,
    updatedAt: 2
  };
  const material: EnglishCoachMaterial = {
    id: 'material-1',
    sessionId: 'session-1',
    title: 'Delay',
    sourceType: 'text',
    blocks: [{ type: 'p', text: 'The meeting started late because of the long delay at the airport.' }],
    createdAt: 1
  };
  const task: EnglishCoachTask = {
    id: 'task-1',
    sessionId: 'session-1',
    mode: 'listening',
    status: 'active',
    materialId: 'material-1',
    playbackScope: {
      materialId: 'material-1',
      startBlock: 0,
      endBlock: 0,
      source: 'played',
      updatedAt: 1
    },
    quiz,
    createdAt: 1,
    updatedAt: 2
  };
  return {
    session: {
      id: 'session-1',
      title: '练习',
      mode: 'listening',
      activeTaskId: 'task-1',
      createdAt: 1,
      updatedAt: 2
    },
    tasks: [task],
    activeTask: task,
    material,
    materials: [material],
    draft: null,
    messages: []
  };
}

let app: ReturnType<typeof mount> | null = null;

function mountMessage(
  message: EnglishCoachMessage,
  overrides: Record<string, unknown> = {}
) {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  app = mount(CoachMessage, {
    target: document.body,
    props: { message, detail, ...overrides }
  });
  flushSync();
}

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('CoachMessage interactive cards', () => {
  it('renders a pronunciation card with score, weak word and practice action', () => {
    const onPracticePronunciation = vi.fn();
    mountMessage(
      {
        id: 'm-1',
        sessionId: 'session-1',
        role: 'coach',
        content: '我看了你刚才的跟读评分。',
        card: { kind: 'pronunciation', analysis },
        createdAt: 5
      },
      { onPracticePronunciation }
    );
    const text = document.body.textContent ?? '';
    expect(text).toContain('跟读评分分析');
    expect(text).toContain('综合 82 分');
    expect(text).toContain('较上次 +6 分');
    expect(text).toContain('deliberate');
    expect(text).toContain('注意 deliberate 的重音位置。');
    const button = [...document.querySelectorAll<HTMLButtonElement>('button')].find((node) =>
      node.textContent?.includes('去跟读弱项再练')
    )!;
    button.click();
    expect(onPracticePronunciation).toHaveBeenCalledWith(analysis);
  });

  it('renders writing feedback with before/after diff and lets an expression prompt prefill the composer', () => {
    const onPrefillComposer = vi.fn();
    mountMessage({
      id: 'm-2',
      sessionId: 'session-1',
      role: 'coach',
      content: '',
      card: {
        kind: 'writing_feedback',
        hintOnly: false,
        summary: '整体清楚，有个别用词可以更自然。',
        attempt: {
          id: 'w-1',
          kind: 'cet_writing',
          level: 'cet6',
          prompt: 'Final exam plan',
          text: 'Students should make a plan.',
          score: 11,
          issues: [],
          improved: 'Learners should make a plan.',
          expressions: ['make a plan'],
          createdAt: 6
        }
      },
      createdAt: 6
    });
    const text = document.body.textContent ?? '';
    expect(text).toContain('11 / 15');
    expect(text).toContain('整体清楚，有个别用词可以更自然。');
    expect(document.querySelector('.diff-body del')).not.toBeNull();
    expect(document.querySelector('.diff-body ins')).not.toBeNull();
    expect(text).toContain('make a plan');

    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';
    app = mount(CoachMessage, {
      target: document.body,
      props: {
        message: {
          id: 'm-3',
          sessionId: 'session-1',
          role: 'coach',
          content: '',
          card: {
            kind: 'expression_practice',
            promptText: '用最近收藏的表达写两句话。',
            expressions: [
              {
                id: 'e-1',
                text: 'take a break',
                meaning: '休息一下',
                example: 'Take a break when you feel stuck.',
                source: 'manual',
                createdAt: 1,
                updatedAt: 1
              }
            ]
          },
          createdAt: 7
        },
        detail,
        onPrefillComposer
      }
    });
    flushSync();
    const btn = [...document.querySelectorAll<HTMLButtonElement>('button')].find((node) =>
      node.textContent?.includes('试着造句')
    )!;
    btn.click();
    expect(onPrefillComposer).toHaveBeenCalledWith(expect.stringContaining('take a break'));
  });

  it('renders a real-data profile card with evidence toggle and recommended mode action', () => {
    const onStartMode = vi.fn();
    mountMessage(
      {
        id: 'm-4',
        sessionId: 'session-1',
        role: 'coach',
        content: '',
        card: {
          kind: 'profile',
          profile: {
            insufficientEvidence: false,
            preferredLevel: 'cet6',
            recentArticles: [],
            recentSavedWords: ['address'],
            savedExpressionCount: 2,
            writingAttempts: 1,
            recurringErrors: [],
            evidence: [{ source: 'expressions', summary: '个人表达库已积累 2 条表达', count: 2 }],
            recommendations: [
              { title: '用近期收藏表达造句练习', reason: '依据：表达库有 2 条表达', mode: 'expressions' }
            ]
          }
        },
        createdAt: 8
      },
      { onStartMode }
    );
    const toggle = [...document.querySelectorAll<HTMLButtonElement>('button')].find((node) =>
      node.textContent?.includes('查看依据')
    )!;
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    toggle.click();
    flushSync();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelector('details.profile-evidence')?.hasAttribute('open')).toBe(true);
    const start = [...document.querySelectorAll<HTMLButtonElement>('button')].find((node) =>
      node.textContent?.includes('开始表达')
    )!;
    start.click();
    expect(onStartMode).toHaveBeenCalledWith('expressions');
  });
});

describe('CoachMessage F6 pending_grade consistency', () => {
  const pendingFeedback =
    '判题服务暂时未返回有效结果，本题已标为「待判」（未计入正确率），你可以点击重试判题。';

  function pendingQuizCard(
    overrides: Record<string, unknown> = {}
  ): EnglishCoachMessage['card'] {
    return {
      kind: 'quiz_grade',
      questionId: 'q-1',
      correct: false,
      feedback: pendingFeedback,
      status: 'pending_grade',
      countedInScore: false,
      retryable: true,
      quizId: 'quiz-1',
      materialId: 'material-1',
      ...overrides
    } as unknown as EnglishCoachMessage['card'];
  }

  function makeGradeDetailWithQuiz(
    question: EnglishCoachQuizQuestion,
    quizOverrides: Partial<EnglishCoachQuizState> = {}
  ): EnglishCoachSessionDetail {
    const base = makeGradeDetail(question);
    const task = base.activeTask!;
    const quiz: EnglishCoachQuizState = { ...task.quiz!, ...quizOverrides };
    const materialId = quiz.materialId;
    const material: EnglishCoachMaterial = {
      ...base.material!,
      id: materialId
    };
    const nextTask: EnglishCoachTask = { ...task, quiz, materialId };
    return {
      ...base,
      tasks: [nextTask],
      activeTask: nextTask,
      material,
      materials: [material]
    };
  }

  it('renders pending grade card and trace summary as 待判题（未计入成绩） instead of 已完成判题', async () => {
    const onRetryGrade = vi.fn(async () => {});
    const pendingQuestion = makeGradeQuestion({
      status: 'pending_grade',
      gradeStatus: 'pending_grade',
      gradeError: 'empty_model_result',
      attempts: [
        {
          answer: 'Due to airport issues.',
          correct: false,
          feedback: pendingFeedback,
          status: 'pending_grade',
          countedInScore: false,
          createdAt: 3
        }
      ]
    });
    mountMessage(
      {
        id: 'm-grade-pending',
        sessionId: 'session-1',
        role: 'coach',
        content: pendingFeedback,
        toolCalls: [{ tool: 'manage_quiz', ok: true, summary: '已完成第 q-1 题判题' }],
        card: pendingQuizCard(),
        createdAt: 3
      },
      { detail: makeGradeDetail(pendingQuestion), onRetryGrade }
    );
    const text = document.body.textContent ?? '';
    expect(text).toContain('待判题（未计入成绩）');
    expect(text).toContain('第 q-1 题待判题（未计入成绩）');
    expect(text).toContain(pendingFeedback);
    expect(text).not.toContain('已完成第 q-1 题判题');
    expect(text).not.toContain('回答正确');
    expect(text).not.toContain('需要再注意');
    const retry = [...document.querySelectorAll<HTMLButtonElement>('button')].find((node) =>
      node.textContent?.includes('重新判题')
    );
    expect(retry).toBeTruthy();
    retry!.click();
    flushSync();
    await vi.waitFor(() =>
      expect(onRetryGrade).toHaveBeenCalledWith('q-1', { quizId: 'quiz-1', materialId: 'material-1' })
    );
  });

  it('keeps a legacy card without quiz identity as a snapshot and never retries it', () => {
    const onRetryGrade = vi.fn(async () => {});
    const pendingQuestion = makeGradeQuestion({
      status: 'pending_grade',
      gradeStatus: 'pending_grade',
      attempts: []
    });
    const legacyCard = pendingQuizCard();
    delete (legacyCard as unknown as Record<string, unknown>).quizId;
    delete (legacyCard as unknown as Record<string, unknown>).materialId;
    mountMessage(
      {
        id: 'm-grade-legacy',
        sessionId: 'session-1',
        role: 'coach',
        content: pendingFeedback,
        toolCalls: [{ tool: 'manage_quiz', ok: true, summary: '待判题（未计入成绩）' }],
        card: legacyCard,
        createdAt: 3
      },
      { detail: makeGradeDetail(pendingQuestion), onRetryGrade }
    );
    const text = document.body.textContent ?? '';
    expect(text).toContain('待判题（未计入成绩）');
    expect(text).toContain('缺少题组标识');
    expect(text).toContain('不可重试');
    expect(text).not.toContain('重新判题');
    expect([...document.querySelectorAll('button')].some((b) => b.textContent?.includes('重新判题'))).toBe(false);
    expect(onRetryGrade).not.toHaveBeenCalled();
  });

  it('does not bind an old quiz card to a new quiz that reuses question id q-1', () => {
    const onRetryGrade = vi.fn(async () => {});
    const newQuizQuestion = makeGradeQuestion({
      status: 'correct',
      gradeStatus: 'graded',
      countedInScore: true,
      attempts: [
        {
          answer: 'A different answer.',
          correct: true,
          feedback: '新题组回答正确。',
          status: 'graded',
          countedInScore: true,
          createdAt: 9
        }
      ]
    });
    const newDetail = makeGradeDetailWithQuiz(newQuizQuestion, {
      id: 'quiz-2',
      materialId: 'material-2'
    });
    mountMessage(
      {
        id: 'm-grade-old-quiz',
        sessionId: 'session-1',
        role: 'coach',
        content: pendingFeedback,
        toolCalls: [{ tool: 'manage_quiz', ok: true, summary: '待判题（未计入成绩）' }],
        card: pendingQuizCard(),
        createdAt: 3
      },
      { detail: newDetail, onRetryGrade }
    );
    const text = document.body.textContent ?? '';
    expect(text).toContain('待判题（未计入成绩）');
    expect(text).toContain(pendingFeedback);
    expect(text).not.toContain('新题组回答正确');
    expect(text).not.toContain('回答正确');
    expect(text).toContain('原题组或材料已切换');
    expect(text).toContain('已过期不可重试');
    expect([...document.querySelectorAll('button')].some((b) => b.textContent?.includes('重新判题'))).toBe(false);
    expect(onRetryGrade).not.toHaveBeenCalled();
  });

  it('reads the live question only when the card quiz identity matches the active quiz and material', () => {
    const onRetryGrade = vi.fn(async () => {});
    const pendingQuestion = makeGradeQuestion({
      status: 'pending_grade',
      gradeStatus: 'pending_grade',
      attempts: []
    });
    const sameIdOtherMaterial = makeGradeDetailWithQuiz(pendingQuestion, {
      id: 'quiz-1',
      materialId: 'material-other'
    });
    mountMessage(
      {
        id: 'm-grade-other-material',
        sessionId: 'session-1',
        role: 'coach',
        content: pendingFeedback,
        card: pendingQuizCard(),
        createdAt: 3
      },
      { detail: sameIdOtherMaterial, onRetryGrade }
    );
    expect(document.body.textContent ?? '').toContain('原题组或材料已切换');
    expect([...document.querySelectorAll('button')].some((b) => b.textContent?.includes('重新判题'))).toBe(false);
  });

  it('hides retry when the bound question is marked not retryable', () => {
    const onRetryGrade = vi.fn(async () => {});
    const pendingQuestion = makeGradeQuestion({
      status: 'pending_grade',
      gradeStatus: 'pending_grade',
      attempts: []
    });
    mountMessage(
      {
        id: 'm-grade-no-retry',
        sessionId: 'session-1',
        role: 'coach',
        content: pendingFeedback,
        card: pendingQuizCard({ retryable: false }),
        createdAt: 3
      },
      { detail: makeGradeDetail(pendingQuestion), onRetryGrade }
    );
    const text = document.body.textContent ?? '';
    expect(text).toContain('不支持重试判题');
    expect(text).not.toContain('重新判题');
    expect([...document.querySelectorAll('button')].some((b) => b.textContent?.includes('重新判题'))).toBe(false);
    expect(onRetryGrade).not.toHaveBeenCalled();
  });

  it('keeps the pending label from core even when no live quiz question is available', () => {
    mountMessage(
      {
        id: 'm-grade-no-live',
        sessionId: 'session-1',
        role: 'coach',
        content: '',
        toolCalls: [{ tool: 'manage_quiz', ok: true, summary: '已完成第 q-1 题判题' }],
        card: pendingQuizCard(),
        createdAt: 4
      },
      { detail }
    );
    const text = document.body.textContent ?? '';
    expect(text).toContain('待判题（未计入成绩）');
    expect(text).toContain(pendingFeedback);
    expect(text).not.toContain('已完成第 q-1 题判题');
    expect(text).not.toContain('重新判题');
  });

  it('reconciles a retried pending card to the graded question state and counts the retry once', () => {
    const evidence = { blockIndex: 0, quote: 'because of the long delay at the airport.' };
    const resolvedQuestion = makeGradeQuestion({
      status: 'correct',
      gradeStatus: 'graded',
      countedInScore: true,
      revealed: true,
      evidence,
      attempts: [
        {
          answer: 'Due to airport issues.',
          correct: true,
          feedback: '回答正确。',
          status: 'graded',
          countedInScore: true,
          retried: true,
          createdAt: 5
        }
      ]
    });
    const resolvedDetail = makeGradeDetail(resolvedQuestion);
    const onReplayEvidence = vi.fn();
    mountMessage(
      {
        id: 'm-grade-resolved',
        sessionId: 'session-1',
        role: 'coach',
        content: pendingFeedback,
        toolCalls: [{ tool: 'manage_quiz', ok: true, summary: '已完成第 q-1 题判题' }],
        card: pendingQuizCard(),
        createdAt: 3
      },
      { detail: resolvedDetail, onReplayEvidence }
    );
    const text = document.body.textContent ?? '';
    expect(text).toContain('回答正确');
    expect(text).toContain('回答正确。');
    expect(text).toContain('已完成第 q-1 题判题（重试成功，仅计入一次）');
    expect(text).toContain(evidence.quote);
    expect(text).not.toContain('待判题（未计入成绩）');
    expect(text).not.toContain('未计入正确率');
    expect(text).not.toContain('重新判题');
    expect(resolvedDetail.activeTask?.quiz?.gradedCount).toBe(1);
    expect(resolvedDetail.activeTask?.quiz?.correctCount).toBe(1);
    expect(resolvedQuestion.attempts).toHaveLength(1);
    const locate = [...document.querySelectorAll<HTMLButtonElement>('button')].find((node) =>
      node.textContent?.includes('定位原文')
    );
    expect(locate).toBeTruthy();
    locate!.click();
    expect(onReplayEvidence).toHaveBeenCalledWith(0, evidence.quote);
  });
});
