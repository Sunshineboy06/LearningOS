import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAiSettings } from './ai';
import { generateWeeklyReport, getAnalyticsOverview } from './analytics';
import { db } from './db';

const fetchMock = vi.fn<typeof fetch>();

function dayOffsetKey(base: Date, offset: number): string {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

beforeEach(async () => {
  localStorage.clear();
  vi.stubGlobal('fetch', fetchMock);
  await Promise.all([
    db.spaces.clear(),
    db.articleSummaries.clear(),
    db.knowledgePoints.clear(),
    db.readingDays.clear(),
    db.readingRecords.clear(),
    db.exams.clear(),
    db.wrongQuestions.clear(),
    db.flashcards.clear(),
    db.words.clear(),
    db.captures.clear(),
    db.studyTasks.clear(),
    db.timelineEvents.clear(),
    db.aiUsageLogs.clear()
  ]);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe('analytics overview & weekly report (F2)', () => {
  it('aggregates space mastery, reading trend, wrong distribution and AI metrics', async () => {
    const nowDate = new Date(2026, 4, 20, 15, 0, 0);
    const now = nowDate.getTime();
    const dayMs = 24 * 60 * 60 * 1000;

    await db.spaces.put({
      id: 'sp-math',
      name: '线性代数',
      category: 'math',
      description: '矩阵与向量空间',
      status: 'active',
      isFavorite: true,
      createdAt: now - 10 * dayMs,
      updatedAt: now
    });
    await db.articleSummaries.put({
      id: 'art-1',
      title: '特征值讲义',
      kind: 'pdf',
      wordCount: 1200,
      progress: 1,
      spaceId: 'sp-math',
      studyStatus: 'completed',
      createdAt: now - 5 * dayMs,
      updatedAt: now
    });
    await db.knowledgePoints.bulkPut([
      {
        id: 'kp-1',
        spaceId: 'sp-math',
        name: '特征值分解',
        description: '',
        level: 1,
        masteryScore: 45,
        attemptCount: 4,
        correctCount: 2,
        createdAt: now - 5 * dayMs,
        updatedAt: now
      },
      {
        id: 'kp-2',
        spaceId: 'sp-math',
        name: '矩阵乘法',
        description: '',
        level: 1,
        masteryScore: 85,
        attemptCount: 6,
        correctCount: 5,
        createdAt: now - 5 * dayMs,
        updatedAt: now
      }
    ]);
    await db.readingDays.bulkPut([
      { date: dayOffsetKey(nowDate, -1), words: 900 },
      { date: dayOffsetKey(nowDate, 0), words: 540 }
    ]);
    await db.exams.put({
      id: 'ex-1',
      spaceId: 'sp-math',
      title: '期中模拟',
      durationMinutes: 60,
      totalPoints: 100,
      status: 'submitted',
      items: [{ questionId: 'q1', points: 100, correct: true, earnedPoints: 80 }],
      score: 80,
      submittedAt: now - dayMs,
      createdAt: now - 2 * dayMs,
      updatedAt: now - dayMs
    });
    await db.wrongQuestions.bulkPut([
      {
        id: 'wq-1',
        spaceId: 'sp-math',
        questionId: 'q2',
        lastWrongAnswer: 'A',
        wrongCount: 2,
        consecutiveCorrect: 0,
        status: 'open',
        lastAttemptAt: now - dayMs,
        createdAt: now - dayMs,
        updatedAt: now - dayMs
      },
      {
        id: 'wq-2',
        spaceId: 'sp-math',
        questionId: 'q3',
        lastWrongAnswer: 'B',
        wrongCount: 1,
        consecutiveCorrect: 3,
        status: 'mastered',
        lastAttemptAt: now - dayMs,
        createdAt: now - dayMs,
        updatedAt: now - dayMs
      }
    ]);
    await db.flashcards.put({
      id: 'fc-1',
      front: 'SVD 定义',
      back: '奇异值分解',
      spaceId: 'sp-math',
      sourceType: 'manual',
      createdAt: now - 3 * dayMs,
      updatedAt: now,
      srs: { due: now - 1000, stability: 1, difficulty: 5, elapsedDays: 1, scheduledDays: 1, reps: 1, lapses: 0, state: 2 }
    });
    await db.aiUsageLogs.bulkPut([
      {
        id: 'log-1',
        providerId: 'p1',
        model: 'deepseek-chat',
        feature: 'chat',
        promptTokens: 300,
        completionTokens: 200,
        totalTokens: 500,
        estimatedCostUsd: 0.001,
        latencyMs: 800,
        success: true,
        createdAt: now - 1000
      },
      {
        id: 'log-2',
        providerId: 'p1',
        model: 'deepseek-chat',
        feature: 'bilingual',
        promptTokens: 100,
        completionTokens: 0,
        totalTokens: 100,
        estimatedCostUsd: 0,
        latencyMs: 1200,
        success: false,
        errorCode: 'http_500',
        createdAt: now - 500
      }
    ]);

    const overview = await getAnalyticsOverview(7, now);
    expect(overview.rangeDays).toBe(7);
    expect(overview.dailySeries).toHaveLength(7);
    expect(overview.totalWordsRead).toBe(1440);
    expect(overview.streakDays).toBe(2);
    expect(overview.materialsCount).toBe(1);
    expect(overview.completedMaterialsCount).toBe(1);
    expect(overview.averageMastery).toBe(65);
    expect(overview.examsCompleted).toBe(1);
    expect(overview.averageExamAccuracy).toBe(80);
    expect(overview.flashcardsDue).toBe(1);
    expect(overview.wrongDistribution).toMatchObject({ total: 2, open: 1, mastered: 1 });
    expect(overview.bySpace[0]).toMatchObject({
      spaceId: 'sp-math',
      averageMastery: 65,
      accuracy: 70,
      dueFlashcards: 1,
      openWrongQuestions: 1
    });
    expect(overview.bySpace[0].weakPoints[0].name).toBe('特征值分解');
    expect(overview.aiStats).toMatchObject({
      totalCalls: 2,
      successCalls: 1,
      failedCalls: 1,
      successRate: 50,
      avgLatencyMs: 1000,
      totalTokens: 600
    });
    expect(overview.aiStats.byModel[0].key).toBe('deepseek-chat');
    expect(overview.aiStats.byFeature).toHaveLength(2);
  });

  it('generates local report, enhances with AI when enabled, and gracefully falls back on AI error', async () => {
    const now = new Date(2026, 4, 20, 15, 0, 0).getTime();
    await db.readingDays.put({ date: '2026-05-20', words: 600 });

    const localReport = await generateWeeklyReport(7, { useAi: false, now });
    expect(localReport.source).toBe('local');
    expect(localReport.wordsRead).toBe(600);
    expect(localReport.summaryText).toContain('600 词');

    setAiSettings({ baseUrl: 'https://ai.example.test/v1', apiKey: 'sk-test', model: 'deepseek-chat' });
    fetchMock.mockResolvedValueOnce(Response.json({
      choices: [{ message: { content: '# AI 润色周报\n\n本周阅读 600 词，表现出色！' } }]
    }));
    const aiReport = await generateWeeklyReport(7, { useAi: true, now });
    expect(aiReport.source).toBe('ai');
    expect(aiReport.summaryText).toContain('AI 润色周报');

    // Graceful degradation when AI fails.
    fetchMock.mockResolvedValueOnce(new Response('Server error', { status: 503 }));
    const degraded = await generateWeeklyReport(7, { useAi: true, now });
    expect(degraded.source).toBe('local');
    expect(degraded.summaryText).toContain('已自动降级');
    expect(degraded.summaryText).toContain('600 词');
  });

  it('computes cross-window timeline streak, respects explicit in_progress studyStatus, and aggregates per-space wordsRead', async () => {
    const nowDate = new Date(2026, 4, 20, 14, 0, 0);
    const now = nowDate.getTime();
    const dayMs = 24 * 60 * 60 * 1000;

    await db.spaces.put({
      id: 'sp-bio',
      name: '分子生物学',
      category: 'science',
      description: '',
      status: 'active',
      isFavorite: false,
      createdAt: now - 20 * dayMs,
      updatedAt: now
    });
    await db.articleSummaries.bulkPut([
      {
        id: 'art-bio-1',
        title: 'DNA 复制',
        kind: 'pdf',
        wordCount: 1000,
        progress: 0.92,
        studyStatus: 'in_progress',
        spaceId: 'sp-bio',
        createdAt: now - 5 * dayMs,
        updatedAt: now
      },
      {
        id: 'art-bio-2',
        title: '转录调控',
        kind: 'pdf',
        wordCount: 1000,
        progress: 0.96,
        spaceId: 'sp-bio',
        createdAt: now - 5 * dayMs,
        updatedAt: now
      }
    ]);
    await db.readingRecords.bulkPut([
      { date: dayOffsetKey(nowDate, -1), articleId: 'art-bio-1', words: 450 },
      { date: dayOffsetKey(nowDate, 0), articleId: 'art-other', words: 999 }
    ]);

    // 10 consecutive days of pure flashcard review events -> streakDays under 7-day window must be 10.
    for (let i = 0; i < 10; i++) {
      await db.timelineEvents.put({
        id: `ev-streak-${i}`,
        type: 'flashcard_reviewed',
        title: '闪卡复习',
        spaceId: 'sp-bio',
        createdAt: now - i * dayMs
      });
    }

    const overview = await getAnalyticsOverview(7, now);
    expect(overview.streakDays).toBe(10);
    // Neither an explicit in-progress state nor a 96% scroll position is a manual completion.
    expect(overview.completedMaterialsCount).toBe(0);
    await db.articleSummaries.update('art-bio-2', { studyStatus: 'completed' });
    expect((await getAnalyticsOverview(7, now)).completedMaterialsCount).toBe(1);

    const spaceReport = await generateWeeklyReport(7, { spaceId: 'sp-bio', useAi: false, now });
    expect(spaceReport.wordsRead).toBe(450);
    expect(spaceReport.summaryText).toContain('450 词');
  });
});
