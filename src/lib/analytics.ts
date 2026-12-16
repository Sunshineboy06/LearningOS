import { aiConfigured, complete, getAiSettings } from './ai';
import { estimateCostUsd, listAiProviders } from './ai-providers';
import { db } from './db';
import type {
  AiFeatureKind,
  AnalyticsDailyPoint,
  AnalyticsOverview,
  KnowledgePoint,
  MockExam,
  WeeklyReport
} from './types';

export interface SpaceAnalyticsDetail {
  spaceId: string;
  spaceName: string;
  materialsCount: number;
  averageMastery: number;
  tasksDone: number;
  tasksTotal: number;
  studyMinutes: number;
  accuracy: number;
  dueFlashcards: number;
  openWrongQuestions: number;
  weakPoints: Array<{
    id: string;
    name: string;
    masteryScore: number;
  }>;
}

export interface WrongQuestionDistribution {
  total: number;
  open: number;
  reviewing: number;
  mastered: number;
  bySpace: Array<{
    spaceId: string;
    spaceName: string;
    count: number;
  }>;
}

export interface AiDimensionStat {
  key: string;
  calls: number;
  successCalls: number;
  failedCalls: number;
  successRate: number;
  avgLatencyMs: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
}

export interface AiAnalyticsSummary {
  totalCalls: number;
  successCalls: number;
  failedCalls: number;
  successRate: number;
  avgLatencyMs: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  byModel: AiDimensionStat[];
  byFeature: Array<AiDimensionStat & { feature: AiFeatureKind }>;
}

export interface ExtendedAnalyticsOverview extends AnalyticsOverview {
  bySpace: SpaceAnalyticsDetail[];
  wrongDistribution: WrongQuestionDistribution;
  aiStats: AiAnalyticsSummary;
}

export interface WeeklyReportOptions {
  useAi?: boolean;
  spaceId?: string;
  signal?: AbortSignal;
  now?: number;
}

