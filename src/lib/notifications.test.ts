import { beforeEach, describe, expect, it, vi } from 'vitest';
import { recordAiUsage, setAiBudget } from './ai-providers';
import { db } from './db';
import {
  dismissNotification,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  onNotificationsChanged,
  refreshNotifications,
  unreadNotificationCount
} from './notifications';

beforeEach(async () => {
  localStorage.clear();
  await Promise.all([
    db.notifications.clear(),
    db.words.clear(),
    db.flashcards.clear(),
    db.studyTasks.clear(),
    db.spaces.clear(),
    db.aiUsageLogs.clear()
  ]);
});

describe('notifications center (F3)', () => {
  it('scans all 5 alert sources idempotently and supports read/dismiss actions', async () => {
    const spy = vi.fn();
    const unsub = onNotificationsChanged(spy);
    const now = new Date(2026, 4, 20, 9, 0, 0).getTime();

    // 1. Due word + due flashcard
    await db.words.put({
      word: 'consolidate',
      entry: { word: 'consolidate', senses: [{ pos: 'v.', meaning: '巩固' }], tags: [], collins: 3, oxford: true, forms: ['consolidate'] },
      contexts: [],
      savedAt: now - 10_000,
      srs: { due: now - 1000, stability: 1, difficulty: 5, elapsedDays: 1, scheduledDays: 1, reps: 1, lapses: 0, state: 2 }
    });
    await db.flashcards.put({
      id: 'fc-due',
      front: 'Bayes',
      back: 'P(A|B)',
      sourceType: 'manual',
      createdAt: now - 10_000,
      updatedAt: now - 10_000,
      srs: { due: now - 500, stability: 1, difficulty: 5, elapsedDays: 1, scheduledDays: 1, reps: 1, lapses: 0, state: 2 }
    });

    // 2. Space with upcoming exam in 3 days + overdue task
    await db.spaces.put({
      id: 'sp-1',
      name: '概率统计',
      category: 'math',
      description: '',
      examDate: '2026-05-23',
      status: 'active',
      isFavorite: false,
      createdAt: now - 50_000,
      updatedAt: now - 50_000
    });
    await db.studyTasks.put({
      id: 'task-1',
      spaceId: 'sp-1',
      title: '完成大数定律习题',
      priority: 1,
      estimatedMinutes: 40,
      dueDate: '2026-05-19',
      status: 'todo',
      sourceType: 'manual',
      createdAt: now - 50_000,
      updatedAt: now - 50_000
    });

    // 3. Monthly budget >= 80% warning + 3 consecutive AI failures in 24h
    setAiBudget({ enabled: true, monthlyTokenLimit: 1000, warnThreshold: 0.8, hardStop: true });
    await recordAiUsage({
      providerId: 'p1',
      model: 'deepseek-chat',
      feature: 'chat',
      promptTokens: 500,
      completionTokens: 350,
      success: true,
      createdAt: now - 40_000
    });
    for (let i = 0; i < 3; i++) {
      await recordAiUsage({
        providerId: 'p1',
        model: 'deepseek-chat',
        feature: 'chat',
        promptTokens: 0,
        completionTokens: 0,
        success: false,
        errorCode: 'http_503',
        createdAt: now - 30_000 + i * 1000
      });
    }

    const first = await refreshNotifications(now);
    expect(first).toHaveLength(5);
    expect(first.map((n) => n.type).sort()).toEqual([
      'budget_warning',
      'exam_upcoming',
      'review_due',
      'system',
      'task_due'
    ]);
    expect(await unreadNotificationCount()).toBe(5);

    // Re-running refresh is idempotent (no duplicate rows).
    const second = await refreshNotifications(now + 1000);
    expect(second).toHaveLength(5);

    // Mark one read and dismiss another; subsequent refresh preserves read/dismissed state.
    const reviewItem = first.find((n) => n.type === 'review_due')!;
    const systemItem = first.find((n) => n.type === 'system')!;
    await markNotificationRead(reviewItem.id);
    await dismissNotification(systemItem.id);
    expect(await unreadNotificationCount()).toBe(3);

    await refreshNotifications(now + 2000);
    const afterRefresh = await listNotifications();
    expect(afterRefresh).toHaveLength(4);
    expect(afterRefresh.find((n) => n.id === reviewItem.id)?.read).toBe(true);

    const markedAll = await markAllNotificationsRead();
    expect(markedAll).toBe(3);
    expect(await unreadNotificationCount()).toBe(0);
    expect(await listNotifications({ unreadOnly: true })).toHaveLength(0);
    expect(spy).toHaveBeenCalled();
    unsub();
  });

  it('auto-dismisses resolved alerts, skips tasks in deleted spaces, and distinguishes daily vs monthly budget alerts', async () => {
    const now = new Date(2026, 4, 20, 10, 0, 0).getTime();

    // Soft-deleted space with an overdue task -> must NOT generate task_due dead-link alert.
    await db.spaces.put({
      id: 'sp-deleted',
      name: '已删空间',
      category: 'general',
      description: '',
      status: 'active',
      isFavorite: false,
      createdAt: now - 50_000,
      updatedAt: now - 50_000,
      deletedAt: now - 10_000
    });
    await db.studyTasks.put({
      id: 'task-orphan',
      spaceId: 'sp-deleted',
      title: '孤儿逾期任务',
      priority: 1,
      estimatedMinutes: 30,
      dueDate: '2026-05-18',
      status: 'todo',
      sourceType: 'manual',
      createdAt: now - 50_000,
      updatedAt: now - 50_000
    });

    // Daily budget exceeded while monthly budget is well below warning.
    setAiBudget({ enabled: true, dailyTokenLimit: 200, monthlyTokenLimit: 100_000, warnThreshold: 0.8, hardStop: true });
    await recordAiUsage({
      providerId: 'p1',
      model: 'deepseek-chat',
      feature: 'chat',
      promptTokens: 120,
      completionTokens: 100,
      success: true,
      createdAt: now - 5000
    });

    // Add a due word so we can test auto-dismissal once resolved.
    await db.words.put({
      word: 'vivid',
      entry: { word: 'vivid', senses: [{ pos: 'adj.', meaning: '生动的' }], tags: [], collins: 3, oxford: true, forms: ['vivid'] },
      contexts: [],
      savedAt: now - 10_000,
      srs: { due: now - 1000, stability: 1, difficulty: 5, elapsedDays: 1, scheduledDays: 1, reps: 1, lapses: 0, state: 2 }
    });

    const initial = await refreshNotifications(now);
    expect(initial.some((n) => n.type === 'task_due')).toBe(false);
    const budgetAlert = initial.find((n) => n.type === 'budget_warning');
    expect(budgetAlert?.dedupeKey).toBe('budget_daily_exceeded:2026-05-20');
    expect(budgetAlert?.title).toContain('今日 AI Token 预算已用尽');
    expect(budgetAlert?.message).toContain('220');
    expect(initial.some((n) => n.type === 'review_due')).toBe(true);

    // Resolve both review queue and budget limit -> stale derived alerts auto-dismiss.
    await db.words.clear();
    setAiBudget({ enabled: true, dailyTokenLimit: 10_000, monthlyTokenLimit: 100_000 });
    const afterResolved = await refreshNotifications(now + 2000);
    expect(afterResolved).toHaveLength(0);
    expect(await unreadNotificationCount()).toBe(0);
  });
});
