import { beforeEach, describe, expect, it, vi } from 'vitest';
import { recordAiUsage, setAiBudget } from './ai-providers';
import { db } from './db';
import { createFlashcard, deleteFlashcard, dueFlashcardCount, reviewFlashcard } from './flashcards';
import {
  dismissNotification,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  onNotificationsChanged,
  refreshNotifications,
  unreadNotificationCount
} from './notifications';
import { dueCount, reviewWord } from './review';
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
    expect(first).toHaveLength(6);
    expect(first.map((n) => n.type).sort()).toEqual([
      'budget_warning',
      'exam_upcoming',
      'review_due',
      'review_due',
      'system',
      'task_due'
    ]);
    expect(first.find((n) => n.dedupeKey?.startsWith('review_due_words:'))?.actionRoute).toBe('#/review?tab=words');
    expect(first.find((n) => n.dedupeKey?.startsWith('review_due_cards:'))?.actionRoute).toBe('#/review?tab=cards');
    expect(await unreadNotificationCount()).toBe(6);

    // Re-running refresh is idempotent (no duplicate rows).
    const second = await refreshNotifications(now + 1000);
    expect(second).toHaveLength(6);

    // Mark one read and dismiss another; subsequent refresh preserves read/dismissed state.
    const reviewItem = first.find((n) => n.dedupeKey?.startsWith('review_due_words:'))!;
    const systemItem = first.find((n) => n.type === 'system')!;
    await markNotificationRead(reviewItem.id);
    await dismissNotification(systemItem.id);
    expect(await unreadNotificationCount()).toBe(4);

    await refreshNotifications(now + 2000);
    const afterRefresh = await listNotifications();
    expect(afterRefresh).toHaveLength(5);
    expect(afterRefresh.find((n) => n.id === reviewItem.id)?.read).toBe(true);

    const markedAll = await markAllNotificationsRead();
    expect(markedAll).toBe(4);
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

  it('splits word and flashcard notifications across 0/6, 3/0, 3/6, 0/0, multi-space, legacy migration, and cross-day dedupe', async () => {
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

    // Case 0/0 -> neither notification generated, legacy auto-dismissed
    const emptyRes = await refreshNotifications(day1);
    expect(emptyRes.filter((n) => n.type === 'review_due')).toHaveLength(0);
    expect((await db.notifications.get('legacy-review-due'))?.dismissed).toBe(true);

    // Seed 6 due flashcards across 2 spaces + unassigned, plus 1 soft-deleted and 1 future card (not due)
    const c1 = await createFlashcard({ front: 'Math Q1', back: 'A1', spaceId: 'sp-a', now: day1 - 10_000 });
    const c2 = await createFlashcard({ front: 'Math Q2', back: 'A2', spaceId: 'sp-a', now: day1 - 9_000 });
    const c3 = await createFlashcard({ front: 'CS Q1', back: 'A3', spaceId: 'sp-b', now: day1 - 8_000 });
    const c4 = await createFlashcard({ front: 'CS Q2', back: 'A4', spaceId: 'sp-b', now: day1 - 7_000 });
    const c5 = await createFlashcard({ front: 'Global Q1', back: 'A5', now: day1 - 6_000 });
    await createFlashcard({ front: 'Global Q2', back: 'A6', now: day1 - 5_000 });
    const deletedCard = await createFlashcard({ front: 'Trash Q', back: 'A7', now: day1 - 4_000 });
    await deleteFlashcard(deletedCard.id);
    await createFlashcard({
      front: 'Future Q',
      back: 'A8',
      now: day1 - 3_000,
      initialDelayMs: 7 * 24 * 60 * 60 * 1000
    });

    // Case 0/6 -> only flashcard notification (#/review?tab=cards)
    expect(await dueCount(day1)).toBe(0);
    expect(await dueFlashcardCount(day1)).toBe(6);
    const res06 = await refreshNotifications(day1);
    expect(res06.map((n) => [n.dedupeKey, n.actionRoute, n.title])).toEqual([
      ['review_due_cards:2026-05-21', '#/review?tab=cards', '今日有 6 张知识闪卡待复习']
    ]);

    // Case 3/6 -> add 3 due words, both queues emit distinct notifications
    for (const w of ['alpha', 'beta', 'gamma']) {
      const saved = await saveWord(
        { word: w, forms: [w], senses: [{ pos: 'n.', meaning: w }], tags: [], oxford: false, collins: 0 },
        { articleId: 'art-1', articleTitle: 'Essay', sentence: `Sample ${w}.` }
      );
      await db.words.update(saved.word, { srs: { ...saved.srs, due: day1 - 1000 } });
    }
    const res36 = await refreshNotifications(day1 + 500);
    const byKey36 = new Map(res36.map((n) => [n.dedupeKey, n]));
    expect(byKey36.get('review_due_words:2026-05-21')?.title).toBe('今日有 3 个英语生词待复习');
    expect(byKey36.get('review_due_words:2026-05-21')?.actionRoute).toBe('#/review?tab=words');
    expect(byKey36.get('review_due_cards:2026-05-21')?.title).toBe('今日有 6 张知识闪卡待复习');
    expect(byKey36.get('review_due_cards:2026-05-21')?.actionRoute).toBe('#/review?tab=cards');

    // Rating one flashcard does not affect word queue; rating one word does not affect flashcards
    await reviewFlashcard(c1.id, 4, day1);
    expect(await dueCount(day1)).toBe(3);
    expect(await dueFlashcardCount(day1)).toBe(5);
    await reviewWord('alpha', 4, day1);
    expect(await dueCount(day1)).toBe(2);
    expect(await dueFlashcardCount(day1)).toBe(5);

    // Clear flashcards to verify Case 3/0 (using 3 words)
    await db.flashcards.clear();
    await db.words.update('alpha', { srs: { ...(await db.words.get('alpha'))!.srs, due: day1 - 1000 } });
    const res30 = await refreshNotifications(day1 + 1000);
    expect(res30.map((n) => [n.dedupeKey, n.actionRoute, n.title])).toEqual([
      ['review_due_words:2026-05-21', '#/review?tab=words', '今日有 3 个英语生词待复习']
    ]);

    // Same-day dismiss stays dismissed; cross-day creates fresh dedupeKey
    await dismissNotification(res30[0].id);
    expect(await refreshNotifications(day1 + 2000)).toHaveLength(0);
    const crossDay = await refreshNotifications(day2);
    expect(crossDay.map((n) => n.dedupeKey)).toEqual(['review_due_words:2026-05-22']);
    expect(c2.id && c3.id && c4.id && c5.id).toBeTruthy();
  });

  it('encodes spaceId/examId in task_due and exam_upcoming routes and repairs missing actionRoute on review_due rows', async () => {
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
    const wordsAlert = items.find((n) => n.dedupeKey === 'review_due_words:2026-05-21');
    const cardsAlert = items.find((n) => n.dedupeKey === 'review_due_cards:2026-05-21');

    expect(taskAlert?.actionRoute).toBe('#/spaces/sp%2Fhigh%20math?tab=plan');
    expect(examAlert?.actionRoute).toBe('#/exam/exm%2Fmid%201');
    expect(wordsAlert?.actionRoute).toBe('#/review?tab=words');
    expect(cardsAlert?.actionRoute).toBe('#/review?tab=cards');
    expect((await db.notifications.get('old-no-route-combined'))?.dismissed).toBe(true);
  });
});
