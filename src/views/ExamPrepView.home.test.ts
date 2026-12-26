import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import * as lib from '../lib';
import { dateWithOffset } from '../components/exam/examForm';
import ExamPrepView from './ExamPrepView.svelte';

let app: ReturnType<typeof mount> | null = null;

const body = () => document.body.textContent ?? '';

function button(label: string): HTMLButtonElement {
  const node = Array.from(document.querySelectorAll('button')).find(
    (b) => b.textContent?.trim() === label
  );
  if (!node) throw new Error('找不到按钮 ' + label);
  return node as HTMLButtonElement;
}

function setInput(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
}

interface ViewProps {
  planId?: string;
  create?: boolean;
  onNavigate?: (hash: string) => void;
}

function mountView(overrides: ViewProps = {}) {
  const props = {
    planId: overrides.planId,
    create: overrides.create ?? false,
    onNavigate: overrides.onNavigate ?? vi.fn(),
    onOpenArticle: vi.fn(),
    onOpenSpace: vi.fn(),
    onGoSettings: vi.fn()
  };
  app = mount(ExamPrepView, { target: document.body, props });
  flushSync();
  return props;
}

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  for (const plan of await lib.listExamPlans()) await lib.deleteExamPlan(plan.id);
  for (const space of await lib.listSpaces()) await lib.deleteSpace(space.id);
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('ExamPrepView home', () => {
  it('shows only a simple add-exam card when empty and opens the minimal form on demand', async () => {
    mountView();
    await vi.waitFor(() => expect(body()).toContain('还没有要准备的考试'));
    expect(document.querySelector('.exam-empty-card')).not.toBeNull();
    expect(document.querySelectorAll('.exam-empty-card button')).toHaveLength(1);
    expect(document.querySelectorAll('input')).toHaveLength(0);
    expect(document.querySelectorAll('textarea')).toHaveLength(0);

    button('添加考试').click();
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.quick-exam')).not.toBeNull());
    expect(document.querySelector('.quick-exam input:not([type="date"])')).not.toBeNull();
    expect(document.querySelector('.quick-exam input[type="date"]')).not.toBeNull();
    expect(document.querySelector('[data-quick-date="today"]')).not.toBeNull();
    expect(document.querySelector('[data-quick-date="tomorrow"]')).not.toBeNull();
    expect(document.querySelector('[data-quick-date="week"]')).not.toBeNull();
    expect(document.querySelector('.quick-exam textarea')).toBeNull();
    expect(document.querySelector('.quick-exam')?.textContent).not.toContain('老师划的范围');
    const nameInput = document.querySelector<HTMLInputElement>('.quick-exam input:not([type="date"])')!;
    expect(document.activeElement).toBe(nameInput);
    expect(document.querySelector('.quick-exam')?.textContent).toContain(
      '范围、目标和要考的课堂，可以以后在备考里补。不填就默认整门课。'
    );

    button('取消').click();
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.quick-exam')).toBeNull());
    await vi.waitFor(() => expect(document.activeElement).toBe(button('添加考试')));
  });

  it('creates a minimal exam from name, date and course and enters its plan', async () => {
    const space = await lib.createSpace({ name: '高等数学', category: 'math' });
    const onNavigate = vi.fn();
    mountView({ onNavigate });
    await vi.waitFor(() => expect(body()).toContain('还没有要准备的考试'));

    button('添加考试').click();
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.quick-exam')).not.toBeNull());

    const name = document.querySelector<HTMLInputElement>('.quick-exam input:not([type="date"])')!;
    expect(name.value).toBe('高等数学 · 期末考试');
    expect(button('高等数学').getAttribute('aria-pressed')).toBe('true');

    document.querySelector<HTMLButtonElement>('[data-quick-date="tomorrow"]')!.click();
    flushSync();
    const date = document.querySelector<HTMLInputElement>('.quick-exam input[type="date"]')!;
    expect(date.value).toBe(dateWithOffset(1));

    button('创建考试').click();
    await vi.waitFor(() => expect(onNavigate).toHaveBeenCalledTimes(1));
    const plans = await lib.listExamPlans();
    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({
      title: '高等数学 · 期末考试',
      date: dateWithOffset(1),
      kind: 'final',
      spaceIds: [space.id]
    });
    expect(onNavigate).toHaveBeenCalledWith(`/exam/${encodeURIComponent(plans[0].id)}`);
  });

  it('defaults the course selection to the current course when several courses exist', async () => {
    const a = await lib.createSpace({ name: '当前高数课', category: 'math' });
    const b = await lib.createSpace({ name: '当前线代课', category: 'math' });
    lib.saveSectionRoute('spaces', `#/spaces/${b.id}?tab=exams`);
    const onNavigate = vi.fn();
    mountView({ onNavigate });
    await vi.waitFor(() => expect(body()).toContain('还没有要准备的考试'));

    button('添加考试').click();
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.quick-exam')).not.toBeNull());
    expect(button('当前高数课').getAttribute('aria-pressed')).toBe('false');
    expect(button('当前线代课').getAttribute('aria-pressed')).toBe('true');
    const name = document.querySelector<HTMLInputElement>('.quick-exam input:not([type="date"])')!;
    expect(name.value).toBe('当前线代课 · 期末考试');

    button('当前高数课').click();
    flushSync();
    expect(button('当前高数课').getAttribute('aria-pressed')).toBe('true');
    expect(name.value).toMatch(/^当前(高数|线代)课等 2 门 · 期末考试$/);

    document.querySelector<HTMLButtonElement>('[data-quick-date="tomorrow"]')!.click();
    flushSync();
    button('创建考试').click();
    await vi.waitFor(() => expect(onNavigate).toHaveBeenCalledTimes(1));
    const plans = await lib.listExamPlans();
    expect(plans).toHaveLength(1);
    expect(new Set(plans[0].spaceIds)).toEqual(new Set([a.id, b.id]));
  });

  it('supports quick and custom dates and validates missing fields', async () => {
    await lib.createSpace({ name: '校验甲课', category: 'math' });
    await lib.createSpace({ name: '校验乙课', category: 'math' });
    const onNavigate = vi.fn();
    mountView({ onNavigate });
    await vi.waitFor(() => expect(body()).toContain('还没有要准备的考试'));

    button('添加考试').click();
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.quick-exam')).not.toBeNull());
    expect(button('校验甲课').getAttribute('aria-pressed')).toBe('false');
    expect(button('校验乙课').getAttribute('aria-pressed')).toBe('false');

    button('创建考试').click();
    flushSync();
    expect(body()).toContain('先填写考试名称');
    expect(body()).toContain('先选考试日期');
    expect(body()).toContain('先选择至少一门关联课程');
    expect(await lib.listExamPlans()).toHaveLength(0);

    button('校验甲课').click();
    flushSync();
    const name = document.querySelector<HTMLInputElement>('.quick-exam input:not([type="date"])')!;
    expect(name.value).toBe('校验甲课 · 期末考试');
    setInput(name, '   ');
    const date = document.querySelector<HTMLInputElement>('.quick-exam input[type="date"]')!;
    setInput(date, dateWithOffset(3));
    button('创建考试').click();
    flushSync();
    expect(body()).toContain('先填写考试名称');
    expect(body()).not.toContain('先选择至少一门关联课程');
    expect(await lib.listExamPlans()).toHaveLength(0);

    setInput(name, '自定义日期考试');
    document.querySelector<HTMLButtonElement>('[data-quick-date="today"]')!.click();
    flushSync();
    expect(date.value).toBe(dateWithOffset(0));
    expect(document.querySelector<HTMLButtonElement>('[data-quick-date="today"]')!.getAttribute('aria-pressed')).toBe('true');
    setInput(date, '2027-03-15');
    expect(document.querySelector<HTMLButtonElement>('[data-quick-date="today"]')!.getAttribute('aria-pressed')).toBe('false');
    button('创建考试').click();
    await vi.waitFor(() => expect(onNavigate).toHaveBeenCalledTimes(1));
    const plans = await lib.listExamPlans();
    expect(plans).toHaveLength(1);
    expect(plans[0]).toMatchObject({ title: '自定义日期考试', date: '2027-03-15' });
  });

  it('shows exam name, countdown, range overview and main actions, and switches stage from the card', async () => {
    const space = await lib.createSpace({ name: '导航高数课', category: 'math' });
    const plan = await lib.createExamPlan({
      title: '高数期末考试',
      date: dateWithOffset(10),
      kind: 'midterm',
      spaceIds: [space.id],
      scopeText: '第一章 极限与连续'
    });
    const onNavigate = vi.fn();
    mountView({ onNavigate });
    await vi.waitFor(() => expect(body()).toContain('高数期末考试'));

    expect(document.querySelector('.plan-countdown [data-motion="sliding-number"]')?.getAttribute('aria-label')).toBe('10 天后');
    expect(body()).toContain('第一章 极限与连续');
    expect(body()).toContain('导航高数课');
    expect(body()).toContain('期中');
    for (const label of ['诊断', '错题训练', '模考', '考前清单']) {
      expect(button(label)).toBeTruthy();
    }
    // The current stage is shown once as the primary action, not repeated in the shortcut row.
    expect(button('梳理考点')).toBeTruthy();
    expect(
      Array.from(document.querySelectorAll('.plan-stage-shortcut')).map((b) => b.textContent?.trim())
    ).not.toContain('考点梳理');
    const titleLink = document.querySelector<HTMLAnchorElement>('.plan-title a')!;
    expect(titleLink.getAttribute('href')).toBe(`#/exam/${encodeURIComponent(plan.id)}`);

    button('诊断').click();
    await vi.waitFor(() => expect(onNavigate).toHaveBeenCalledWith(`/exam/${encodeURIComponent(plan.id)}`));
    expect((await lib.getExamPlan(plan.id))?.stage).toBe('diagnose');
    await vi.waitFor(() => expect(button('开始诊断')).toBeTruthy());
    expect(
      Array.from(document.querySelectorAll('.plan-stage-shortcut')).map((b) => b.textContent?.trim())
    ).not.toContain('诊断');
  });

  it('edits and deletes an existing plan from the home list', async () => {
    const space = await lib.createSpace({ name: '列表编辑课', category: 'math' });
    const extra = await lib.createSpace({ name: '列表另一课', category: 'math' });
    const plan = await lib.createExamPlan({
      title: '待改列表考试',
      date: dateWithOffset(5),
      kind: 'final',
      spaceIds: [space.id],
      scopeText: '保留的范围'
    });
    mountView();
    await vi.waitFor(() => expect(body()).toContain('待改列表考试'));

    button('编辑').click();
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.quick-exam')).not.toBeNull());
    const name = document.querySelector<HTMLInputElement>('.quick-exam input:not([type="date"])')!;
    const date = document.querySelector<HTMLInputElement>('.quick-exam input[type="date"]')!;
    expect(document.activeElement).toBe(name);
    expect(name.value).toBe('待改列表考试');
    expect(date.value).toBe(plan.date);
    setInput(name, '已改列表考试');
    button('小测').click();
    button('列表另一课').click();
    flushSync();
    setInput(date, '2027-05-06');
    button('保存修改').click();

    await vi.waitFor(() => expect(body()).toContain('已改列表考试'));
    await vi.waitFor(() => expect(body()).not.toContain('待改列表考试'));
    const updated = await lib.getExamPlan(plan.id);
    expect(updated).toMatchObject({
      title: '已改列表考试',
      date: '2027-05-06',
      kind: 'quiz',
      scopeText: '保留的范围'
    });
    expect(new Set(updated?.spaceIds)).toEqual(new Set([space.id, extra.id]));
    await vi.waitFor(() =>
      expect(document.activeElement?.getAttribute('data-plan-edit')).toBe(plan.id)
    );

    button('删除').click();
    flushSync();
    expect(body()).toContain('确认删除');
    await vi.waitFor(() => expect(document.activeElement).toBe(button('取消')));
    button('取消').click();
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.plan-confirm-delete')).toBeNull());
    await vi.waitFor(() =>
      expect(document.activeElement?.getAttribute('data-plan-delete')).toBe(plan.id)
    );

    button('删除').click();
    flushSync();
    await vi.waitFor(() => expect(body()).toContain('确认删除'));
    button('确认删除').click();
    await vi.waitFor(async () => expect(await lib.getExamPlan(plan.id)).toBeUndefined());
    await vi.waitFor(() => expect(body()).toContain('还没有要准备的考试'));
    expect(body()).not.toContain('已改列表考试');
  });

  it('edits and deletes an existing plan from its plan page', async () => {
    const space = await lib.createSpace({ name: '详情编辑课', category: 'math' });
    const plan = await lib.createExamPlan({
      title: '详情待改考试',
      date: dateWithOffset(6),
      kind: 'final',
      spaceIds: [space.id],
      scopeText: '范围原文',
      goal: '80 分'
    });
    const onNavigate = vi.fn();
    mountView({ planId: plan.id, onNavigate });
    await vi.waitFor(() => expect(body()).toContain('详情待改考试'));
    expect(body()).toContain('考试范围');
    expect(body()).toContain('范围原文');
    expect(body()).toContain('目标：80 分');

    button('改范围').click();
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.plan-form')).not.toBeNull());
    const titleInput = document.querySelector<HTMLInputElement>('.plan-form input:not([type="date"]):not([type="time"])')!;
    await vi.waitFor(() => expect(document.activeElement).toBe(titleInput));
    expect(titleInput.getAttribute('aria-required')).toBe('true');
    button('取消').click();
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.plan-form')).toBeNull());
    await vi.waitFor(() => expect(document.activeElement).toBe(button('改范围')));

    button('改范围').click();
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.plan-form')).not.toBeNull());
    const reopenedTitle = document.querySelector<HTMLInputElement>('.plan-form input:not([type="date"]):not([type="time"])')!;
    setInput(reopenedTitle, '详情已改考试');
    button('明天').click();
    flushSync();
    const dateInput = document.querySelector<HTMLInputElement>('.plan-form input[type="date"]')!;
    expect(dateInput.value).toBe(dateWithOffset(1));
    const form = document.querySelector<HTMLFormElement>('.plan-form')!;
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

    await vi.waitFor(async () => expect((await lib.getExamPlan(plan.id))?.title).toBe('详情已改考试'));
    await vi.waitFor(() => expect(body()).toContain('详情已改考试'));
    expect(body()).not.toContain('详情待改考试');
    expect(await lib.getExamPlan(plan.id)).toMatchObject({
      title: '详情已改考试',
      date: dateWithOffset(1),
      scopeText: '范围原文',
      goal: '80 分'
    });

    button('删除').click();
    await vi.waitFor(() => expect(onNavigate).toHaveBeenCalledWith('/exam'));
    await vi.waitFor(async () => expect(await lib.getExamPlan(plan.id)).toBeUndefined());
  });
});
