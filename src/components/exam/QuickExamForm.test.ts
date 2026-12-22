import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import type { ExamPlan, StudySpace } from '../../lib';

const api = vi.hoisted(() => ({
  createExamPlan: vi.fn(async (input: Record<string, unknown>) => ({
    id: 'plan-new',
    ...input,
    stage: 'outline',
    createdAt: 1,
    updatedAt: 1
  }))
}));
vi.mock('../../lib', () => api);

import QuickExamForm from './QuickExamForm.svelte';
import type { QuickExamPatch } from './examForm';

let app: ReturnType<typeof mount> | null = null;

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.useRealTimers();
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

function setValue(el: HTMLInputElement, value: string) {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
}

function button(label: string): HTMLButtonElement {
  const found = Array.from(document.querySelectorAll('button')).find(
    (b) => b.textContent?.trim() === label
  );
  if (!found) throw new Error('找不到按钮 ' + label);
  return found as HTMLButtonElement;
}

function quickDate(key: string): HTMLButtonElement {
  const found = document.querySelector<HTMLButtonElement>(`[data-quick-date="${key}"]`);
  if (!found) throw new Error('找不到快捷日期 ' + key);
  return found;
}

function nameInput(): HTMLInputElement {
  return document.querySelector<HTMLInputElement>('input:not([type="date"])')!;
}

function dateInput(): HTMLInputElement {
  return document.querySelector<HTMLInputElement>('input[type="date"]')!;
}

