import { mount, unmount } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../lib/db';
import { internalPrefix } from '../lib/storage/api';
import { saveIceResume } from '../lib/ice/resume';
import * as lib from '../lib';
import type { AppNotification } from '../lib/types';
import { readEnglishCoachHandoff } from '../components/english/coach/handoff';
import NotificationsView, { resolveNotificationRoute } from './NotificationsView.svelte';

function makeNotif(partial: Partial<AppNotification>): AppNotification {
  return {
    id: partial.id ?? 'n-1',
    type: partial.type ?? 'review_due',
    level: partial.level ?? 'info',
    title: partial.title ?? '提醒标题',
    message: partial.message ?? '提醒内容',
    read: partial.read ?? false,
    createdAt: partial.createdAt ?? Date.now(),
    ...partial
  };
}

let view: Record<string, unknown> | undefined;

beforeEach(async () => {
  await Promise.all(db.tables.map((table) => table.clear()));
  sessionStorage.clear();
  document.body.innerHTML = '';
});

afterEach(() => {
  if (view) {
    unmount(view);
    view = undefined;
  }
});

describe('NotificationsView resolveNotificationRoute & legacy fallback', () => {
  it('resolves legacy review_due without actionRoute or bare #/review by dedupeKey and text cues', () => {
    expect(
      resolveNotificationRoute(
        makeNotif({
          type: 'review_due',
          dedupeKey: 'review_due_words:2026-12-20',
          title: '待复习'
        })
      )
    ).toBe('#/review?tab=words');

    expect(
      resolveNotificationRoute(
        makeNotif({
          type: 'review_due',
          dedupeKey: 'review_due_cards:2026-12-20',
          title: '待复习'
        })
      )
    ).toBe('#/review?tab=cards');

    expect(
      resolveNotificationRoute(
        makeNotif({
          type: 'review_due',
          dedupeKey: 'review_due:2026-12-19',
          title: '今日有 4 张知识闪卡待复习',
          message: '请及时巩固',
          actionRoute: '#/review'
        })
      )
    ).toBe('#/review?tab=cards');

    expect(
      resolveNotificationRoute(
        makeNotif({
          type: 'review_due',
          dedupeKey: 'review_due:2026-12-19',
          title: '今日有 3 个英语生词待复习',
          message: '包含 3 个生词'
        })
      )
    ).toBe('#/review?tab=words');
  });

  it('normalizes legacy actionRoute strings and guards against malformed JSON targets without dropping to Today', () => {
    expect(
      resolveNotificationRoute(
        makeNotif({
          type: 'review_due',
          spaceId: 'sp 1',
          actionRoute: '#/spaces/sp%201?tab=flashcards'
        })
      )
    ).toBe('#/review?tab=cards&space=sp%201');

    expect(
      resolveNotificationRoute(
        makeNotif({
          type: 'task_due',
          spaceId: 'sp/1',
          actionRoute: '{"bad":"json"}'
        })
      )
    ).toBe('#/spaces/sp%2F1?tab=plan');

    expect(
      resolveNotificationRoute(
        makeNotif({
          type: 'custom' as AppNotification['type'],
          spaceId: 'sp-2',
          actionRoute: '#/chat/sess-9'
        })
      )
    ).toBe('#/spaces/sp-2?tab=chat&session=sess-9');
  });

  it('mounts NotificationsView and opens legacy review_due alerts without landing on bare #/review', async () => {
    const now = Date.now();
    // Put a due flashcard and a due word so runRefresh stays friendly or keeps legacy row readable before refresh
    await db.notifications.bulkAdd([
      {
        id: 'legacy-card-notif',
        type: 'review_due',
        level: 'info',
        title: '有 2 张知识卡片到期',
        message: '来自课程复习',
        read: false,
        dismissed: false,
        dedupeKey: 'custom_card_alert:1',
        createdAt: now - 1000
      },
      {
        id: 'legacy-word-notif',
        type: 'review_due',
        level: 'info',
        title: '有 5 个生词等待巩固',
        message: '请尽快复习',
        actionRoute: '#/review',
        read: false,
        dismissed: false,
        dedupeKey: 'custom_word_alert:1',
        createdAt: now - 2000
      }
    ]);

    const onNavigate = vi.fn();
    view = mount(NotificationsView, { target: document.body, props: { onNavigate } });

    await vi.waitFor(() => {
      expect(document.body.textContent).toContain('有 2 张知识卡片到期');
    });

    const buttons = [...document.querySelectorAll<HTMLButtonElement>('button.notif-main')];
    expect(buttons).toHaveLength(2);
    buttons[0].click();
    buttons[1].click();

    await vi.waitFor(() => expect(onNavigate).toHaveBeenCalledTimes(2));
    expect(onNavigate).toHaveBeenNthCalledWith(1, '#/review?tab=cards');
    expect(onNavigate).toHaveBeenNthCalledWith(2, '#/review?tab=words');
  });

  it('shows a one-click restore button on auto-archived course notifications and restores the course', async () => {
    const now = Date.now();
    await db.spaces.put({
      id: 'sp-auto-1',
      name: '信号与系统',
      category: 'science',
      description: '',
      status: 'archived',
      isFavorite: false,
      createdAt: now - 10_000,
      updatedAt: now - 10_000
    });
    await db.notifications.put({
      id: 'notif-auto-arch-1',
      type: 'system',
      level: 'info',
      title: '【信号与系统】已自动归档',
      message: '期末考试（2026-06-20）已结束超过 3 天，已自动移入「已归档」课程；如需继续学习可随时一键恢复。',
      spaceId: 'sp-auto-1',
      actionRoute: '#/spaces/sp-auto-1',
      read: false,
      dismissed: false,
      dedupeKey: 'course_auto_archived:sp-auto-1:2026-06-20',
      createdAt: now
    });

    view = mount(NotificationsView, { target: document.body, props: { onNavigate: vi.fn() } });
    await vi.waitFor(() => {
      expect(document.querySelector('[data-restore-course="sp-auto-1"]')).not.toBeNull();
    });

    document.querySelector<HTMLButtonElement>('[data-restore-course="sp-auto-1"]')!.click();
    await vi.waitFor(async () => {
      expect((await db.spaces.get('sp-auto-1'))?.status).toBe('active');
    });
    expect(document.body.textContent).toContain('已恢复课程');
  });

  it('routes background task system notifications to the tasks tab', () => {
    expect(
      resolveNotificationRoute(
        makeNotif({
          type: 'system',
          dedupeKey: 'background:task-1',
          title: '后台任务已完成：每日复盘'
        })
      )
    ).toBe('#/notifications?tab=tasks');
  });
});

