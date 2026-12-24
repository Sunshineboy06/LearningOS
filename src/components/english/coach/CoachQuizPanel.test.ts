import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { EnglishCoachMaterial, EnglishCoachQuizState } from '../../../lib';

const ocrMocks = vi.hoisted(() => ({ recognizeImageText: vi.fn() }));

vi.mock('../../../lib', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib')>();
  return { ...actual, recognizeImageText: ocrMocks.recognizeImageText };
});

import CoachQuizHarness from './CoachQuizHarness.svelte';

function makeQuiz(): EnglishCoachQuizState {
  return {
    id: 'quiz-1',
    materialId: 'material-1',
    examStyle: 'cet6',
    delivery: 'one_by_one',
    currentIndex: 0,
    questions: [
      {
        id: 'q-1',
        index: 1,
        kind: 'choice',
        stem: 'Why did the speaker decide to postpone the launch?',
        options: ['A. Lack of funding', 'B. Safety review', 'C. Market shift', 'D. Staff shortage'],
        attempts: [],
        status: 'unanswered'
      },
      {
        id: 'q-2',
        index: 2,
        kind: 'open',
        stem: 'What is the main idea of the last paragraph?',
        attempts: [],
        status: 'unanswered'
      }
    ],
    createdAt: 1,
    updatedAt: 1
  };
}

let app: ReturnType<typeof mount> | null = null;

function mountQuiz(overrides: {
  initialQuiz?: EnglishCoachQuizState;
  material?: EnglishCoachMaterial | null;
  pendingGrades?: Record<string, string>;
  onHint?: ReturnType<typeof vi.fn>;
  onSubmit?: ReturnType<typeof vi.fn>;
  onRetryGrade?: ReturnType<typeof vi.fn>;
  onReplayEvidence?: ReturnType<typeof vi.fn>;
} = {}) {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  app = mount(CoachQuizHarness, {
    target: document.body,
    props: {
      initialQuiz: overrides.initialQuiz ?? makeQuiz(),
      material: overrides.material,
      pendingGrades: overrides.pendingGrades ?? {},
      onHint: overrides.onHint ?? vi.fn(),
      onSubmit: overrides.onSubmit ?? vi.fn(),
      onRetryGrade: overrides.onRetryGrade,
      onReplayEvidence: overrides.onReplayEvidence
    }
  });
  flushSync();
}

function click(el: Element) {
  (el as HTMLElement).click();
  flushSync();
}

function button(label: string): HTMLButtonElement {
  const found = [...document.querySelectorAll<HTMLButtonElement>('button')].find((node) =>
    node.textContent?.includes(label)
  );
  if (!found) throw new Error(`找不到按钮：${label}`);
  return found;
}