describe('QuickExamForm', () => {
  it('auto-names from the course and type, and requires a date before creating', async () => {
    const onCreated = vi.fn();
    app = mount(QuickExamForm, {
      target: document.body,
      props: { spaceId: 'sp1', spaceName: '高等数学', onCreated }
    });
    flushSync();

    const name = nameInput();
    expect(name.value).toBe('高等数学 · 期末考试');
    button('期中').click();
    flushSync();
    expect(name.value).toBe('高等数学 · 期中考试');

    button('创建考试').click();
    flushSync();
    expect(document.body.textContent).toContain('先选考试日期');
    expect(api.createExamPlan).not.toHaveBeenCalled();

    setValue(dateInput(), '2026-12-30');
    expect(document.body.textContent).not.toContain('先选考试日期');
    button('创建考试').click();
    await vi.waitFor(() => expect(api.createExamPlan).toHaveBeenCalledTimes(1));
    expect(api.createExamPlan).toHaveBeenCalledWith({
      title: '高等数学 · 期中考试',
      date: '2026-12-30',
      kind: 'midterm',
      spaceIds: ['sp1']
    });
    await vi.waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(onCreated.mock.calls[0][1]).toBe(true);
  });

  it('keeps a user-edited name when the type changes, and supports 只创建', async () => {
    const onCreated = vi.fn();
    app = mount(QuickExamForm, {
      target: document.body,
      props: { spaceId: 'sp1', spaceName: '高等数学', onCreated }
    });
    flushSync();

    const name = nameInput();
    setValue(name, '我的高数考试');
    button('小测').click();
    flushSync();
    expect(name.value).toBe('我的高数考试');

    setValue(dateInput(), '2026-12-31');
    button('只创建').click();
    await vi.waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(api.createExamPlan).toHaveBeenCalledWith({
      title: '我的高数考试',
      date: '2026-12-31',
      kind: 'quiz',
      spaceIds: ['sp1']
    });
    expect(onCreated.mock.calls[0][1]).toBe(false);
  });

  it('shows the course multi-select on the exam page and follows the selection in the name', async () => {
    const onCreated = vi.fn();
    const courses = [
      { id: 'a', name: '高数' },
      { id: 'b', name: '线代' }
    ] as StudySpace[];
    app = mount(QuickExamForm, {
      target: document.body,
      props: { courses, initialSpaceIds: ['a'], onCreated }
    });
    flushSync();

    const name = nameInput();
    expect(name.value).toBe('高数 · 期末考试');
    const linear = button('线代');
    expect(linear.getAttribute('aria-pressed')).toBe('false');
    linear.click();
    flushSync();
    expect(linear.getAttribute('aria-pressed')).toBe('true');
    expect(name.value).toBe('高数等 2 门 · 期末考试');

    setValue(dateInput(), '2027-01-05');
    button('只创建').click();
    await vi.waitFor(() => expect(api.createExamPlan).toHaveBeenCalledTimes(1));
    expect(api.createExamPlan).toHaveBeenCalledWith({
      title: '高数等 2 门 · 期末考试',
      date: '2027-01-05',
      kind: 'final',
      spaceIds: ['a', 'b']
    });
  });

  it('defaults the course selection to the current course and follows course changes', () => {
    const courses = [
      { id: 'a', name: '高数' },
      { id: 'b', name: '线代' }
    ] as StudySpace[];
    app = mount(QuickExamForm, {
      target: document.body,
      props: { courses, currentSpaceId: 'b', onCreated: vi.fn() }
    });
    flushSync();

    expect(button('高数').getAttribute('aria-pressed')).toBe('false');
    expect(button('线代').getAttribute('aria-pressed')).toBe('true');
    expect(nameInput().value).toBe('线代 · 期末考试');

    button('高数').click();
    flushSync();
    expect(nameInput().value).toBe('高数等 2 门 · 期末考试');

    button('线代').click();
    flushSync();
    expect(nameInput().value).toBe('高数 · 期末考试');
  });

  it('offers today, tomorrow and one-week date shortcuts plus a custom local date', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 22, 9, 30, 0));
    const onCreated = vi.fn();
    app = mount(QuickExamForm, {
      target: document.body,
      props: { spaceId: 'sp1', spaceName: '高等数学', onCreated }
    });
    flushSync();

    const date = dateInput();
    quickDate('today').click();
    flushSync();
    expect(date.value).toBe('2026-12-22');
    expect(quickDate('today').getAttribute('aria-pressed')).toBe('true');

    quickDate('tomorrow').click();
    flushSync();
    expect(date.value).toBe('2026-12-23');
    expect(quickDate('today').getAttribute('aria-pressed')).toBe('false');
    expect(quickDate('tomorrow').getAttribute('aria-pressed')).toBe('true');

    quickDate('week').click();
    flushSync();
    expect(date.value).toBe('2026-12-29');
    expect(quickDate('week').getAttribute('aria-pressed')).toBe('true');

    setValue(date, '2027-02-14');
    expect(quickDate('week').getAttribute('aria-pressed')).toBe('false');
    vi.useRealTimers();

    button('创建考试').click();
    await vi.waitFor(() => expect(api.createExamPlan).toHaveBeenCalledTimes(1));
    expect(api.createExamPlan).toHaveBeenCalledWith({
      title: '高等数学 · 期末考试',
      date: '2027-02-14',
      kind: 'final',
      spaceIds: ['sp1']
    });
  });

  it('shows validation messages for missing name, date and course without calling the API', () => {
    const courses = [
      { id: 'a', name: '高数' },
      { id: 'b', name: '线代' }
    ] as StudySpace[];
    const onCreated = vi.fn();
    app = mount(QuickExamForm, {
      target: document.body,
      props: { courses, onCreated }
    });
    flushSync();

    button('创建考试').click();
    flushSync();
    expect(document.body.textContent).toContain('先填写考试名称');
    expect(document.body.textContent).toContain('先选考试日期');
    expect(document.body.textContent).toContain('先选择至少一门关联课程');
    expect(api.createExamPlan).not.toHaveBeenCalled();

    button('高数').click();
    flushSync();
    expect(nameInput().value).toBe('高数 · 期末考试');
    setValue(nameInput(), '   ');
    setValue(dateInput(), '2027-01-01');
    button('创建考试').click();
    flushSync();
    expect(document.body.textContent).toContain('先填写考试名称');
    expect(document.body.textContent).not.toContain('先选择至少一门关联课程');
    expect(api.createExamPlan).not.toHaveBeenCalled();
  });

  it('clears the title error and aria-invalid once a course auto-fills a valid title', () => {
    const courses = [
      { id: 'a', name: '高数' },
      { id: 'b', name: '线代' }
    ] as StudySpace[];
    app = mount(QuickExamForm, {
      target: document.body,
      props: { courses, onCreated: vi.fn() }
    });
    flushSync();

    button('创建考试').click();
    flushSync();
    const name = nameInput();
    expect(document.body.textContent).toContain('先填写考试名称');
    expect(name.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById('quick-exam-title-error')).not.toBeNull();

    button('高数').click();
    flushSync();
    expect(name.value).toBe('高数 · 期末考试');
    expect(document.body.textContent).not.toContain('先填写考试名称');
    expect(document.getElementById('quick-exam-title-error')).toBeNull();
    expect(name.getAttribute('aria-invalid')).toBeNull();

    button('期中').click();
    flushSync();
    expect(name.value).toBe('高数 · 期中考试');
    expect(name.getAttribute('aria-invalid')).toBeNull();
  });

  it('focuses the title input on open and marks the required fields for assistive tech', () => {
    const courses = [
      { id: 'a', name: '高数' },
      { id: 'b', name: '线代' }
    ] as StudySpace[];
    app = mount(QuickExamForm, {
      target: document.body,
      props: { courses, onCreated: vi.fn() }
    });
    flushSync();

    const name = nameInput();
    expect(document.activeElement).toBe(name);
    expect(name.required).toBe(true);
    expect(name.getAttribute('aria-required')).toBe('true');
    expect(dateInput().required).toBe(true);
    expect(dateInput().getAttribute('aria-required')).toBe('true');
    expect(document.querySelector('fieldset.qe-courses')?.getAttribute('aria-required')).toBe('true');
  });

  it('explains what to do when there are no courses yet and keeps API errors visible', async () => {
    const onCreated = vi.fn();
    app = mount(QuickExamForm, {
      target: document.body,
      props: { courses: [] as StudySpace[], spaceId: undefined, onCreated }
    });
    flushSync();
    expect(document.body.textContent).toContain('还没有课程。先去「课程」建一门');
    button('创建考试').click();
    flushSync();
    expect(document.body.textContent).toContain('还没有课程，先去「课程」建一门再添加考试');
    expect(api.createExamPlan).not.toHaveBeenCalled();

    unmount(app);
    app = null;
    document.body.innerHTML = '';
    api.createExamPlan.mockRejectedValueOnce(new Error('创建失败：本地存储不可用'));
    app = mount(QuickExamForm, {
      target: document.body,
      props: { spaceId: 'sp1', spaceName: '高等数学', onCreated }
    });
    flushSync();
    setValue(dateInput(), '2027-01-03');
    button('创建考试').click();
    await vi.waitFor(() => expect(document.body.textContent).toContain('创建失败：本地存储不可用'));
    expect(onCreated).not.toHaveBeenCalled();
  });

  it('keeps an edited plan without courses unlinked instead of attaching the current course', () => {
    const courses = [
      { id: 'a', name: '高数' },
      { id: 'b', name: '线代' }
    ] as StudySpace[];
    const existing: ExamPlan = {
      id: 'p-none',
      title: '无课程考试',
      date: '2027-01-03',
      kind: 'quiz',
      spaceIds: [],
      scopeText: '',
      lessonIds: [],
      knowledgePointIds: [],
      referenceArticleIds: [],
      stage: 'outline',
      createdAt: 1,
      updatedAt: 1
    };
    app = mount(QuickExamForm, {
      target: document.body,
      props: {
        plan: existing,
        courses,
        currentSpaceId: 'a',
        updatePlan: vi.fn(),
        onUpdated: vi.fn()
      }
    });
    flushSync();
    expect(button('高数').getAttribute('aria-pressed')).toBe('false');
    expect(button('线代').getAttribute('aria-pressed')).toBe('false');
    expect(nameInput().value).toBe('无课程考试');
  });

  it('edits an existing plan with the same minimal fields and leaves advanced settings untouched', async () => {
    const courses = [
      { id: 'a', name: '高数' },
      { id: 'b', name: '线代' }
    ] as StudySpace[];
    const existing: ExamPlan = {
      id: 'p1',
      title: '高数期末',
      date: '2027-01-03',
      kind: 'final',
      spaceIds: ['a'],
      scopeText: '第一章 极限',
      lessonIds: ['l1'],
      knowledgePointIds: [],
      referenceArticleIds: [],
      stage: 'outline',
      createdAt: 1,
      updatedAt: 1
    };
    const updatePlan = vi.fn(async (id: string, patch: QuickExamPatch): Promise<ExamPlan> => ({
      ...existing,
      id,
      ...patch
    }));
    const onUpdated = vi.fn();
    app = mount(QuickExamForm, {
      target: document.body,
      props: { plan: existing, courses, updatePlan, onUpdated, onCancel: vi.fn() }
    });
    flushSync();

    expect(nameInput().value).toBe('高数期末');
    expect(dateInput().value).toBe('2027-01-03');
    expect(button('期末').getAttribute('aria-pressed')).toBe('true');
    expect(button('高数').getAttribute('aria-pressed')).toBe('true');
    expect(document.body.textContent).not.toContain('只创建');

    setValue(nameInput(), '高数期末冲刺');
    button('期中').click();
    button('线代').click();
    flushSync();
    setValue(dateInput(), '2027-01-10');
    button('保存修改').click();

    await vi.waitFor(() => expect(updatePlan).toHaveBeenCalledTimes(1));
    expect(updatePlan).toHaveBeenCalledWith('p1', {
      title: '高数期末冲刺',
      date: '2027-01-10',
      kind: 'midterm',
      spaceIds: ['a', 'b']
    });
    await vi.waitFor(() => expect(onUpdated).toHaveBeenCalledTimes(1));
    expect(onUpdated.mock.calls[0][0]).toMatchObject({
      id: 'p1',
      title: '高数期末冲刺',
      kind: 'midterm'
    });
  });
});
