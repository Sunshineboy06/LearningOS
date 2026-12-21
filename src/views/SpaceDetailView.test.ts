import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { createSpace, createStudyTask, type StudySpace } from '../lib';
import SpaceDetailView from './SpaceDetailView.svelte';

let app: ReturnType<typeof mount> | null = null;
const props = (spaceId: string, initialTab?: string) => ({
  spaceId,
  initialTab,
  onBack: vi.fn(),
  onOpenArticle: vi.fn(),
  onGoSettings: vi.fn(),
  onTabChange: vi.fn(),
  onOpenLesson: vi.fn()
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

async function mountCourse(initialTab?: string) {
  const space: StudySpace = await createSpace({ name: `B2测试课程${Math.random().toString(36).slice(2, 6)}`, category: 'math' });
  const p = props(space.id, initialTab);
  app = mount(SpaceDetailView, { target: document.body, props: p });
  flushSync();
  await vi.waitFor(() => expect(document.querySelector('.course-status')).not.toBeNull());
  return { space, p };
}

describe('SpaceDetailView B2 layout', () => {
  it('shows three tabs, the course status bar and defaults to 课堂', async () => {
    const { p } = await mountCourse();
    const tabs = Array.from(document.querySelectorAll('.tab-nav .tab-btn')).map((b) =>
      b.textContent?.replace(/\s+/g, ' ').trim()
    );
    expect(tabs).toEqual(['课堂', '资料', '知识与练习']);
    expect(document.querySelector('.course-status')).not.toBeNull();
    expect(document.querySelector('.lessons')).not.toBeNull();
    expect(document.querySelector('.knowledge-tab')).toBeNull();
    expect(document.body.textContent).not.toContain('总览');
    expect(document.body.textContent).not.toContain('长期记忆');

    const materialTab = Array.from(document.querySelectorAll<HTMLButtonElement>('.tab-nav .tab-btn')).find((b) =>
      b.textContent?.includes('资料')
    )!;
    materialTab.click();
    flushSync();
    expect(p.onTabChange).toHaveBeenCalledWith('materials');

    const knowledgeTab = Array.from(document.querySelectorAll<HTMLButtonElement>('.tab-nav .tab-btn')).find((b) =>
      b.textContent?.includes('知识与练习')
    )!;
    knowledgeTab.click();
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.knowledge-tab')).not.toBeNull());
    expect(document.querySelector('.exams-tab')).not.toBeNull();
    expect(document.body.textContent).toContain('章节知识');
    expect(document.body.textContent).toContain('题库与错题');
  });

  it('maps legacy tabs: overview -> 课堂, knowledge/exams -> 知识与练习', async () => {
    await mountCourse('overview');
    expect(document.querySelector('.lessons')).not.toBeNull();
    expect(
      Array.from(document.querySelectorAll('.tab-nav .tab-btn')).find(
        (b) => b.getAttribute('aria-selected') === 'true'
      )?.textContent
    ).toContain('课堂');
    unmount(app!);

    await mountCourse('knowledge');
    await vi.waitFor(() => expect(document.querySelector('.knowledge-tab')).not.toBeNull());
    expect(document.querySelector('.exams-tab')).not.toBeNull();
    expect(
      Array.from(document.querySelectorAll('.tab-nav .tab-btn')).find(
        (b) => b.getAttribute('aria-selected') === 'true'
      )?.textContent
    ).toContain('知识与练习');
    unmount(app!);

    await mountCourse('exams');
    await vi.waitFor(() => expect(document.querySelector('.knowledge-tab')).not.toBeNull());
    expect(document.querySelector('.exams-tab')).not.toBeNull();
  });

  it('opens the planner editor from ?tab=plan and from the 本周任务 status entry', async () => {
    const { space, p } = await mountCourse('plan');
    await vi.waitFor(() => expect(document.querySelector('.planner-shell')).not.toBeNull());
    expect(document.querySelector('.planner-tab')).not.toBeNull();
    expect(document.querySelector('.lessons')).toBeNull();
    expect(document.querySelectorAll('.tab-nav .tab-btn[aria-selected="true"]').length).toBe(0);

    await vi.waitFor(() => expect(document.querySelector('.planner-head')).not.toBeNull());
    const back = Array.from(document.querySelectorAll<HTMLButtonElement>('.planner-head button')).find((b) =>
      b.textContent?.includes('返回课程')
    )!;
    back.click();
    flushSync();
    expect(p.onTabChange).toHaveBeenCalledWith('lessons');
    expect(document.querySelector('.planner-shell')).toBeNull();
    expect(document.querySelector('.lessons')).not.toBeNull();

    // Status bar week entry opens the planner; its numbers follow real planner tasks.
    // Use today's local date so this fixture stays inside the current week on any day.
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    await createStudyTask({
      spaceId: space.id,
      title: '本周复盘',
      priority: 1,
      estimatedMinutes: 20,
      dueDate: today
    });
    const week = document.querySelector<HTMLButtonElement>('.week-entry')!;
    await vi.waitFor(() => expect(week.textContent).toContain('本周复盘'));
    week.click();
    flushSync();
    expect(document.querySelector('.planner-shell')).not.toBeNull();
  });
});
