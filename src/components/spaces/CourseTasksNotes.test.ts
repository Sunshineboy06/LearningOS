import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import {
  createSpace,
  createStudyTask,
  getSpace,
  listStudyTasks,
  type StudySpace
} from '../../lib';
import { db } from '../../lib/db';
import CourseTasksNotes from './CourseTasksNotes.svelte';

let app: ReturnType<typeof mount> | null = null;

beforeEach(async () => {
  await Promise.all([
    db.spaces.clear(),
    db.studyTasks.clear(),
    db.timelineEvents.clear(),
    db.trashItems.clear()
  ]);
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

function setValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
}

describe('CourseTasksNotes', () => {
  it('shows short-term tasks and teacher notes, and supports adding, completing and saving notes', async () => {
    const space: StudySpace = await createSpace({
      name: '大学物理',
      notes: '周三前交实验报告；期末不考第 7 章'
    });
    const existing = await createStudyTask({
      spaceId: space.id,
      title: '第一章作业 P12',
      dueDate: '2099-01-05',
      priority: 1
    });
    const onChanged = vi.fn();
    app = mount(CourseTasksNotes, {
      target: document.body,
      props: { space, onChanged }
    });
    flushSync();

    await vi.waitFor(() => {
      expect(document.querySelector('[data-course-tasks]')?.textContent).toContain('第一章作业 P12');
    });
    expect(document.querySelector('[data-course-notes]')?.textContent).toContain('周三前交实验报告');
    expect(document.querySelector('[data-course-tasks]')?.textContent).toContain('待办 1');

    // Quick add a homework task.
    setValue(
      document.querySelector<HTMLInputElement>('.quick-input')!,
      '周五交实验报告'
    );
    document.querySelector<HTMLFormElement>('.quick-add')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await vi.waitFor(async () => {
      const tasks = await listStudyTasks(space.id);
      expect(tasks.some((task) => task.title === '周五交实验报告')).toBe(true);
    });

    // Toggle an existing task as complete.
    document.querySelector<HTMLButtonElement>(`[data-task-id="${existing.id}"] .task-check`)!.click();
    await vi.waitFor(async () => {
      const tasks = await listStudyTasks(space.id);
      expect(tasks.find((task) => task.id === existing.id)?.status).toBe('done');
    });
    await vi.waitFor(() => {
      expect(document.querySelector(`[data-task-id="${existing.id}"]`)).toBeNull();
    });
    expect(document.querySelector('[data-course-tasks]')?.textContent).toContain('已完成 1 项');

    // Edit and save teacher notes.
    const editBtn = [...document.querySelectorAll<HTMLButtonElement>('[data-course-notes] button')].find((b) =>
      b.textContent?.includes('编辑')
    )!;
    editBtn.click();
    flushSync();
    setValue(document.querySelector<HTMLTextAreaElement>('.notes-input')!, '老师要求带计算器，下周二小测');
    const saveBtn = [...document.querySelectorAll<HTMLButtonElement>('.notes-actions button')].find((b) =>
      b.textContent?.includes('保存备注')
    )!;
    saveBtn.click();
    await vi.waitFor(async () => {
      expect((await getSpace(space.id))?.notes).toBe('老师要求带计算器，下周二小测');
    });
    await vi.waitFor(() => {
      expect(document.querySelector('[data-notes-content]')?.textContent).toContain('老师要求带计算器');
    });
    expect(onChanged).toHaveBeenCalled();
  });
});