function text(): string {
  return document.body.textContent ?? '';
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('CoachQuizPanel', () => {
  it('hides answers and explanations until grading, then reveals the evidence and next question', async () => {
    const onHint = vi.fn(async () => {
      const quiz = makeQuiz();
      quiz.questions[0].hint = '留意转折后的 safety review。';
      quiz.questions[0].status = 'hinted';
      return quiz;
    });
    const onReplayEvidence = vi.fn();
    let answer = '';
    const onSubmit = vi.fn(async (questionId: string, submitted: string) => {
      answer = submitted;
      const quiz = makeQuiz();
      quiz.questions[0] = {
        ...quiz.questions[0],
        status: 'correct',
        revealed: true,
        explanation: '原文明确提到 safety review。',
        evidence: { blockIndex: 2, quote: 'The launch was postponed for a safety review.' },
        attempts: [{ answer: submitted, correct: true, feedback: '回答正确（B）！', createdAt: 2 }]
      };
      quiz.currentIndex = 1;
      return quiz;
    });
    mountQuiz({ onHint, onSubmit, onReplayEvidence });

    expect(text()).toContain('Why did the speaker decide to postpone the launch?');
    expect(text()).toContain('第 1 题');
    expect(text()).toContain('Safety review');
    expect(text()).not.toContain('原文明确提到');
    expect(text()).not.toContain('The launch was postponed for a safety review.');
    expect(text()).not.toContain('下一题');

    click(button('给点提示'));
    await vi.waitFor(() => expect(onHint).toHaveBeenCalledWith('q-1'));
    await vi.waitFor(() => expect(text()).toContain('留意转折后的 safety review。'));
    expect(text()).not.toContain('原文明确提到');

    click(button('Safety review'));
    expect(document.querySelector('.quiz-option.is-selected')?.textContent).toContain('Safety review');
    click(button('提交答案'));
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledWith('q-1', 'B'));
    expect(answer).toBe('B');
    await vi.waitFor(() => expect(text()).toContain('回答正确'));
    expect(text()).toContain('原文明确提到 safety review。');
    expect(text()).toContain('The launch was postponed for a safety review.');
    expect(document.querySelector('.quiz-option.is-correct')?.textContent).toContain('Safety review');

    click(button('定位原文'));
    expect(onReplayEvidence).toHaveBeenCalledWith(2, 'The launch was postponed for a safety review.');
    click(button('下一题'));
    expect(text()).toContain('What is the main idea of the last paragraph?');
    expect(text()).toContain('第 2 题');
    expect(document.querySelector('.quiz-open-field textarea')).not.toBeNull();
  });

  it('keeps a pre-generated hint hidden until the learner asks for it', () => {
    const quiz = makeQuiz();
    quiz.questions[0].hint = '留意转折后的 safety review。';
    document.body.innerHTML = '';
    app = mount(CoachQuizHarness, {
      target: document.body,
      props: {
        initialQuiz: quiz,
        onHint: vi.fn(async () => quiz),
        onSubmit: vi.fn()
      }
    });
    flushSync();
    expect(text()).toContain('Why did the speaker decide to postpone the launch?');
    expect(text()).not.toContain('留意转折后的 safety review。');
    expect(button('给点提示')).toBeTruthy();
  });

  it('keeps a wrong attempt on screen with feedback and allows another try or skipping to the next question', async () => {
    let attempts = 0;
    const onSubmit = vi.fn(async (questionId: string, submitted: string) => {
      attempts += 1;
      const quiz = makeQuiz();
      quiz.questions[0] = {
        ...quiz.questions[0],
        status: attempts === 1 ? 'incorrect' : 'correct',
        revealed: true,
        explanation: '正确答案是 B。',
        evidence: { blockIndex: 1, quote: 'The safety review delayed the launch.' },
        attempts: [
          { answer: submitted, correct: attempts > 1, feedback: attempts === 1 ? '这题选 A 不太准确，正确答案是 B。' : '回答正确（B）！', createdAt: attempts }
        ]
      };
      quiz.currentIndex = 1;
      return quiz;
    });
    mountQuiz({ onSubmit });

    click(button('Lack of funding'));
    click(button('提交答案'));
    await vi.waitFor(() => expect(text()).toContain('这题选 A 不太准确'));
    expect(text()).toContain('Why did the speaker decide to postpone the launch?');
    expect(text()).toContain('再交一次');
    expect(button('先看下一题')).toBeTruthy();

    click(button('Safety review'));
    click(button('再交一次'));
    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(text()).toContain('回答正确'));
    expect(text()).toContain('下一题');
  });

  it('recognizes a handwritten open answer and submits it for grading directly', async () => {
    const quiz = makeQuiz();
    quiz.currentIndex = 1;
    ocrMocks.recognizeImageText.mockResolvedValueOnce({ text: '  Sleep helps memory.  ' });
    let submitted = '';
    const onSubmit = vi.fn(async (_questionId: string, answer: string) => {
      submitted = answer;
      return quiz;
    });
    mountQuiz({ initialQuiz: quiz, onSubmit });

    const trigger = button('传图判题');
    const input = trigger.closest('.image-ocr')!.querySelector<HTMLInputElement>('input[type=file]')!;
    const file = new File(['fake-image'], 'answer.jpg', { type: 'image/jpeg' });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change', { bubbles: true }));

    await vi.waitFor(() => expect(onSubmit).toHaveBeenCalledWith('q-2', 'Sleep helps memory.'));
    expect(submitted).toBe('Sleep helps memory.');
    expect(ocrMocks.recognizeImageText).toHaveBeenCalledWith(
      expect.any(File),
      expect.objectContaining({ hint: '简答题的手写或打印答案' })
    );
    expect(document.querySelector<HTMLTextAreaElement>('.quiz-open-field textarea')!.value).toBe(
      'Sleep helps memory.'
    );
  });

  it('shows pending_grade as ungraded, excludes it from the score and retries with the saved answer', async () => {
    const quiz = makeQuiz();
    quiz.currentIndex = 1;
    quiz.gradedCount = 0;
    quiz.correctCount = 0;
    quiz.pendingGradeCount = 1;
    quiz.questions[1] = {
      ...quiz.questions[1],
      status: 'pending_grade',
      gradeStatus: 'pending_grade',
      gradeError: 'invalid_grade_payload',
      countedInScore: false,
      attempts: [
        {
          answer: 'Because of the long delay.',
          correct: false,
          feedback: '判题结果暂不可用，本题保留为待判。',
          status: 'pending_grade',
          countedInScore: false,
          createdAt: 2
        }
      ]
    };
    const onSubmit = vi.fn();
    const onRetryGrade = vi.fn(async () => {});
    mountQuiz({ initialQuiz: quiz, onSubmit, onRetryGrade });

    expect(text()).toContain('待判');
    expect(text()).toContain('判题结果暂不可用，本题保留为待判。');
    expect(text()).toContain('已判 0 / 2 · 答对 0 · 待判 1');
    expect(document.querySelector<HTMLTextAreaElement>('.quiz-open-field textarea')?.value).toBe(
      'Because of the long delay.'
    );
    expect(button('重新判题')).toBeTruthy();

    click(button('重新判题'));
    await vi.waitFor(() => expect(onRetryGrade).toHaveBeenCalledWith('q-2'));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('validates quoted evidence against the material and listening scope before showing or locating it', () => {
    const material: EnglishCoachMaterial = {
      id: 'material-1',
      sessionId: 'session-1',
      title: 'Passage',
      sourceType: 'text',
      blocks: [
        { type: 'p', text: 'PRIVATE FIRST block text.' },
        { type: 'p', text: 'The launch was postponed for a safety review.' }
      ],
      createdAt: 1
    };
    const quiz = makeQuiz();
    quiz.blockRange = { startBlock: 1, endBlock: 1 };
    quiz.questions[0] = {
      ...quiz.questions[0],
      status: 'correct',
      revealed: true,
      evidence: { blockIndex: 0, quote: 'PRIVATE FIRST block text.' },
      attempts: [{ answer: 'B', correct: true, feedback: '回答正确（B）！', createdAt: 2 }]
    };
    const onReplayEvidence = vi.fn();
    mountQuiz({ initialQuiz: quiz, material, onReplayEvidence });
    expect(text()).toContain('原文依据未能核验');
    expect(text()).toContain('不在本次听力范围内');
    expect(text()).not.toContain('定位原文');

    const secondQuiz = makeQuiz();
    secondQuiz.blockRange = { startBlock: 1, endBlock: 1 };
    secondQuiz.questions[0] = {
      ...secondQuiz.questions[0],
      status: 'correct',
      revealed: true,
      evidence: { blockIndex: 1, quote: 'Invented quote.' },
      attempts: [{ answer: 'B', correct: true, feedback: '回答正确（B）！', createdAt: 2 }]
    };
    mountQuiz({ initialQuiz: secondQuiz, material, onReplayEvidence });
    expect(text()).toContain('原文依据未能核验');
    expect(text()).toContain('未在对应段落原文中找到');
    expect(text()).not.toContain('Invented quote.');

    const goodQuiz = makeQuiz();
    goodQuiz.blockRange = { startBlock: 1, endBlock: 1 };
    goodQuiz.questions[0] = {
      ...goodQuiz.questions[0],
      status: 'correct',
      revealed: true,
      evidence: { blockIndex: 1, quote: 'The launch was postponed for a safety review.' },
      attempts: [{ answer: 'B', correct: true, feedback: '回答正确（B）！', createdAt: 2 }]
    };
    mountQuiz({ initialQuiz: goodQuiz, material, onReplayEvidence });
    expect(text()).toContain('原文依据 · 第 2 段');
    click(button('定位原文'));
    expect(onReplayEvidence).toHaveBeenCalledWith(1, 'The launch was postponed for a safety review.');
  });
});
