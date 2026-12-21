import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';

const api = vi.hoisted(() => ({
  aiConfigured: vi.fn(() => false),
  assembleExamMock: vi.fn(),
  generateExamQuestions: vi.fn(),
  getExamDrillQueue: vi.fn(async () => []),
  getExamPracticeOverview: vi.fn(async () => ({
    planId: 'p1',
    questionCount: 3,
    unassignedCount: 0,
    byLesson: [],
    openWrong: 0,
    masteredWrong: 0
  })),
  listDiagnosticSessions: vi.fn(async () => []),
  listExams: vi.fn(async () => []),
  listQuestions: vi.fn(),
  onExamPlansChanged: vi.fn(() => () => {}),
  onExamsChanged: vi.fn(() => () => {}),
  saveExamDraft: vi.fn(),
  startExamDiagnostic: vi.fn(),
  startMockExam: vi.fn(),
  submitDiagnosticAnswer: vi.fn(),
  submitMockExam: vi.fn(),
  submitQuestionAttempt: vi.fn()
}));

vi.mock('../../lib', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib')>();
  return { ...actual, ...api };
});

import ExamPractice from './ExamPractice.svelte';

let app: ReturnType<typeof mount> | null = null;

const settle = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
  flushSync();
};

const plan = {
  id: 'p1',
  title: '高数期末',
  date: '2099-01-01',
  kind: 'final' as const,
  spaceIds: ['sp1'],
  scopeText: '',
  lessonIds: [],
  knowledgePointIds: [],
  referenceArticleIds: [],
  stage: 'outline' as const,
  createdAt: 1,
  updatedAt: 1
};

const questions = [
  {
    id: 'q1',
    spaceId: 'sp1',
    type: 'short_answer' as const,
    prompt: '证明：数列极限的唯一性。',
    answer: '假设有两个极限，取 ϵ 得矛盾。',
    explanation: '利用 $|a_n-a|$ 与 $|a_n-b|$ 的三角不等式。',
    difficulty: 3 as const,
    createdAt: 1,
    updatedAt: 1
  },
  {
    id: 'q2',
    spaceId: 'sp1',
    type: 'short_answer' as const,
    prompt: '不在本次题组里的题。',
    answer: '略',
    difficulty: 2 as const,
    createdAt: 1,
    updatedAt: 1
  },
  {
    id: 'q3',
    spaceId: 'sp1',
    type: 'short_answer' as const,
    prompt: '证明：单调有界数列收敛。',
    answer: '上确界即极限。',
    explanation: '用确界原理。',
    difficulty: 4 as const,
    createdAt: 1,
    updatedAt: 1
  }
];

function mountSet(extra: Record<string, unknown> = {}) {
  app = mount(ExamPractice, {
    target: document.body,
    props: {
      plan,
      stage: 'diagnose' as const,
      spaceName: { sp1: '高等数学' },
      questionSet: { id: 'set-1', planId: 'p1', questionIds: ['q3', 'q1'], label: '2 道极限证明题' },
      onCloseQuestionSet: vi.fn(),
      onOpenSpace: vi.fn(),
      onGoSettings: vi.fn(),
      ...extra
    }
  });
  flushSync();
}

const button = (label: string, root: ParentNode = document) =>
  Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(
    (b) => b.textContent?.replace(/\s+/g, ' ').trim().includes(label)
  );

