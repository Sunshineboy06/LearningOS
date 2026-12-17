import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';

const api = vi.hoisted(() => ({
  formatLocalDate: () => '2026-12-18',
  createExamPlan: vi.fn(async (input: Record<string, unknown>) => ({
    id: 'new-plan',
    ...input,
    stage: 'outline',
    createdAt: 1,
    updatedAt: 1
  }))
}));
vi.mock('../../lib', () => api);

import CourseExamCard from './CourseExamCard.svelte';

type Plan = {
  id: string;
  title: string;
  date: string;
  time?: string;
  kind: 'quiz' | 'midterm' | 'final' | 'other';
  spaceIds: string[];
  scopeText: string;
  lessonIds: string[];
  knowledgePointIds: string[];
  referenceArticleIds: string[];
  stage: 'outline' | 'diagnose' | 'drill' | 'mock' | 'final';
  createdAt: number;
  updatedAt: number;
};

const basePlan = (over: Partial<Plan> = {}): Plan => ({
  id: 'p1',
  title: '高数期末',
  date: '2026-12-30',
  kind: 'final',
  spaceIds: ['sp1'],
  scopeText: '第 1–6 章，不考 4.3 节和附录里那些比较偏的内容',
  lessonIds: [],
  knowledgePointIds: [],
  referenceArticleIds: [],
  stage: 'outline',
  createdAt: 1,
  updatedAt: 1,
  ...over
});

let app: ReturnType<typeof mount> | null = null;
afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('CourseExamCard', () => {
  it('shows the dashed empty state and expands the quick form in place', () => {
    app = mount(CourseExamCard, {
      target: document.body,
      props: { spaceId: 'sp1', spaceName: '高等数学', plans: [], choose: vi.fn() }
    });
    flushSync();
    expect(document.body.textContent).toContain('这门课还没有考试');
    expect(document.body.textContent).toContain('老师说了考试时间就加上，平时照常学。');
    const add = Array.from(document.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('添加考试')
    )!;
    add.click();
    flushSync();
    expect(document.querySelector('form.quick-exam')).not.toBeNull();
    expect(document.body.textContent).toContain('范围、目标和要考的课堂，可以以后在备考里补。不填就默认整门课。');
    const cancel = Array.from(document.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === '取消'
    )!;
    cancel.click();
    flushSync();
    expect(document.querySelector('form.quick-exam')).toBeNull();
    expect(document.body.textContent).toContain('这门课还没有考试');
  });

  it('shows countdown, stage, gap hint, five progress segments and the exam link', () => {
    const plan = basePlan({ stage: 'drill' });
    app = mount(CourseExamCard, {
      target: document.body,
      props: {
        spaceId: 'sp1',
        spaceName: '高等数学',
        plans: [plan],
        selected: plan,
        choose: vi.fn(),
        stats: { openWrongQuestionsCount: 4 } as never
      }
    });
    flushSync();
    expect(document.body.textContent).toContain('12');
    expect(document.body.textContent).toContain('天后');
    expect(document.body.textContent).toContain('高数期末');
    expect(document.body.textContent).toContain('现在在：专项训练');
    expect(document.body.textContent).toContain('还有 4 道错题没掌握');
    expect(document.body.textContent).toContain('范围：第 1–6 章');
    const segments = document.querySelectorAll('.exam-seg');
    expect(segments.length).toBe(5);
    expect(document.querySelectorAll('.exam-seg.is-done').length).toBe(2);
    expect(document.querySelectorAll('.exam-seg.is-current').length).toBe(1);
    const link = document.querySelector<HTMLAnchorElement>('a.exam-go')!;
    expect(link.getAttribute('href')).toBe('#/exam/p1');
    expect(link.textContent?.trim()).toBe('继续备考');
  });

  it('marks finished exams in the switcher and shows 今天 / 已结束 states', () => {
    const upcoming = basePlan({ id: 'p1', title: '高数期末', date: '2026-12-18' });
    const ended = basePlan({ id: 'p2', title: '高数月考', date: '2026-12-01' });
    const choose = vi.fn();
    app = mount(CourseExamCard, {
      target: document.body,
      props: {
        spaceId: 'sp1',
        spaceName: '高等数学',
        plans: [ended, upcoming],
        selected: upcoming,
        choose
      }
    });
    flushSync();
    expect(document.body.textContent).toContain('今天');
    const select = document.querySelector<HTMLSelectElement>('select[aria-label="切换考试"]')!;
    const options = Array.from(select.options).map((o) => o.textContent?.trim());
    expect(options).toEqual([
      '高数月考 · 2026-12-01（已结束）',
      '高数期末 · 2026-12-18'
    ]);
    expect(document.body.textContent).not.toContain('还有');
    select.value = 'p2';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    expect(choose).toHaveBeenCalledWith('p2');
    unmount(app);
    app = mount(CourseExamCard, {
      target: document.body,
      props: {
        spaceId: 'sp1',
        spaceName: '高等数学',
        plans: [ended],
        selected: ended,
        choose
      }
    });
    flushSync();
    expect(document.body.textContent).toContain('已结束');
    expect(document.querySelector('select[aria-label="切换考试"]')).toBeNull();
  });
});
