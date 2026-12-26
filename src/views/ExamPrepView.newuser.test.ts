import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import * as lib from '../lib';
import ExamPrepView from './ExamPrepView.svelte';

let app: ReturnType<typeof mount> | null = null;

const body = () => document.body.textContent ?? '';
const wait = (fn: () => void) => vi.waitFor(fn, { timeout: 6000, interval: 20 });

function button(label: string): HTMLButtonElement {
  const node = Array.from(document.querySelectorAll('button')).find((b) => b.textContent?.includes(label));
  if (!node) throw new Error('找不到按钮 ' + label);
  return node as HTMLButtonElement;
}

function hasButton(label: string): boolean {
  return Array.from(document.querySelectorAll('button')).some((b) => b.textContent?.includes(label));
}

function setInput(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
}

function mountPlan(id: string, overrides: Partial<{
  onOpenArticle: (id: string, page?: number) => void;
  onOpenSpace: (id: string, tab?: string) => void;
  onGoSettings: (focus?: 'ai') => void;
}> = {}) {
  const props = {
    planId: id,
    create: false,
    onNavigate: vi.fn(),
    onOpenArticle: overrides.onOpenArticle ?? vi.fn(),
    onOpenSpace: overrides.onOpenSpace ?? vi.fn(),
    onGoSettings: overrides.onGoSettings ?? vi.fn()
  };
  app = mount(ExamPrepView, { target: document.body, props });
  flushSync();
  return props;
}

function fillChoiceQuestionForm(prompt: string, optA: string, optB: string) {
  button('添加第一道题').click();
  flushSync();
  const area = document.querySelector<HTMLTextAreaElement>('textarea[placeholder^="比如：一枚硬币"]');
  if (!area) throw new Error('找不到题干输入框');
  setInput(area, prompt);
  const a = document.querySelector<HTMLInputElement>('input[placeholder="选项 A 内容"]');
  const b = document.querySelector<HTMLInputElement>('input[placeholder="选项 B 内容"]');
  if (!a || !b) throw new Error('找不到选项输入框');
  setInput(a, optA);
  setInput(b, optB);
}