describe('NotificationsView IceTasksPane integration (B-09)', () => {
  it('renders a quiet empty state in the 任务 tab when there are no tasks', async () => {
    const onNavigate = vi.fn();
    view = mount(NotificationsView, {
      target: document.body,
      props: { onNavigate, initialTab: 'tasks' }
    });

    await vi.waitFor(() => {
      expect(document.querySelector('[data-tasks-empty]')).not.toBeNull();
    });
    expect(document.body.textContent).toContain('目前没有进行中的任务');
  });

  it('renders running progress, recurring plans, resumable tasks, folded results, and cancels recurring plans', async () => {
    const now = Date.now();
    const space = await lib.createSpace({ name: '高等数学', category: 'math' });
    const lesson = await lib.createLesson({ spaceId: space.id, title: '第 1 讲 极限' });
    await db.lessons.update(lesson.id, {
      status: 'pending',
      draftMarkdown: '# 极限草稿\n待确认',
      updatedAt: now - 500
    });

    // Seed a running task + a scheduled daily recurring task + a completed task
    const dailyRunAt = new Date(2027, 0, 2, 8, 0, 0, 0).getTime();
    await db.metadata.put({
      key: `${internalPrefix}ice-background-tasks`,
      value: JSON.stringify([
        {
          id: 'bg-running-1',
          title: '正在整理错题',
          prompt: '汇总本周错题',
          runAt: now - 2000,
          createdAt: now - 5000,
          updatedAt: now - 100,
          startedAt: now - 2000,
          status: 'running',
          recurrence: 'once',
          runCount: 0,
          progress: {
            stepLabel: '正在读取错题本',
            completedSteps: 2,
            totalSteps: 4,
            elapsedMs: 2000,
            updatedAt: now - 100
          }
        },
        {
          id: 'bg-daily-1',
          title: '晨间复习清单',
          prompt: '列出今日到期卡片',
          runAt: dailyRunAt,
          createdAt: now - 10_000,
          updatedAt: now - 1000,
          status: 'scheduled',
          recurrence: 'daily',
          runCount: 3,
          lastRunAt: now - 86_400_000,
          lastStatus: 'done',
          lastResult: '昨天共有 12 张到期卡片。'
        },
        {
          id: 'bg-done-1',
          title: '昨日整理',
          prompt: '整理昨日笔记',
          runAt: now - 90_000_000,
          createdAt: now - 90_000_000,
          updatedAt: now - 89_000_000,
          finishedAt: now - 89_000_000,
          status: 'done',
          recurrence: 'once',
          runCount: 1,
          result: '已完成昨日笔记整理。'
        }
      ])
    });

    // Seed an English Coach writing draft
    await db.englishCoachSessions.put({
      id: 'coach-ui-1',
      title: 'CET-6 作文草稿',
      mode: 'writing',
      activeTaskId: null,
      createdAt: now - 4000,
      updatedAt: now - 400
    });
    await db.englishCoachDrafts.put({
      id: 'coach-ui-draft-1',
      sessionId: 'coach-ui-1',
      mode: 'writing',
      content: 'Technology shapes modern education.',
      updatedAt: now - 400
    });

    const onNavigate = vi.fn();
    view = mount(NotificationsView, { target: document.body, props: { onNavigate } });

    // Switch from 提醒 tab to 任务 tab
    const tasksTab = [...document.querySelectorAll<HTMLButtonElement>('button.section-tab')].find((b) =>
      b.textContent?.includes('任务')
    )!;
    tasksTab.click();

    await vi.waitFor(() => {
      expect(document.querySelector('[data-tasks-section="active"]')).not.toBeNull();
      expect(document.querySelector('[data-tasks-section="resumable"]')).not.toBeNull();
      expect(document.querySelector('[data-tasks-section="results"]')).not.toBeNull();
    });

    // Verify live progress and daily recurrence label
    expect(document.body.textContent).toContain('正在读取错题本');
    expect(document.body.textContent).toContain('已完成 2 步');
    expect(document.body.textContent).toContain('每天 08:00');
    expect(document.body.textContent).toContain('已执行 3 次');

    // Recent results fold starts collapsed by default
    const fold = document.querySelector<HTMLDetailsElement>('.results-fold')!;
    expect(fold.open).toBe(false);

    // Cancel the recurring daily task
    const dailyRow = document.querySelector<HTMLElement>('[data-task-id="bg:bg-daily-1"]')!;
    const stopRecBtn = [...dailyRow.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.includes('停止周期')
    )!;
    stopRecBtn.click();

    await vi.waitFor(async () => {
      const updated = (await lib.listBackgroundTasks()).find((t) => t.id === 'bg-daily-1');
      expect(updated?.status).toBe('cancelled');
    });

    // Resume valid English Coach draft -> writes handoff and navigates to /english?from=tasks
    const coachRow = document.querySelector<HTMLElement>('[data-task-id="coach:draft:coach-ui-draft-1"]')!;
    const resumeCoachBtn = [...coachRow.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.includes('继续')
    )!;
    resumeCoachBtn.click();

    await vi.waitFor(() => {
      expect(onNavigate).toHaveBeenCalledWith('#/english?from=tasks');
    });
    expect(readEnglishCoachHandoff()).toMatchObject({
      sessionId: 'coach-ui-1',
      mode: 'writing'
    });
  });

  it('rejects resuming an interrupted checkpoint when its course was deleted and displays a Chinese notice', async () => {
    const now = Date.now();
    const space = await lib.createSpace({ name: '离散数学', category: 'math' });
    await saveIceResume({
      sessionId: 'sess-ui-del',
      turnId: 'turn-ui-del',
      task: '整理图论定理',
      steps: [],
      draft: { text: '已经整理欧拉图定义…', status: 'cancelled', updatedAt: now },
      scope: { spaceId: space.id },
      now
    });

    const onNavigate = vi.fn();
    view = mount(NotificationsView, {
      target: document.body,
      props: { onNavigate, initialTab: 'tasks' }
    });

    await vi.waitFor(() => {
      expect(document.body.textContent).toContain('整理图论定理');
    });

    // Delete the course before clicking 继续
    await lib.deleteSpace(space.id);

    const row = document.querySelector<HTMLElement>('[data-task-kind="interrupted"]')!;
    const resumeBtn = [...row.querySelectorAll<HTMLButtonElement>('button')].find((b) =>
      b.textContent?.includes('继续')
    )!;
    resumeBtn.click();

    await vi.waitFor(() => {
      const alert = document.querySelector<HTMLElement>('[role="alert"]');
      expect(alert?.textContent).toContain('原课程已删除或移入回收站');
    });
    expect(onNavigate).not.toHaveBeenCalled();
    // Stale checkpoint was cleaned up and removed from the list
    await vi.waitFor(() => {
      expect(document.querySelector('[data-task-kind="interrupted"]')).toBeNull();
    });
  });
});
