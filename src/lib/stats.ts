import { db } from './db';
import { createSignal } from './events';
import { dueCount } from './review';
import type { HomeStats } from './types';

const GOAL_KEY = 'lo.dailyGoal';
const DEFAULT_GOAL = 1000;
const MIN_GOAL = 100;
const HISTORY_DAYS = 14;
const STREAK_BATCH_DAYS = 366;

const changed = createSignal();
export const onStatsChanged = changed.subscribe;

function dayKey(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function localDay(date: Date, offset = 0): Date {
  const shifted = new Date(date);
  shifted.setDate(shifted.getDate() + offset);
  shifted.setHours(0, 0, 0, 0);
  return shifted;
}

/** The reader reports only newly read words. Cap the lifetime total across all days. */
export async function logReading(articleId: string, wordsRead: number, now = Date.now()): Promise<void> {
  if (!Number.isFinite(wordsRead) || wordsRead <= 0) return;
  const increment = Math.round(wordsRead);
  if (increment === 0) return;

  const date = dayKey(new Date(now));
  const { articleSummaries, readingRecords, readingDays } = db;
  const recorded = await db.transaction('rw', articleSummaries, readingRecords, readingDays, async () => {
    const article = await articleSummaries.get(articleId);
    if (!article || article.wordCount <= 0) return false;

    const history = await readingRecords.where('articleId').equals(articleId).toArray();
    const lifetimeWords = history.reduce((sum, record) => sum + record.words, 0);
    const additional = Math.min(increment, article.wordCount - lifetimeWords);
    if (additional <= 0) return false;

    const articleDayWords = history.find((record) => record.date === date)?.words ?? 0;
    const day = await readingDays.get(date);
    await readingRecords.put({ date, articleId, words: articleDayWords + additional });
    await readingDays.put({ date, words: (day?.words ?? 0) + additional });
    return true;
  });
  if (recorded) changed.emit();
}

export function getDailyGoal(): number {
  const stored = Number(localStorage.getItem(GOAL_KEY));
  return Number.isFinite(stored) && stored > 0 ? Math.max(MIN_GOAL, Math.round(stored)) : DEFAULT_GOAL;
}

export function setDailyGoal(words: number): void {
  if (!Number.isFinite(words)) return;
  const goal = Math.max(MIN_GOAL, Math.round(words));
  if (goal === getDailyGoal()) return;
  localStorage.setItem(GOAL_KEY, String(goal));
  changed.emit();
}

async function countStreak(last14Days: number[], oldest: Date): Promise<number> {
  const todayIndex = last14Days.length - 1;
  const end = last14Days[todayIndex] > 0 ? todayIndex : todayIndex - 1;
  let index = end;
  while (index >= 0 && last14Days[index] > 0) index--;

  let streak = end - index;
  if (index >= 0) return streak;

  // Only look farther back when the streak reaches the start of the chart.
  let before = oldest;
  for (;;) {
    const from = localDay(before, -STREAK_BATCH_DAYS);
    const records = await db.readingDays.where('date').between(dayKey(from), dayKey(before), true, false).toArray();
    let expected = localDay(before, -1);
    for (let i = records.length - 1; i >= 0; i--) {
      if (records[i].date !== dayKey(expected) || records[i].words <= 0) return streak;
      streak++;
      expected = localDay(expected, -1);
    }
    if (expected >= from) return streak;
    before = from;
  }
}

export async function getHomeStats(now = Date.now()): Promise<HomeStats> {
  const today = localDay(new Date(now));
  const dates = Array.from({ length: HISTORY_DAYS }, (_, i) => localDay(today, i - HISTORY_DAYS + 1));
  const monday = localDay(today, -((today.getDay() + 6) % 7));
  const mondayKey = dayKey(monday);
  const previousMondayKey = dayKey(localDay(monday, -7));
  const dateKeys = dates.map(dayKey);
  const dailyGoal = getDailyGoal();

  return db.transaction('r', db.readingDays, db.words, async () => {
    const [days, weekNew, savedCount, due] = await Promise.all([
      db.readingDays.where('date').between(dateKeys[0], dateKeys[HISTORY_DAYS - 1], true, true).toArray(),
      db.words.where('savedAt').between(monday.getTime(), now, true, true).toArray(),
      db.words.count(),
      dueCount(now)
    ]);

    const wordsByDay = new Map<string, number>();
    let weekWordsRead = 0;
    let lastWeekWordsRead = 0;
    for (const { date, words } of days) {
      wordsByDay.set(date, words);
      if (date >= mondayKey) weekWordsRead += words;
      else if (date >= previousMondayKey) lastWeekWordsRead += words;
    }

    const weekNewByTag: HomeStats['weekNewByTag'] = {};
    for (const { entry } of weekNew) {
      for (const tag of new Set(entry.tags)) weekNewByTag[tag] = (weekNewByTag[tag] ?? 0) + 1;
    }

    const last14Days = dateKeys.map((date) => wordsByDay.get(date) ?? 0);
    return {
      todayWordsRead: last14Days[HISTORY_DAYS - 1],
      dailyGoal,
      streakDays: await countStreak(last14Days, dates[0]),
      last14Days,
      weekWordsRead,
      lastWeekWordsRead,
      dueCount: due,
      savedCount,
      weekNewWords: weekNew.length,
      weekNewByTag
    };
  });
}