function submitQuestionForm(times = 1) {
  const form = document.querySelector<HTMLFormElement>('form.es-form');
  if (!form) throw new Error('找不到加题表单');
  for (let i = 0; i < times; i++) {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  }
  flushSync();
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('ExamPrepView new-user exam prep', () => {
  it('shows an honest empty state, collapses AI Q&A by default without AI, and adds the first question in place to start right away', async () => {
    const space = await lib.createSpace({ name: '概率论空库', category: 'math' });
    const plan = await lib.createExamPlan({
      title: '概率论期末',
      date: '2099-01-08',
      spaceIds: [space.id],
      scopeText: ''
    });
    const props = mountPlan(plan.id);
    await wait(() => expect(body()).toContain('这场考试还没有可用的题'));
    expect(body()).toContain('添加第一道题');
    expect(body()).toContain('导入往年卷');
    expect(body()).not.toContain('开始诊断测试');
    expect(document.querySelector('.stages')).not.toBeNull();
    // No AI configured: companion collapsed by default, manual Ice entry remains.
    expect(document.querySelector('.companion')).toBeNull();
    expect(hasButton('问 Ice')).toBe(true);
    button('问 Ice').click();
    flushSync();
    await wait(() => expect(document.querySelector('.companion')).not.toBeNull());
    expect(document.querySelector('.companion')?.textContent).toContain('Ice');
    const companionInput = document.querySelector<HTMLTextAreaElement>('[data-companion-input]');
    expect(companionInput).not.toBeNull();
    expect(companionInput?.disabled).toBe(false);
    const sendButton = Array.from(document.querySelectorAll<HTMLButtonElement>('.companion button')).find(
      (b) => b.textContent?.trim() === '发送'
    );
    expect(sendButton).toBeTruthy();
    expect(sendButton?.disabled).toBe(true);
    setInput(companionInput!, '这道题怎么复习？');
    expect(sendButton?.disabled).toBe(false);
    button('收起 Ice').click();
    flushSync();
    await wait(() => expect(document.querySelector('.companion')).toBeNull());

    fillChoiceQuestionForm('掷一枚硬币两次，至少出现一次正面的概率是多少？', '1/4', '3/4');
    // Double submit must not create two questions.
    submitQuestionForm(2);
    await wait(() => expect(body()).toContain('诊断 · 1 / 1'));
    expect(body()).toContain('掷一枚硬币两次');
    const questions = await lib.listQuestions(space.id);
    expect(questions).toHaveLength(1);
    expect(questions[0]).toMatchObject({
      prompt: '掷一枚硬币两次，至少出现一次正面的概率是多少？',
      answer: 'A',
      sourceType: 'manual'
    });
    expect((await lib.getExamPlan(plan.id))?.stage).toBe('diagnose');

    // Single-question diagnostics read as a trial, not a weak-point verdict.
    const option = Array.from(document.querySelectorAll<HTMLButtonElement>('.q-option')).find((b) =>
      b.textContent?.includes('1/4')
    );
    expect(option).toBeTruthy();
    option!.click();
    flushSync();
    button('提交').click();
    await wait(() => expect(body()).toContain('答对了'));
    button('看诊断结果').click();
    flushSync();
    await wait(() => expect(body()).toContain('诊断完成'));
    expect(body()).toContain('只做了 1 道题');
    expect(body()).not.toContain('薄弱知识点');
    expect(props.onGoSettings).not.toHaveBeenCalled();
  });

  it('keeps the five stage entries for an empty question bank and lets note-only students open 考前冲刺', async () => {
    const space = await lib.createSpace({ name: '笔记冲刺课', category: 'math' });
    await lib.createArticle({
      title: '课堂笔记',
      kind: 'text',
      spaceId: space.id,
      blocks: [{ type: 'p', text: '极限的定义与性质，连续与可导的关系。' }],
      sourceType: 'notes'
    });
    const plan = await lib.createExamPlan({
      title: '笔记期末',
      date: '2099-01-08',
      spaceIds: [space.id],
      scopeText: '第一章'
    });
    mountPlan(plan.id);
    await wait(() => expect(body()).toContain('这场考试还没有可用的题'));
    expect(document.querySelectorAll('.stages .stage')).toHaveLength(5);
    const finalStage = Array.from(document.querySelectorAll<HTMLButtonElement>('.stages .stage')).find(
      (b) => b.textContent?.includes('考前冲刺')
    );
    expect(finalStage).toBeTruthy();
    finalStage!.click();
    await wait(() => expect(body()).toContain('考前一晚复习清单'));
    expect(document.querySelector('[data-tour="exam-precap"]')).not.toBeNull();
    expect(body()).toContain('没有题库也能按课堂笔记与资料整理考前清单');
    expect((await lib.getExamPlan(plan.id))?.stage).toBe('final');
  });

  it('auto-includes unassigned manual questions in a lesson-limited exam and keeps the question in the course bank', async () => {
    const space = await lib.createSpace({ name: '范围限定课', category: 'math' });
    const lesson = await lib.createLesson({ spaceId: space.id, title: '第一讲' });
    const plan = await lib.createExamPlan({
      title: '范围限定期末',
      date: '2099-01-09',
      spaceIds: [space.id],
      lessonIds: [lesson.id],
      scopeText: '第一讲'
    });
    mountPlan(plan.id);
    await wait(() => expect(body()).toContain('这场考试还没有可用的题'));
    fillChoiceQuestionForm('极限的定义题', '选项一', '选项二');
    expect(body()).toContain('保存后会一并算进诊断范围');
    submitQuestionForm();
    await wait(() => expect(body()).toContain('诊断 · 1 / 1'));

    const questions = await lib.listQuestions(space.id);
    expect(questions).toHaveLength(1);
    expect((await lib.getExamPracticeOverview(plan.id)).questionCount).toBe(0);
    expect((await lib.getExamPracticeOverview(plan.id)).unassignedCount).toBe(1);
    expect((await lib.getExamPracticeOverview(plan.id, { includeUnassigned: true })).questionCount).toBe(1);
    expect((await lib.getExamPlan(plan.id))?.stage).toBe('diagnose');
  });

  it('restores the unassigned scope of an unfinished diagnostic after a refresh and keeps the same paper', async () => {
    const space = await lib.createSpace({ name: '限定课堂刷新课', category: 'math' });
    const lesson = await lib.createLesson({ spaceId: space.id, title: '第一讲' });
    const plan = await lib.createExamPlan({
      title: '限定课堂刷新考试',
      date: '2099-01-15',
      spaceIds: [space.id],
      lessonIds: [lesson.id],
      scopeText: '第一讲'
    });
    mountPlan(plan.id);
    await wait(() => expect(body()).toContain('这场考试还没有可用的题'));
    fillChoiceQuestionForm('刷新后保留范围的题', '选项一', '选项二');
    submitQuestionForm();
    await wait(() => expect(body()).toContain('诊断 · 1 / 1'));

    const before = await lib.listDiagnosticSessions(space.id);
    expect(before).toHaveLength(1);
    const sessionId = before[0].id;
    expect(before[0]).toMatchObject({
      status: 'in_progress',
      examPlanId: plan.id,
      includeUnassigned: true
    });

    // Simulate a page refresh: unmount and mount the same exam again.
    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';
    mountPlan(plan.id);
    await wait(() => expect(body()).toContain('继续上次诊断（0/1）'));
    expect(body()).not.toContain('纳入并开始诊断');
    expect((await lib.listDiagnosticSessions(space.id)).map((s) => s.id)).toEqual([sessionId]);

    button('继续上次诊断（0/1）').click();
    await wait(() => expect(body()).toContain('诊断 · 1 / 1'));
    expect(body()).toContain('刷新后保留范围的题');
    expect((await lib.listDiagnosticSessions(space.id)).map((s) => s.id)).toEqual([sessionId]);
    expect(await lib.listExams(space.id)).toHaveLength(0);

    const option = Array.from(document.querySelectorAll<HTMLButtonElement>('.q-option')).find((b) =>
      b.textContent?.includes('选项一')
    );
    expect(option).toBeTruthy();
    option!.click();
    flushSync();
    button('提交').click();
    await wait(() => expect(body()).toContain('答对了'));
    button('看诊断结果').click();
    flushSync();
    await wait(() => expect(body()).toContain('诊断完成'));
    expect(body()).toContain('正确率 100%');
    const after = await lib.listDiagnosticSessions(space.id);
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ id: sessionId, status: 'completed' });
  });

  it('asks before using only unassigned questions and starts when confirmed', async () => {
    const space = await lib.createSpace({ name: '未归课堂课', category: 'math' });
    const lesson = await lib.createLesson({ spaceId: space.id, title: '第一讲' });
    await lib.createQuestion({
      spaceId: space.id,
      type: 'fill_blank',
      prompt: '未归课堂的题',
      answer: '42'
    });
    const plan = await lib.createExamPlan({
      title: '未归课堂考试',
      date: '2099-01-10',
      spaceIds: [space.id],
      lessonIds: [lesson.id]
    });
    mountPlan(plan.id);
    await wait(() => expect(body()).toContain('题库里有 1 道题还没归到课堂'));
    expect(document.querySelector('.stages')).toBeNull();
    expect(hasButton('开始诊断测试')).toBe(false);
    button('纳入并开始诊断（1 题）').click();
    await wait(() => expect(body()).toContain('诊断 · 1 / 1'));
    expect((await lib.getExamPlan(plan.id))?.stage).toBe('diagnose');
  });

  it('shows the question count driven start action once questions are ready and expands stage navigation', async () => {
    const space = await lib.createSpace({ name: '有题课', category: 'math' });
    await lib.createQuestion({ spaceId: space.id, type: 'fill_blank', prompt: '题一', answer: '1' });
    await lib.createQuestion({ spaceId: space.id, type: 'fill_blank', prompt: '题二', answer: '2' });
    const plan = await lib.createExamPlan({
      title: '有题期末',
      date: '2099-01-11',
      spaceIds: [space.id]
    });
    mountPlan(plan.id);
    await wait(() => expect(body()).toContain('开始诊断（2 题）'));
    expect(body()).toContain('范围内共 2 道题');
    expect(document.querySelector('.stages')).not.toBeNull();
    button('开始诊断（2 题）').click();
    await wait(() => expect(body()).toContain('诊断 · 1 / 2'));
    expect((await lib.getExamPlan(plan.id))?.stage).toBe('diagnose');
  });

  it('prioritizes resuming an unfinished diagnostic', async () => {
    const space = await lib.createSpace({ name: '续做课', category: 'math' });
    await lib.createQuestion({ spaceId: space.id, type: 'fill_blank', prompt: '续做题', answer: '1' });
    const plan = await lib.createExamPlan({
      title: '续做期末',
      date: '2099-01-12',
      spaceIds: [space.id]
    });
    await lib.startExamDiagnostic(plan.id, { maxQuestions: 1 });
    mountPlan(plan.id);
    await wait(() => expect(body()).toContain('继续上次诊断（0/1）'));
    expect(hasButton('开始诊断（1 题）')).toBe(false);
    button('继续上次诊断（0/1）').click();
    await wait(() => expect(body()).toContain('诊断 · 1 / 1'));
    expect(body()).toContain('续做题');
  });

  it('prioritizes resuming an unsubmitted mock exam', async () => {
    const space = await lib.createSpace({ name: '续做模考课', category: 'math' });
    await lib.createQuestion({ spaceId: space.id, type: 'fill_blank', prompt: '模考题', answer: '1' });
    const plan = await lib.createExamPlan({
      title: '模考期末',
      date: '2099-01-13',
      spaceIds: [space.id]
    });
    const mock = await lib.assembleExamMock(plan.id, { questionCount: 1, durationMinutes: 30 });
    await lib.startMockExam(mock.id);
    mountPlan(plan.id);
    await wait(() => expect(body()).toContain('继续没交卷的模考'));
    button('继续没交卷的模考').click();
    await wait(() => expect(body()).toContain('已答 0 / 1'));
    expect(body()).toContain('模考题');
  });

  it('imports a past paper as a readable course material and only exposes AI on demand through onGoSettings', async () => {
    const space = await lib.createSpace({ name: '往年卷课', category: 'math' });
    const plan = await lib.createExamPlan({
      title: '往年卷期末',
      date: '2099-01-14',
      spaceIds: [space.id]
    });
    const onOpenArticle = vi.fn();
    const onGoSettings = vi.fn();
    mountPlan(plan.id, { onOpenArticle, onGoSettings });
    await wait(() => expect(body()).toContain('这场考试还没有可用的题'));

    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    expect(input).toBeTruthy();
    const file = new File(['一、选择题\n1. 求极限。'], '2024期末.txt', { type: 'text/plain' });
    Object.defineProperty(input!, 'files', { value: [file], configurable: true });
    input!.dispatchEvent(new Event('change', { bubbles: true }));
    await wait(() => expect(body()).toContain('2024期末'));
    expect(body()).toContain('已导入 1 份往年卷');
    expect(body()).not.toContain('AI 按这份卷出题');
    expect(hasButton('配置 AI 出题')).toBe(true);
    button('配置 AI 出题').click();
    expect(onGoSettings).toHaveBeenCalledWith('ai');

    button('打开阅读').click();
    const articles = await lib.listArticles({ spaceId: space.id });
    const imported = articles.find((a) => a.title === '2024期末');
    expect(imported).toBeTruthy();
    expect(imported).toMatchObject({ sourceType: 'exercise', spaceId: space.id });
    expect(onOpenArticle).toHaveBeenCalledWith(imported!.id);
  });
});
