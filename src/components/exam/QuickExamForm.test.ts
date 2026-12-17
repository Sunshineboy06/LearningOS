import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';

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

let app: ReturnType<typeof mount> | null = null;

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(() => {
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

describe('QuickExamForm', () => {
  it('auto-names from the course and type, and requires a date before creating', async () => {
    const onCreated = vi.fn();
    app = mount(QuickExamForm, {
      target: document.body,
      props: { spaceId: 'sp1', spaceName: '高等数学', onCreated }
    });
    flushSync();

    const name = document.querySelector<HTMLInputElement>('input:not([type="date"])')!;
    expect(name.value).toBe('高等数学 期末');
    button('期中').click();
    flushSync();
    expect(name.value).toBe('高等数学 期中');

    button('创建并去备考').click();
    flushSync();
    expect(document.body.textContent).toContain('先选考试日期');
    expect(api.createExamPlan).not.toHaveBeenCalled();

    const date = document.querySelector<HTMLInputElement>('input[type="date"]')!;
    setValue(date, '2026-12-30');
    expect(document.body.textContent).not.toContain('先选考试日期');
    button('创建并去备考').click();
    await vi.waitFor(() => expect(api.createExamPlan).toHaveBeenCalledTimes(1));
    expect(api.createExamPlan).toHaveBeenCalledWith({
      title: '高等数学 期中',
      date: '2026-12-30',
      kind: 'midterm',
      spaceIds: ['sp1'],
      scopeText: ''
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

    const name = document.querySelector<HTMLInputElement>('input:not([type="date"])')!;
    setValue(name, '我的高数考试');
    button('小测').click();
    flushSync();
    expect(name.value).toBe('我的高数考试');

    setValue(document.querySelector<HTMLInputElement>('input[type="date"]')!, '2026-12-31');
    button('只创建').click();
    await vi.waitFor(() => expect(onCreated).toHaveBeenCalledTimes(1));
    expect(api.createExamPlan).toHaveBeenCalledWith({
      title: '我的高数考试',
      date: '2026-12-31',
      kind: 'quiz',
      spaceIds: ['sp1'],
      scopeText: ''
    });
    expect(onCreated.mock.calls[0][1]).toBe(false);
  });

  it('shows the course multi-select on the exam page and follows the selection in the name', async () => {
    const onCreated = vi.fn();
    const courses = [
      { id: 'a', name: '高数' },
      { id: 'b', name: '线代' }
    ] as never;
    app = mount(QuickExamForm, {
      target: document.body,
      props: { courses, initialSpaceIds: ['a'], onCreated }
    });
    flushSync();

    const name = document.querySelector<HTMLInputElement>('input:not([type="date"])')!;
    expect(name.value).toBe('高数 期末');
    const linear = button('线代');
    expect(linear.getAttribute('aria-pressed')).toBe('false');
    linear.click();
    flushSync();
    expect(linear.getAttribute('aria-pressed')).toBe('true');
    expect(name.value).toBe('高数等 2 门 期末');

    setValue(document.querySelector<HTMLInputElement>('input[type="date"]')!, '2027-01-05');
    button('只创建').click();
    await vi.waitFor(() => expect(api.createExamPlan).toHaveBeenCalledTimes(1));
    expect(api.createExamPlan).toHaveBeenCalledWith({
      title: '高数等 2 门 期末',
      date: '2027-01-05',
      kind: 'final',
      spaceIds: ['a', 'b'],
      scopeText: ''
    });
  });
});
