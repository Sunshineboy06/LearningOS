import { beforeEach, describe, expect, it, vi } from 'vitest';
import { recordAiUsage, setAiBudget } from './ai-providers';
import { db } from './db';
import { createFlashcard, deleteFlashcard, dueFlashcardCount } from './flashcards';
import {
  dismissNotification,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  notificationCategory,
  onNotificationsChanged,
  refreshNotifications,
  sortNotificationsByLevel,
  unreadNotificationCount
} from './notifications';
import type { AppNotification } from './types';
import { dueCount } from './review';
import { saveWord } from './words';

beforeEach(async () => {
  localStorage.clear();
  await Promise.all([
    db.notifications.clear(),
    db.words.clear(),
    db.flashcards.clear(),
    db.studyTasks.clear(),
    db.spaces.clear(),
    db.examPlans.clear(),
    db.aiUsageLogs.clear()
  ]);
});

describe('notifications center (F3)', () => {
  it('scans actionable alert sources idempotently and supports read/dismiss actions', async () => {
    const spy = vi.fn();
    const unsub = onNotificationsChanged(spy);
    const now = new Date(2026, 4, 20, 9, 0, 0).getTime();

    // Due word + due flashcard: remain Today action items, never unread notifications.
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
    expect(first).toHaveLength(4);
    expect(first.map((n) => n.type).sort()).toEqual([
      'budget_warning',
      'exam_upcoming',
      'system',
      'task_due'
    ]);
    expect(first.some((n) => n.type === 'review_due')).toBe(false);
    expect(await unreadNotificationCount()).toBe(4);

    // Re-running refresh is idempotent (no duplicate rows).
    const second = await refreshNotifications(now + 1000);
    expect(second).toHaveLength(4);

    // Mark one read and dismiss another; subsequent refresh preserves read/dismissed state.
    const taskItem = first.find((n) => n.type === 'task_due')!;
    const systemItem = first.find((n) => n.type === 'system')!;
    await markNotificationRead(taskItem.id);
    await dismissNotification(systemItem.id);
    expect(await unreadNotificationCount()).toBe(2);

    await refreshNotifications(now + 2000);
    const afterRefresh = await listNotifications();
    expect(afterRefresh).toHaveLength(3);
    expect(afterRefresh.find((n) => n.id === taskItem.id)?.read).toBe(true);

    const markedAll = await markAllNotificationsRead();
    expect(markedAll).toBe(2);
    expect(await unreadNotificationCount()).toBe(0);
    expect(await listNotifications({ unreadOnly: true })).toHaveLength(0);
    expect(spy).toHaveBeenCalled();
    unsub();
  });

  it('grades tasks and AI failures by urgency and classifies/sorts notifications', async () => {
    const now = new Date(2026, 4, 20, 9, 0, 0).getTime(); // 2026-05-20
    await db.spaces.put({
      id: 'sp-grade',
      name: '线性代数',
      category: 'math',
      description: '',
      status: 'active',
      isFavorite: false,
      createdAt: now - 50_000,
      updatedAt: now - 50_000
    });
    const task = (id: string, title: string, dueDate: string, priority: 1 | 2 | 3) => ({
      id,
      spaceId: 'sp-grade',
      title,
      priority,
      estimatedMinutes: 30,
      dueDate,
      status: 'todo' as const,
      sourceType: 'manual' as const,
      createdAt: now - 20_000,
      updatedAt: now - 20_000
    });
    await db.studyTasks.bulkPut([
      task('t-overdue', '补交作业', '2026-05-19', 2),
      task('t-today-low', '整理笔记', '2026-05-20', 2),
      task('t-today-high', '提交实验报告', '2026-05-20', 1),
      task('t-soon', '预习第六章', '2026-05-22', 3),
      task('t-far', '期末复习', '2026-06-10', 1)
    ]);
    for (let i = 0; i < 5; i++) {
      await recordAiUsage({
        providerId: 'p-grade',
        model: 'deepseek-chat',
        feature: 'chat',
        promptTokens: 0,
        completionTokens: 0,
        success: false,
        errorCode: 'http_503',
        createdAt: now - 10_000 + i * 100
      });
    }

    const list = await refreshNotifications(now);
    const byKey = new Map(list.map((item) => [item.dedupeKey, item]));
    expect(byKey.get('task_due:t-overdue')?.level).toBe('urgent');
    expect(byKey.get('task_due:t-today-low')?.level).toBe('warning');
    expect(byKey.get('task_due:t-today-high')?.level).toBe('urgent');
    expect(byKey.get('task_due:t-soon')).toMatchObject({
      level: 'info',
      type: 'task_due'
    });
    expect(byKey.get('task_due:t-soon')?.title).toContain('任务即将到期');
    expect(byKey.has('task_due:t-far')).toBe(false);
    const aiFail = list.find((item) => item.dedupeKey?.startsWith('ai_fail:'));
    expect(aiFail?.level).toBe('urgent');

    const make = (partial: Partial<AppNotification>): AppNotification => ({
      id: partial.id ?? 'n',
      type: partial.type ?? 'system',
      level: partial.level ?? 'info',
      title: 't',
      message: 'm',
      read: false,
      createdAt: now,
      ...partial
    });
    expect(notificationCategory(make({ type: 'task_due' }))).toBe('study');
    expect(notificationCategory(make({ type: 'exam_upcoming' }))).toBe('course');
    expect(notificationCategory(make({ type: 'system', dedupeKey: 'course_auto_archived:a:2026-01-01' }))).toBe('course');
    expect(notificationCategory(make({ type: 'budget_warning' }))).toBe('ai');
    expect(notificationCategory(make({ type: 'system', dedupeKey: 'ai_fail:p:m:2026-05-20' }))).toBe('ai');
    expect(notificationCategory(make({ type: 'system', dedupeKey: 'background:task-1' }))).toBe('background');
    expect(notificationCategory(make({ type: 'backup_reminder' }))).toBe('system');

    const sorted = sortNotificationsByLevel([
      make({ id: 'info-new', level: 'info', createdAt: 300 }),
      make({ id: 'success', level: 'success', createdAt: 400 }),
      make({ id: 'warn', level: 'warning', createdAt: 100 }),
      make({ id: 'urgent-old', level: 'urgent', createdAt: 50 }),
      make({ id: 'urgent-new', level: 'urgent', createdAt: 200 })
    ]);
    expect(sorted.map((item) => item.id)).toEqual(['urgent-new', 'urgent-old', 'warn', 'info-new', 'success']);
  });

  it('auto-archives courses 3+ days after their latest final exam, notifies once, and respects manual restore', async () => {
    const { updateSpace } = await import('./spaces');
    const now = new Date(2026, 5, 25, 10, 0, 0).getTime(); // 2026-06-25
    const base = { category: 'math' as const, description: '', status: 'active' as const, isFavorite: false, createdAt: now - 100_000, updatedAt: now - 100_000 };

    // 1. Final exam ended 4 days ago -> should auto-archive
    await db.spaces.put({ ...base, id: 'sp-expired-final', name: '高等数学' });
    await db.examPlans.put({
      id: 'ex-final-old', title: '高数期末', date: '2026-06-21', kind: 'final', spaceIds: ['sp-expired-final'],
      scopeText: '', stage: 'outline', lessonIds: [], knowledgePointIds: [], referenceArticleIds: [], createdAt: now, updatedAt: now
    });

    // 2. Final exam ended only 2 days ago -> must stay active
    await db.spaces.put({ ...base, id: 'sp-recent-final', name: '线性代数' });
    await db.examPlans.put({
      id: 'ex-final-recent', title: '线代期末', date: '2026-06-23', kind: 'final', spaceIds: ['sp-recent-final'],
      scopeText: '', stage: 'outline', lessonIds: [], knowledgePointIds: [], referenceArticleIds: [], createdAt: now, updatedAt: now
    });

    // 3. Midterm ended 10 days ago (not final) -> must stay active
    await db.spaces.put({ ...base, id: 'sp-midterm', name: '大学物理' });
    await db.examPlans.put({
      id: 'ex-midterm', title: '大物期中', date: '2026-06-15', kind: 'midterm', spaceIds: ['sp-midterm'],
      scopeText: '', stage: 'outline', lessonIds: [], knowledgePointIds: [], referenceArticleIds: [], createdAt: now, updatedAt: now
    });

    // 4. Two final plans: one old, one upcoming -> latest final is future, must stay active
    await db.spaces.put({ ...base, id: 'sp-two-finals', name: '概率论' });
    await db.examPlans.bulkPut([
      {
        id: 'ex-f1', title: '概率论期末一', date: '2026-06-10', kind: 'final', spaceIds: ['sp-two-finals'],
        scopeText: '', stage: 'outline', lessonIds: [], knowledgePointIds: [], referenceArticleIds: [], createdAt: now, updatedAt: now
      },
      {
        id: 'ex-f2', title: '概率论补考/期末二', date: '2026-06-30', kind: 'final', spaceIds: ['sp-two-finals'],
        scopeText: '', stage: 'outline', lessonIds: [], knowledgePointIds: [], referenceArticleIds: [], createdAt: now, updatedAt: now
      }
    ]);

    const notifs = await refreshNotifications(now);
    expect((await db.spaces.get('sp-expired-final'))?.status).toBe('archived');
    expect((await db.spaces.get('sp-recent-final'))?.status).toBe('active');
    expect((await db.spaces.get('sp-midterm'))?.status).toBe('active');
    expect((await db.spaces.get('sp-two-finals'))?.status).toBe('active');

    const archivedNotif = notifs.find((n) => n.dedupeKey === 'course_auto_archived:sp-expired-final:2026-06-21');
    expect(archivedNotif).toBeTruthy();
    expect(archivedNotif?.title).toContain('高等数学');
    expect(archivedNotif?.spaceId).toBe('sp-expired-final');

    // Manual restore suppresses re-archiving for the same expired final exam.
    await updateSpace('sp-expired-final', { status: 'active' });
    await refreshNotifications(now + 24 * 60 * 60 * 1000);
    expect((await db.spaces.get('sp-expired-final'))?.status).toBe('active');

    // If a newer final exam is later added and passes by 3+ days, auto-archive triggers again.
    await db.examPlans.put({
      id: 'ex-final-new', title: '高数新学期期末', date: '2026-07-01', kind: 'final', spaceIds: ['sp-expired-final'],
      scopeText: '', stage: 'outline', lessonIds: [], knowledgePointIds: [], referenceArticleIds: [], createdAt: now, updatedAt: now
    });
    const later = new Date(2026, 6, 5, 10, 0, 0).getTime(); // 2026-07-05
    await refreshNotifications(later);
    expect((await db.spaces.get('sp-expired-final'))?.status).toBe('archived');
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
    expect(initial.some((n) => n.type === 'review_due')).toBe(false);

    // Resolve the budget limit -> stale derived alerts auto-dismiss; due word never alerted.
    await db.words.clear();
    setAiBudget({ enabled: true, dailyTokenLimit: 10_000, monthlyTokenLimit: 100_000 });
    const afterResolved = await refreshNotifications(now + 2000);
    expect(afterResolved).toHaveLength(0);
    expect(await unreadNotificationCount()).toBe(0);
  });

  it('creates no review_due notifications for due words/flashcards, keeps legacy rows readable, and auto-dismisses stale review alerts', async () => {
    const day1 = new Date(2026, 4, 21, 9, 0, 0).getTime();
    const day2 = new Date(2026, 4, 22, 9, 0, 0).getTime();

    // Seed legacy combined notification (must be auto-dismissed without blocking or duplicating)
    await db.notifications.add({
      id: 'legacy-review-due',
      type: 'review_due',
      level: 'info',
      title: '今日有 6 项待复习',
      message: '包含 6 张知识闪卡',
      actionRoute: '#/review',
      read: false,
      dismissed: false,
      dedupeKey: 'review_due:2026-05-21',
      createdAt: day1 - 60_000
    });

    // Legacy row stays readable via includeDismissed and is auto-dismissed by refresh.
    const initial = await refreshNotifications(day1);
    expect(initial.filter((n) => n.type === 'review_due')).toHaveLength(0);
    expect((await db.notifications.get('legacy-review-due'))?.dismissed).toBe(true);
    const readableLegacy = await listNotifications({ includeDismissed: true });
    expect(readableLegacy.find((n) => n.id === 'legacy-review-due')?.dismissed).toBe(true);

    // Seed 6 due flashcards across 2 spaces + unassigned, plus 1 soft-deleted and 1 future card (not due)
    await createFlashcard({ front: 'Math Q1', back: 'A1', spaceId: 'sp-a', now: day1 - 10_000 });
    await createFlashcard({ front: 'Math Q2', back: 'A2', spaceId: 'sp-a', now: day1 - 9_000 });
    await createFlashcard({ front: 'CS Q1', back: 'A3', spaceId: 'sp-b', now: day1 - 8_000 });
    await createFlashcard({ front: 'CS Q2', back: 'A4', spaceId: 'sp-b', now: day1 - 7_000 });
    await createFlashcard({ front: 'Global Q1', back: 'A5', now: day1 - 6_000 });
    await createFlashcard({ front: 'Global Q2', back: 'A6', now: day1 - 5_000 });
    const deletedCard = await createFlashcard({ front: 'Trash Q', back: 'A7', now: day1 - 4_000 });
    await deleteFlashcard(deletedCard.id);
    await createFlashcard({
      front: 'Future Q',
      back: 'A8',
      now: day1 - 3_000,
      initialDelayMs: 7 * 24 * 60 * 60 * 1000
    });

    // Due flashcard queue still counts cards for Today, but emits no notification.
    expect(await dueCount(day1)).toBe(0);
    expect(await dueFlashcardCount(day1)).toBe(6);
    expect(await refreshNotifications(day1)).toHaveLength(0);

    // Add 3 due words: both queues count for Today, neither alerts.
    for (const w of ['alpha', 'beta', 'gamma']) {
      const saved = await saveWord(
        { word: w, forms: [w], senses: [{ pos: 'n.', meaning: w }], tags: [], oxford: false, collins: 0 },
        { articleId: 'art-1', articleTitle: 'Essay', sentence: `Sample ${w}.` }
      );
      await db.words.update(saved.word, { srs: { ...saved.srs, due: day1 - 1000 } });
    }
    expect(await dueCount(day1)).toBe(3);
    expect(await dueFlashcardCount(day1)).toBe(6);
    const res36 = await refreshNotifications(day1 + 500);
    expect(res36.filter((n) => n.type === 'review_due')).toHaveLength(0);
    expect(await unreadNotificationCount()).toBe(0);
    expect(await listNotifications()).toHaveLength(0);

    // Cross-day refresh still does not create review_due alerts.
    const crossDay = await refreshNotifications(day2);
    expect(crossDay.filter((n) => n.type === 'review_due')).toHaveLength(0);
    expect(await unreadNotificationCount()).toBe(0);
  });

  it('encodes spaceId/examId in task_due and exam_upcoming routes and dismisses legacy review_due rows without recreating them', async () => {
    const now = new Date(2026, 4, 21, 9, 0, 0).getTime();

    await db.spaces.put({
      id: 'sp/high math',
      name: '高等数学',
      category: 'math',
      description: '',
      status: 'active',
      isFavorite: false,
      createdAt: now - 50_000,
      updatedAt: now - 50_000
    });
    await db.examPlans.put({
      id: 'exm/mid 1',
      title: '期中测验',
      date: '2026-05-24',
      kind: 'midterm',
      spaceIds: ['sp/high math'],
      scopeText: '第1章',
      lessonIds: [],
      knowledgePointIds: [],
      referenceArticleIds: [],
      stage: 'outline',
      createdAt: now - 40_000,
      updatedAt: now - 40_000
    });
    await db.studyTasks.put({
      id: 'task-enc',
      spaceId: 'sp/high math',
      title: '完成第一章练习',
      priority: 1,
      estimatedMinutes: 25,
      dueDate: '2026-05-21',
      status: 'todo',
      sourceType: 'manual',
      createdAt: now - 30_000,
      updatedAt: now - 30_000
    });

    await saveWord(
      { word: 'matrix', forms: ['matrix'], senses: [{ pos: 'n.', meaning: '矩阵' }], tags: [], oxford: false, collins: 0 },
      { articleId: 'art-1', articleTitle: 'Math', sentence: 'Diagonalize a matrix.' }
    );
    await db.words.update('matrix', { srs: { ...(await db.words.get('matrix'))!.srs, due: now - 1000 } });
    await createFlashcard({ front: 'Q', back: 'A', now: now - 1000 });

    // Seed legacy rows lacking actionRoute
    await db.notifications.bulkAdd([
      {
        id: 'old-no-route-combined',
        type: 'review_due',
        level: 'info',
        title: '旧混合到期通知',
        message: '无 actionRoute',
        read: false,
        dismissed: false,
        dedupeKey: 'review_due:2026-05-21',
        createdAt: now - 20_000
      },
      {
        id: 'old-no-route-words',
        type: 'review_due',
        level: 'info',
        title: '旧生词通知',
        message: '缺失 actionRoute',
        read: false,
        dismissed: false,
        dedupeKey: 'review_due_words:2026-05-21',
        createdAt: now - 19_000
      }
    ]);

    const items = await refreshNotifications(now);
    const taskAlert = items.find((n) => n.type === 'task_due');
    const examAlert = items.find((n) => n.type === 'exam_upcoming');

    expect(taskAlert?.actionRoute).toBe('#/spaces/sp%2Fhigh%20math?tab=plan');
    expect(examAlert?.actionRoute).toBe('#/exam/exm%2Fmid%201');
    expect(items.filter((n) => n.type === 'review_due')).toHaveLength(0);
    expect((await db.notifications.get('old-no-route-combined'))?.dismissed).toBe(true);
    expect((await db.notifications.get('old-no-route-words'))?.dismissed).toBe(true);
  });
});