function dayKey(date: Date): string {
  const y = String(date.getFullYear()).padStart(4, '0');
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function localDay(date: Date, offset = 0): Date {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset, 0, 0, 0, 0);
  return copy;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function examAccuracyPercent(exam: MockExam): number | null {
  if (exam.status !== 'submitted') return null;
  if (typeof exam.score === 'number' && exam.totalPoints > 0) {
    return Math.min(100, Math.max(0, (exam.score / exam.totalPoints) * 100));
  }
  const graded = exam.items.filter((item) => typeof item.correct === 'boolean');
  if (graded.length === 0) return null;
  const correct = graded.filter((item) => item.correct).length;
  return (correct / graded.length) * 100;
}

function clampMastery(score: number): number {
  if (!Number.isFinite(score)) return 0;
  return Math.min(100, Math.max(0, score));
}

function computeStreak(activeDates: Set<string>, today: Date): number {
  let cursor = activeDates.has(dayKey(today)) ? today : localDay(today, -1);
  let streak = 0;
  while (activeDates.has(dayKey(cursor))) {
    streak++;
    cursor = localDay(cursor, -1);
  }
  return streak;
}

function summarizeAiGroup(
  key: string,
  items: Array<{
    success: boolean;
    latencyMs?: number;
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    cost: number;
  }>
): AiDimensionStat {
  const calls = items.length;
  let successCalls = 0;
  let latencySum = 0;
  let latencyCount = 0;
  let promptTokens = 0;
  let completionTokens = 0;
  let totalTokens = 0;
  let cost = 0;

  for (const item of items) {
    if (item.success) successCalls++;
    if (typeof item.latencyMs === 'number' && Number.isFinite(item.latencyMs)) {
      latencySum += Math.max(0, item.latencyMs);
      latencyCount++;
    }
    promptTokens += item.promptTokens;
    completionTokens += item.completionTokens;
    totalTokens += item.totalTokens;
    cost += item.cost;
  }

  return {
    key,
    calls,
    successCalls,
    failedCalls: calls - successCalls,
    successRate: calls > 0 ? round1((successCalls / calls) * 100) : 0,
    avgLatencyMs: latencyCount > 0 ? Math.round(latencySum / latencyCount) : 0,
    promptTokens,
    completionTokens,
    totalTokens,
    estimatedCostUsd: round6(cost)
  };
}

export async function getAnalyticsOverview(
  windowDays: 7 | 30 | 90 = 30,
  now = Date.now()
): Promise<ExtendedAnalyticsOverview> {
  const rangeDays = windowDays === 7 || windowDays === 30 || windowDays === 90 ? windowDays : 30;
  const today = localDay(new Date(now));
  const startDate = localDay(today, -(rangeDays - 1));
  const startMs = startDate.getTime();
  const endMs = localDay(today, 1).getTime();
  const startKey = dayKey(startDate);
  const endKey = dayKey(today);

  const [
    spacesRaw,
    articlesRaw,
    knowledgeRaw,
    readingDaysAll,
    examsRaw,
    wrongRaw,
    flashcardsRaw,
    wordsAll,
    capturesAll,
    tasksRaw,
    timelineAll,
    aiLogsInRange
  ] = await Promise.all([
    db.spaces.toArray(),
    db.articleSummaries.toArray(),
    db.knowledgePoints.toArray(),
    db.readingDays.toArray(),
    db.exams.toArray(),
    db.wrongQuestions.toArray(),
    db.flashcards.toArray(),
    db.words.toArray(),
    db.captures.toArray(),
    db.studyTasks.toArray(),
    db.timelineEvents.toArray(),
    db.aiUsageLogs.where('createdAt').between(startMs, endMs, true, false).toArray()
  ]);

  const spaces = spacesRaw.filter((s) => !s.deletedAt);
  const articles = articlesRaw.filter((a) => !a.deletedAt);
  const knowledgePoints = knowledgeRaw.filter((kp) => !kp.deletedAt);
  const exams = examsRaw.filter((e) => !e.deletedAt);
  const wrongQuestions = wrongRaw.filter((w) => !w.deletedAt);
  const flashcards = flashcardsRaw.filter((f) => !f.deletedAt);
  const tasks = tasksRaw.filter((t) => !t.deletedAt);

  const spaceNameMap = new Map<string, string>(spaces.map((s) => [s.id, s.name]));
  const providersById = new Map(listAiProviders().map((p) => [p.id, p]));

  // Build daily map across windowDays.
  const dateKeys = Array.from({ length: rangeDays }, (_, idx) => dayKey(localDay(startDate, idx)));
  const dailyMap = new Map<string, {
    date: string;
    wordsRead: number;
    eventSeconds: number;
    reviewsCompleted: number;
    eventsCount: number;
    aiTokens: number;
  }>();
  for (const key of dateKeys) {
    dailyMap.set(key, {
      date: key,
      wordsRead: 0,
      eventSeconds: 0,
      reviewsCompleted: 0,
      eventsCount: 0,
      aiTokens: 0
    });
  }

  const activeAllTimeDates = new Set<string>();
  let totalWordsRead = 0;

  for (const day of readingDaysAll) {
    if (day.words > 0) activeAllTimeDates.add(day.date);
    if (day.date >= startKey && day.date <= endKey) {
      const bucket = dailyMap.get(day.date);
      if (bucket) bucket.wordsRead += day.words;
      totalWordsRead += day.words;
    }
  }

  const spaceEventSeconds = new Map<string, number>();
  for (const ev of timelineAll) {
    const dk = dayKey(new Date(ev.createdAt));
    activeAllTimeDates.add(dk);
    if (ev.createdAt < startMs || ev.createdAt >= endMs) continue;
    const bucket = dailyMap.get(dk);
    if (bucket) {
      bucket.eventsCount += 1;
      if (ev.durationSeconds && ev.durationSeconds > 0) {
        bucket.eventSeconds += ev.durationSeconds;
      }
      if (ev.type === 'flashcard_reviewed' || ev.type === 'word_reviewed') {
        bucket.reviewsCompleted += 1;
      }
    }
    if (ev.spaceId && ev.durationSeconds && ev.durationSeconds > 0) {
      spaceEventSeconds.set(ev.spaceId, (spaceEventSeconds.get(ev.spaceId) ?? 0) + ev.durationSeconds);
    }
  }

  // AI usage stats by model & feature.
  const normalizedAiLogs = aiLogsInRange.map((log) => {
    const pTokens = Math.max(0, log.promptTokens || 0);
    const cTokens = Math.max(0, log.completionTokens || 0);
    const tTokens = Math.max(0, log.totalTokens || (pTokens + cTokens));
    const cost = log.estimatedCostUsd > 0
      ? log.estimatedCostUsd
      : estimateCostUsd(pTokens, cTokens, providersById.get(log.providerId));
    return {
      ...log,
      promptTokens: pTokens,
      completionTokens: cTokens,
      totalTokens: tTokens,
      cost
    };
  });

  const modelGroups = new Map<string, typeof normalizedAiLogs>();
  const featureGroups = new Map<AiFeatureKind, typeof normalizedAiLogs>();

  for (const log of normalizedAiLogs) {
    const dk = dayKey(new Date(log.createdAt));
    const bucket = dailyMap.get(dk);
    if (bucket) bucket.aiTokens += log.totalTokens;

    const mList = modelGroups.get(log.model) ?? [];
    mList.push(log);
    modelGroups.set(log.model, mList);

    const fList = featureGroups.get(log.feature) ?? [];
    fList.push(log);
    featureGroups.set(log.feature, fList);
  }

  const aiOverall = summarizeAiGroup('all', normalizedAiLogs);
  const byModel = Array.from(modelGroups.entries())
    .map(([model, items]) => summarizeAiGroup(model, items))
    .sort((a, b) => b.totalTokens - a.totalTokens || b.calls - a.calls);
  const byFeature = Array.from(featureGroups.entries())
    .map(([feature, items]) => ({ ...summarizeAiGroup(feature, items), feature }))
    .sort((a, b) => b.totalTokens - a.totalTokens || b.calls - a.calls);

  const aiStats: AiAnalyticsSummary = {
    totalCalls: aiOverall.calls,
    successCalls: aiOverall.successCalls,
    failedCalls: aiOverall.failedCalls,
    successRate: aiOverall.successRate,
    avgLatencyMs: aiOverall.avgLatencyMs,
    promptTokens: aiOverall.promptTokens,
    completionTokens: aiOverall.completionTokens,
    totalTokens: aiOverall.totalTokens,
    estimatedCostUsd: aiOverall.estimatedCostUsd,
    byModel,
    byFeature
  };

  // Finalize daily series.
  let totalStudyMinutes = 0;
  let activeDays = 0;
  const dailySeries: AnalyticsDailyPoint[] = dateKeys.map((date) => {
    const b = dailyMap.get(date)!;
    const fromEvents = Math.round(b.eventSeconds / 60);
    const fromReading = b.wordsRead > 0 ? Math.max(1, Math.round(b.wordsRead / 180)) : 0;
    const studyMinutes = Math.max(fromEvents, fromReading);
    totalStudyMinutes += studyMinutes;
    if (b.wordsRead > 0 || b.eventsCount > 0 || b.reviewsCompleted > 0) {
      activeDays += 1;
    }
    return {
      date,
      studyMinutes,
      wordsRead: b.wordsRead,
      reviewsCompleted: b.reviewsCompleted,
      eventsCount: b.eventsCount,
      aiTokens: b.aiTokens
    };
  });

  // Exams summary (within window for submitted count, all active exams for accuracy if needed).
  const submittedExamsInRange = exams.filter((e) => {
    if (e.status !== 'submitted') return false;
    const ts = e.submittedAt ?? e.updatedAt;
    return ts >= startMs && ts < endMs;
  });
  const accuracyValues = submittedExamsInRange
    .map(examAccuracyPercent)
    .filter((v): v is number => v !== null);
  const averageExamAccuracy = accuracyValues.length > 0
    ? round1(accuracyValues.reduce((sum, v) => sum + v, 0) / accuracyValues.length)
    : 0;

  // Overall mastery across all active knowledge points.
  const averageMastery = knowledgePoints.length > 0
    ? round1(knowledgePoints.reduce((sum, kp) => sum + clampMastery(kp.masteryScore), 0) / knowledgePoints.length)
    : 0;

  // Wrong questions distribution.
  let wrongOpen = 0;
  let wrongReviewing = 0;
  let wrongMastered = 0;
  const wrongBySpaceCount = new Map<string, number>();

  for (const wq of wrongQuestions) {
    if (wq.status === 'open') wrongOpen++;
    else if (wq.status === 'reviewing') wrongReviewing++;
    else if (wq.status === 'mastered') wrongMastered++;

    if (wq.status !== 'mastered') {
      wrongBySpaceCount.set(wq.spaceId, (wrongBySpaceCount.get(wq.spaceId) ?? 0) + 1);
    }
  }

  const wrongDistribution: WrongQuestionDistribution = {
    total: wrongQuestions.length,
    open: wrongOpen,
    reviewing: wrongReviewing,
    mastered: wrongMastered,
    bySpace: Array.from(wrongBySpaceCount.entries())
      .map(([spaceId, count]) => ({
        spaceId,
        spaceName: spaceNameMap.get(spaceId) ?? '未归类课程',
        count
      }))
      .sort((a, b) => b.count - a.count)
  };

  // Per-space breakdown.
  const bySpace: SpaceAnalyticsDetail[] = spaces.map((space) => {
    const spMaterials = articles.filter((a) => a.spaceId === space.id);
    const spKps = knowledgePoints.filter((kp) => kp.spaceId === space.id);
    const spTasks = tasks.filter((t) => t.spaceId === space.id);
    const spFlashcards = flashcards.filter((f) => f.spaceId === space.id);
    const spWrong = wrongQuestions.filter((w) => w.spaceId === space.id && w.status !== 'mastered');
    const spExams = exams.filter((e) => e.spaceId === space.id && e.status === 'submitted');

    const spMastery = spKps.length > 0
      ? round1(spKps.reduce((sum, kp) => sum + clampMastery(kp.masteryScore), 0) / spKps.length)
      : 0;

    // Accuracy combines knowledge point attempt accuracy and submitted exam accuracy.
    const totalAttempts = spKps.reduce((sum, kp) => sum + Math.max(0, kp.attemptCount || 0), 0);
    const totalCorrect = spKps.reduce((sum, kp) => sum + Math.max(0, kp.correctCount || 0), 0);
    const spExamAccs = spExams.map(examAccuracyPercent).filter((v): v is number => v !== null);
    let accuracy = 0;
    if (totalAttempts > 0) {
      accuracy = round1((totalCorrect / totalAttempts) * 100);
    } else if (spExamAccs.length > 0) {
      accuracy = round1(spExamAccs.reduce((sum, v) => sum + v, 0) / spExamAccs.length);
    }

    const weakPoints = spKps
      .filter((kp) => clampMastery(kp.masteryScore) < 70)
      .sort((a, b) => clampMastery(a.masteryScore) - clampMastery(b.masteryScore))
      .slice(0, 5)
      .map((kp: KnowledgePoint) => ({
        id: kp.id,
        name: kp.name,
        masteryScore: round1(clampMastery(kp.masteryScore))
      }));

    return {
      spaceId: space.id,
      spaceName: space.name,
      materialsCount: spMaterials.length,
      averageMastery: spMastery,
      tasksDone: spTasks.filter((t) => t.status === 'done').length,
      tasksTotal: spTasks.length,
      studyMinutes: Math.round((spaceEventSeconds.get(space.id) ?? 0) / 60),
      accuracy,
      dueFlashcards: spFlashcards.filter((f) => f.srs.due <= now).length,
      openWrongQuestions: spWrong.length,
      weakPoints
    };
  });

  const completedMaterialsCount = articles.filter(
    (a) => a.studyStatus === 'completed' || (a.studyStatus === undefined && a.progress >= 0.95)
  ).length;
  const flashcardsDue = flashcards.filter((f) => f.srs.due <= now).length;
  const wordsDue = wordsAll.filter((w) => w.srs.due <= now).length;

  return {
    rangeDays,
    totalStudyMinutes,
    totalWordsRead,
    activeDays,
    streakDays: computeStreak(activeAllTimeDates, today),
    materialsCount: articles.length,
    completedMaterialsCount,
    capturesCount: capturesAll.length,
    flashcardsTotal: flashcards.length,
    flashcardsDue,
    wordsSaved: wordsAll.length,
    wordsDue,
    examsCompleted: submittedExamsInRange.length,
    averageExamAccuracy,
    averageMastery,
    aiCallsCount: aiStats.totalCalls,
    aiTotalTokens: aiStats.totalTokens,
    aiEstimatedCostUsd: aiStats.estimatedCostUsd,
    dailySeries,
    bySpace,
    wrongDistribution,
    aiStats
  };
}

function buildLocalMarkdownReport(params: {
  weekStart: string;
  weekEnd: string;
  spaceName?: string;
  studyMinutes: number;
  wordsRead: number;
  reviewsCompleted: number;
  tasksCompleted: number;
  examsCompleted: number;
  capturesCreated: number;
  averageMastery: number;
  averageExamAccuracy: number;
  highlights: string[];
  weakAreas: string[];
  nextWeekSuggestions: string[];
}): string {
  const title = params.spaceName
    ? `# ${params.spaceName} · 学习周报（${params.weekStart} 至 ${params.weekEnd}）`
    : `# 学习周报（${params.weekStart} 至 ${params.weekEnd}）`;

  const lines: string[] = [
    title,
    '',
    '## 一、核心学习数据',
    `- 累计投入时长：约 **${params.studyMinutes} 分钟**`,
    `- 阅读词数：**${params.wordsRead} 词**`,
    `- 完成复习：**${params.reviewsCompleted} 次**`,
    `- 完成规划任务：**${params.tasksCompleted} 项**`,
    `- 完成测验/模考：**${params.examsCompleted} 场**${params.examsCompleted > 0 ? `（平均正确率 ${params.averageExamAccuracy}%）` : ''}`,
    `- 新增摘录笔记：**${params.capturesCreated} 条**`,
    `- 当前平均知识掌握度：**${params.averageMastery}%**`,
    '',
    '## 二、本周亮点'
  ];

  for (const h of params.highlights) lines.push(`- ${h}`);
  lines.push('', '## 三、待巩固薄弱项');
  for (const w of params.weakAreas) lines.push(`- ${w}`);
  lines.push('', '## 四、下周行动建议');
  for (const s of params.nextWeekSuggestions) lines.push(`- ${s}`);

  return lines.join('\n');
}

export async function generateWeeklyReport(
  windowDays = 7,
  opts: WeeklyReportOptions = {}
): Promise<WeeklyReport> {
  const now = opts.now ?? Date.now();
  const days = Math.max(1, Math.min(90, Math.round(windowDays)));
  const today = localDay(new Date(now));
  const startDate = localDay(today, -(days - 1));
  const startMs = startDate.getTime();
  const endMs = localDay(today, 1).getTime();
  const weekStart = dayKey(startDate);
  const weekEnd = dayKey(today);

  const [
    spacesRaw,
    articlesRaw,
    knowledgeRaw,
    readingDaysRange,
    readingRecordsRange,
    timelineRange,
    tasksRaw,
    examsRaw,
    capturesRange,
    wrongRaw,
    flashcardsRaw,
    wordsAll
  ] = await Promise.all([
    db.spaces.toArray(),
    db.articleSummaries.toArray(),
    db.knowledgePoints.toArray(),
    db.readingDays.where('date').between(weekStart, weekEnd, true, true).toArray(),
    opts.spaceId
      ? db.readingRecords.where('[date+articleId]').between([weekStart, ''], [weekEnd, '\uffff'], true, true).toArray()
      : Promise.resolve([]),
    db.timelineEvents.where('createdAt').between(startMs, endMs, true, false).toArray(),
    db.studyTasks.toArray(),
    db.exams.toArray(),
    db.captures.where('createdAt').between(startMs, endMs, true, false).toArray(),
    db.wrongQuestions.toArray(),
    db.flashcards.toArray(),
    db.words.toArray()
  ]);

  const spaceId = opts.spaceId;
  const targetSpace = spaceId ? spacesRaw.find((s) => s.id === spaceId && !s.deletedAt) : undefined;
  const spaceArticleIds = spaceId
    ? new Set(articlesRaw.filter((a) => !a.deletedAt && a.spaceId === spaceId).map((a) => a.id))
    : undefined;

  const events = spaceId ? timelineRange.filter((e) => e.spaceId === spaceId) : timelineRange;
  const kps = knowledgeRaw.filter((kp) => !kp.deletedAt && (!spaceId || kp.spaceId === spaceId));
  const tasksCompleted = tasksRaw.filter((t) => {
    if (t.deletedAt || t.status !== 'done') return false;
    if (spaceId && t.spaceId !== spaceId) return false;
    const ts = t.completedAt ?? t.updatedAt;
    return ts >= startMs && ts < endMs;
  }).length;
  const submittedExams = examsRaw.filter((e) => {
    if (e.deletedAt || e.status !== 'submitted') return false;
    if (spaceId && e.spaceId !== spaceId) return false;
    const ts = e.submittedAt ?? e.updatedAt;
    return ts >= startMs && ts < endMs;
  });
  const capturesCreated = spaceId
    ? capturesRange.filter((c) => c.spaceId === spaceId).length
    : capturesRange.length;
  const openWrongs = wrongRaw.filter((w) => !w.deletedAt && w.status !== 'mastered' && (!spaceId || w.spaceId === spaceId));
  const dueFlashcards = flashcardsRaw.filter((f) => !f.deletedAt && f.srs.due <= now && (!spaceId || f.spaceId === spaceId)).length;
  const dueWords = spaceId ? 0 : wordsAll.filter((w) => w.srs.due <= now).length;

  const wordsRead = spaceId
    ? readingRecordsRange
        .filter((r) => spaceArticleIds?.has(r.articleId))
        .reduce((sum, r) => sum + r.words, 0)
    : readingDaysRange.reduce((sum, r) => sum + r.words, 0);
  const eventSeconds = events.reduce((sum, e) => sum + Math.max(0, e.durationSeconds ?? 0), 0);
  const readingMinutes = wordsRead > 0 ? Math.max(1, Math.round(wordsRead / 180)) : 0;
  const studyMinutes = Math.max(Math.round(eventSeconds / 60), readingMinutes);
  const reviewsCompleted = events.filter((e) => e.type === 'flashcard_reviewed' || e.type === 'word_reviewed').length;

  const avgMastery = kps.length > 0
    ? round1(kps.reduce((sum, kp) => sum + clampMastery(kp.masteryScore), 0) / kps.length)
    : 0;
  const examAccuracies = submittedExams.map(examAccuracyPercent).filter((v): v is number => v !== null);
  const avgExamAcc = examAccuracies.length > 0
    ? round1(examAccuracies.reduce((sum, v) => sum + v, 0) / examAccuracies.length)
    : 0;

  const highlights: string[] = [];
  if (wordsRead > 0) highlights.push(`周期内累计阅读英文 ${wordsRead} 词，保持了稳定的输入节奏。`);
  if (tasksCompleted > 0) highlights.push(`按计划完成 ${tasksCompleted} 项学习任务。`);
  if (reviewsCompleted > 0) highlights.push(`完成 ${reviewsCompleted} 次记忆复习，有效巩固了长期记忆。`);
  if (submittedExams.length > 0) highlights.push(`完成 ${submittedExams.length} 场模拟测验，平均正确率 ${avgExamAcc}%。`);
  if (capturesCreated > 0) highlights.push(`整理 ${capturesCreated} 条阅读摘录与笔记。`);
  if (highlights.length === 0) highlights.push('本周学习记录较少，可以从一篇短文或 5 分钟复习重新启动节奏。');

  const weakKps = kps
    .filter((kp) => clampMastery(kp.masteryScore) < 70)
    .sort((a, b) => clampMastery(a.masteryScore) - clampMastery(b.masteryScore))
    .slice(0, 5);
  const weakAreas: string[] = weakKps.map((kp) => `${kp.name}（当前掌握度 ${round1(clampMastery(kp.masteryScore))}%）`);
  if (openWrongs.length > 0) {
    weakAreas.push(`共有 ${openWrongs.length} 道未完全掌握的错题需要二刷巩固。`);
  }
  if (dueFlashcards + dueWords > 0) {
    weakAreas.push(`当前有 ${dueFlashcards} 张知识闪卡与 ${dueWords} 个生词待复习。`);
  }
  if (weakAreas.length === 0) {
    weakAreas.push('暂无明显薄弱知识点，可适度提升阅读与练习难度。');
  }

  const nextWeekSuggestions: string[] = [];
  if (weakKps.length > 0) {
    nextWeekSuggestions.push(`优先安排专项复习攻克「${weakKps.slice(0, 2).map((k) => k.name).join('、')}」。`);
  }
  if (openWrongs.length > 0) {
    nextWeekSuggestions.push(`每天回看 3–5 道未解决错题，争取连续答对后转为已掌握。`);
  }
  if (dueFlashcards + dueWords > 0) {
    nextWeekSuggestions.push(`先清空到期的 ${dueFlashcards + dueWords} 条复习队列，避免遗忘曲线堆积。`);
  }
  if (nextWeekSuggestions.length === 0) {
    nextWeekSuggestions.push('保持每日阅读与间隔复习节奏，并为下一阶段安排一次综合性自测。');
  }

  const localSummary = buildLocalMarkdownReport({
    weekStart,
    weekEnd,
    spaceName: targetSpace?.name,
    studyMinutes,
    wordsRead,
    reviewsCompleted,
    tasksCompleted,
    examsCompleted: submittedExams.length,
    capturesCreated,
    averageMastery: avgMastery,
    averageExamAccuracy: avgExamAcc,
    highlights,
    weakAreas,
    nextWeekSuggestions
  });

  const baseReport: WeeklyReport = {
    id: crypto.randomUUID(),
    weekStart,
    weekEnd,
    ...(spaceId ? { spaceId } : {}),
    studyMinutes,
    wordsRead,
    reviewsCompleted,
    tasksCompleted,
    examsCompleted: submittedExams.length,
    capturesCreated,
    highlights,
    weakAreas,
    nextWeekSuggestions,
    summaryText: localSummary,
    source: 'local',
    generatedAt: now
  };

  if (!opts.useAi || !aiConfigured()) {
    return baseReport;
  }

  const settings = getAiSettings();
  if (!settings) return baseReport;

  try {
    const prompt =
      '你是严谨的学习教练。请根据以下真实学习数据润色一份简洁、鼓励但实事求是的简体中文 Markdown 周报，并给出 3 条具体可执行的下周行动建议。严禁编造任何未给出的数字或事件。';
    const polished = await complete(
      settings,
      [
        { role: 'system', content: prompt },
        {
          role: 'user',
          content: JSON.stringify({
            weekStart,
            weekEnd,
            spaceName: targetSpace?.name ?? '全课程',
            studyMinutes,
            wordsRead,
            reviewsCompleted,
            tasksCompleted,
            examsCompleted: submittedExams.length,
            averageExamAccuracy: avgExamAcc,
            averageMastery: avgMastery,
            capturesCreated,
            highlights,
            weakAreas,
            nextWeekSuggestions
          })
        }
      ],
      900,
      opts.signal,
      { feature: 'report', spaceId }
    );

    return {
      ...baseReport,
      summaryText: polished.trim() || localSummary,
      source: 'ai'
    };
  } catch (error) {
    const reason = error instanceof Error && error.message ? error.message : 'AI 服务暂时不可用';
    return {
      ...baseReport,
      summaryText: `${localSummary}\n\n> 注：AI 润色暂不可用（${reason}），已自动降级为基于本地真实数据的规则周报。`,
      source: 'local'
    };
  }
}
