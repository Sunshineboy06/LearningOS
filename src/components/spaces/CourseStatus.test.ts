import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';

type Task = {
  id: string;
  spaceId: string;
  title: string;
  priority: number;
  estimatedMinutes: number;
  dueDate: string;
  status: 'todo' | 'doing' | 'done' | 'skipped';
  sourceType: 'manual';
  createdAt: number;
  updatedAt: number;
};

const api = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  return {
    listeners,
    formatLocalDate: () => '2026-12-18',
    createExamPlan: vi.fn(async (input: Record<string, unknown>) => ({
      id: 'new-plan',
      ...input,
      stage: 'outline',
      createdAt: 1,
      updatedAt: 1
    })),
    listWeekCalendar: vi.fn(),
    onPlannerChanged: vi.fn((cb: () => void) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    })
  };
});
vi.mock('../../lib', () => api);

import CourseStatus from './CourseStatus.svelte';

const task = (id: string, title: string, status: Task['status']): Task => ({
  id,
  spaceId: 'sp1',
  title,
  priority: 2,
  estimatedMinutes: 30,
  dueDate: '2026-12-18',
  status,
  sourceType: 'manual',
  createdAt: 1,
  updatedAt: 1
});

const calendar = (tasks: Task[]) => ({
  spaceId: 'sp1',
  startDate: '2026-12-14',
  endDate: '2026-12-20',
  dates: ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20'],
  days: {
    '2026-12-14': [],
    '2026-12-15': [],
    '2026-12-16': [],
    '2026-12-17': [],
    '2026-12-18': tasks,
    '2026-12-19': [],
    '2026-12-20': []
  },
  unscheduled: [],
  outsideRange: []
});

const plan = {
  id: 'p1',
  title: '概率论期末',
  date: '2026-12-30',
  kind: 'final' as const,
  spaceIds: ['sp1'],
  scopeText: '第 1–6 章',
  lessonIds: [],
  knowledgePointIds: [],
  referenceArticleIds: [],
  stage: 'drill' as const,
  createdAt: 1,
  updatedAt: 1
};

let app: ReturnType<typeof mount> | null = null;

beforeEach(() => {
  vi.clearAllMocks();
  api.listeners.clear();
  api.listWeekCalendar.mockResolvedValue(
    calendar([
      task('t1', '做第三章例题', 'done'),
      task('t2', '整理第 3 讲笔记', 'todo'),
      task('t3', '复盘贝叶斯公式', 'todo')
    ])
  );
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('CourseStatus', () => {
  it('shows mastery, the A1 exam card and the week task entry, and opens the planner on click', async () => {
    const onOpenPlanner = vi.fn();
    app = mount(CourseStatus, {
      target: document.body,
      props: {
        spaceId: 'sp1',
        spaceName: '概率论与数理统计',
        mastery: 62.4,
        stats: { knowledgeCount: 12, weakKnowledgeCount: 3, openWrongQuestionsCount: 4 } as never,
        plans: [plan],
        selected: plan,
        choose: vi.fn(),
        onOpenPlanner
      }
    });
    flushSync();
    await vi.waitFor(() => expect(document.body.textContent).toContain('1 / 3'));

    const mastery = document.querySelector('.mastery-card')!;
    expect(mastery.textContent).toContain('62%');
    expect(mastery.textContent).toContain('12 个知识点 · 3 个薄弱');
    expect(document.body.textContent).toContain('概率论期末');
    expect(document.body.textContent).toContain('现在在：专项训练');
    expect(document.body.textContent).toContain('还有 4 道错题没掌握');

    const week = document.querySelector<HTMLButtonElement>('.week-entry')!;
    expect(week.getAttribute('aria-label')).toContain('本周任务 1 / 3');
    expect(week.textContent).toContain('做第三章例题');
    expect(week.textContent).toContain('整理第 3 讲笔记');
    expect(week.textContent).not.toContain('复盘贝叶斯公式');
    week.click();
    expect(onOpenPlanner).toHaveBeenCalledTimes(1);
  });

  it('shows a setup guide instead of a 0% mastery card when there are fewer than 3 knowledge points', async () => {
    const onOpenTab = vi.fn();
    app = mount(CourseStatus, {
      target: document.body,
      props: {
        spaceId: 'sp1',
        spaceName: '概率论与数理统计',
        mastery: 0,
        stats: { knowledgeCount: 2, weakKnowledgeCount: 0, materialsTotal: 1, openWrongQuestionsCount: 0 } as never,
        plans: [plan],
        selected: plan,
        choose: vi.fn(),
        onOpenPlanner: vi.fn(),
        onOpenTab
      }
    });
    flushSync();
    await vi.waitFor(() => expect(document.body.textContent).toContain('先攒几个知识点'));

    expect(document.querySelector('.mastery-card')).toBeNull();
    expect(document.querySelector('[aria-label^="综合掌握度"]')).toBeNull();
    expect(document.body.textContent).not.toContain('0%');
    expect(document.body.textContent).toContain('目前只有 2 个知识点');
    const guide = document.querySelector('.mastery-guide')!;
    const buttons = [...guide.querySelectorAll<HTMLButtonElement>('button')];
    buttons.find((b) => b.textContent?.includes('建知识点'))!.click();
    expect(onOpenTab).toHaveBeenCalledWith('knowledge');
    buttons.find((b) => b.textContent?.includes('开始第一讲'))!.click();
    expect(onOpenTab).toHaveBeenCalledWith('lessons');
  });

  it('shows the empty week state when there are no tasks (skipped tasks do not count)', async () => {
    const onOpenPlanner = vi.fn();
    app = mount(CourseStatus, {
      target: document.body,
      props: {
        spaceId: 'sp1',
        spaceName: '线性代数',
        mastery: 0,
        stats: { knowledgeCount: 0, weakKnowledgeCount: 0, openWrongQuestionsCount: 0 } as never,
        plans: [],
        choose: vi.fn(),
        onOpenPlanner
      }
    });
    flushSync();
    await vi.waitFor(() => expect(document.body.textContent).toContain('本周还没有排任务'));
    expect(document.querySelector('.week-entry')?.textContent).toContain('去排任务');
    expect(document.body.textContent).toContain('这门课还没有考试');
    expect(document.querySelector('.course-status')?.classList.contains('is-blank')).toBe(true);
    expect(document.querySelector('.mastery-card')).toBeNull();

    // Skipped tasks are ignored; a planner change refreshes the entry.
    api.listWeekCalendar.mockResolvedValue(calendar([task('t4', '跳过的事', 'skipped')]));
    api.listeners.forEach((cb) => cb());
    await vi.waitFor(() => expect(api.listWeekCalendar).toHaveBeenCalledTimes(2));
    flushSync();
    expect(document.body.textContent).toContain('本周还没有排任务');
    expect(document.body.textContent).not.toContain('跳过的事');
    expect(document.querySelector('.week-entry')?.textContent).not.toContain('复盘贝叶斯公式');
  });
});