beforeEach(() => {
  vi.clearAllMocks();
  document.body.innerHTML = '';
  api.listQuestions.mockResolvedValue(questions);
  api.submitQuestionAttempt.mockImplementation(async (_id: string, answer: string) => ({
    correct: answer.includes('唯一'),
    scoreRatio: answer.includes('唯一') ? 1 : 0,
    feedback: answer.includes('唯一') ? '推导正确。' : '缺少关键步骤。'
  }));
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('ExamPractice question set from a study result', () => {
  it('opens exactly the returned question ids in order, one at a time, without starting a mock or generating', async () => {
    mountSet();
    await vi.waitFor(() => expect(document.body.textContent).toContain('单调有界数列收敛'));
    expect(document.body.textContent).toContain('本次题组');
    expect(document.body.textContent).toContain('2 道极限证明题');
    expect(document.body.textContent).toContain('第 1 / 2 题');
    expect(document.body.textContent).not.toContain('数列极限的唯一性');
    expect(document.body.textContent).not.toContain('不在本次题组里的题');
    expect(document.body.textContent).toContain('先作答再显示解析');

    // Explanation and reference answer stay hidden until the student submits.
    expect(document.body.textContent).not.toContain('用确界原理');
    expect(document.body.textContent).not.toContain('参考答案');

    expect(api.startExamDiagnostic).not.toHaveBeenCalled();
    expect(api.assembleExamMock).not.toHaveBeenCalled();
    expect(api.startMockExam).not.toHaveBeenCalled();
    expect(api.generateExamQuestions).not.toHaveBeenCalled();
    expect(api.submitMockExam).not.toHaveBeenCalled();
    expect(api.saveExamDraft).not.toHaveBeenCalled();
  });

  it('grades a persisted question, then reveals the explanation and advances to the next question', async () => {
    mountSet();
    await vi.waitFor(() => expect(document.body.textContent).toContain('单调有界数列收敛'));
    const textarea = document.querySelector<HTMLTextAreaElement>('textarea')!;
    textarea.value = '取上确界';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    button('提交')!.click();
    await vi.waitFor(() => expect(document.body.textContent).toContain('用确界原理'));
    expect(api.submitQuestionAttempt).toHaveBeenCalledWith('q3', '取上确界', { useAiGrading: false });
    expect(document.body.textContent).toContain('没答对');
    expect(document.body.textContent).toContain('参考答案：上确界即极限。');
    expect(document.body.textContent).toContain('解析');
    expect(document.body.textContent).toContain('下一题');
    expect(document.body.textContent).not.toContain('数列极限的唯一性');

    button('下一题')!.click();
    await vi.waitFor(() => expect(document.body.textContent).toContain('数列极限的唯一性'));
    expect(document.body.textContent).toContain('第 2 / 2 题');
    expect(document.body.textContent).not.toContain('用确界原理');

    const second = document.querySelector<HTMLTextAreaElement>('textarea')!;
    second.value = '假设两个极限则相等，得唯一性';
    second.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    button('提交')!.click();
    await vi.waitFor(() => expect(document.body.textContent).toContain('完成'));
    button('完成')!.click();
    await vi.waitFor(() => expect(document.body.textContent).toContain('这一组练完了'));
    expect(document.body.textContent).toContain('答对 1 / 2');
    expect(api.submitQuestionAttempt).toHaveBeenCalledTimes(2);
  });

  it('skips deleted questions, reports the real count, and handles a fully deleted group', async () => {
    mountSet({
      questionSet: { id: 'set-2', planId: 'p1', questionIds: ['q3', 'q-deleted'], label: '2 道题' }
    });
    await vi.waitFor(() => expect(document.body.textContent).toContain('单调有界数列收敛'));
    expect(document.body.textContent).toContain('这组题原本共 2 道，其中 1 道已从题库删除，已跳过');
    expect(document.body.textContent).toContain('第 1 / 1 题');

    if (app) unmount(app);
    document.body.innerHTML = '';
    app = null;
    mountSet({
      questionSet: { id: 'set-3', planId: 'p1', questionIds: ['q-gone-1', 'q-gone-2'], label: '2 道题' }
    });
    await vi.waitFor(() => expect(document.body.textContent).toContain('这组题已从题库中删除，没有可练习的题目'));
    expect(button('提交')).toBeUndefined();
  });

  it('returns to the conversation without touching other practice or generation flows', async () => {
    const onClose = vi.fn();
    mountSet({ onCloseQuestionSet: onClose });
    await vi.waitFor(() => expect(document.body.textContent).toContain('单调有界数列收敛'));
    button('返回对话')!.click();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(api.generateExamQuestions).not.toHaveBeenCalled();
    expect(api.startExamDiagnostic).not.toHaveBeenCalled();
  });
});
