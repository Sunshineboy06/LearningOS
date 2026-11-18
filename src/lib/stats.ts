import type { HomeStats } from './types';
import { createSignal } from './events';
import { listSavedWords } from './words';
import { dueCount } from './review';

// STUB (coordinator): reading log kept in localStorage, numbers are real but simple.
// Codex replaces with a Dexie reading log, proper local-time day/week boundaries and tests;
// signatures stay.

const LOG_KEY = 'lo.readingLog';
const GOAL_KEY = 'lo.dailyGoal';
const DAY = 86_400_000;

const changed = createSignal();
export const onStatsChanged = changed.subscribe;

type Log = Record<string, number>; // 'YYYY-MM-DD' -> words read

const dayKey = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function readLog(): Log {
  try {
    return JSON.parse(localStorage.getItem(LOG_KEY) ?? '{}') as Log;
  } catch {
    return {};
  }
}

function startOfWeek(now: number): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

/** The reader reports newly read words (e.g. the delta in progress × wordCount). */
export async function logReading(_articleId: string, wordsRead: number, now = Date.now()): Promise<void> {
  if (!(wordsRead > 0)) return;
  const log = readLog();
  const key = dayKey(now);
  log[key] = (log[key] ?? 0) + Math.round(wordsRead);
  localStorage.setItem(LOG_KEY, JSON.stringify(log));
  changed.emit();
}

export function getDailyGoal(): number {
  const n = Number(localStorage.getItem(GOAL_KEY));
  return Number.isFinite(n) && n > 0 ? n : 1000;
}

export function setDailyGoal(words: number): void {
  localStorage.setItem(GOAL_KEY, String(Math.max(100, Math.round(words))));
  changed.emit();
}

export async function getHomeStats(now = Date.now()): Promise<HomeStats> {
  const log = readLog();
  const last14Days = Array.from({ length: 14 }, (_, i) => log[dayKey(now - (13 - i) * DAY)] ?? 0);

  let streakDays = 0;
  for (let i = last14Days[13] > 0 ? 0 : 1; i < 366; i++) {
    if ((log[dayKey(now - i * DAY)] ?? 0) > 0) streakDays++;
    else break;
  }

  const weekStart = startOfWeek(now);
  const sumBetween = (from: number, to: number) =>
    Object.entries(log).reduce((n, [k, v]) => {
      const t = new Date(`${k}T12:00:00`).getTime();
      return t >= from && t < to ? n + v : n;
    }, 0);

  const words = await listSavedWords();
  const weekNew = words.filter((w) => w.savedAt >= weekStart);
  const weekNewByTag: HomeStats['weekNewByTag'] = {};
  for (const w of weekNew) for (const tag of w.entry.tags) weekNewByTag[tag] = (weekNewByTag[tag] ?? 0) + 1;

  return {
    todayWordsRead: last14Days[13],
    dailyGoal: getDailyGoal(),
    streakDays,
    last14Days,
    weekWordsRead: sumBetween(weekStart, now + DAY),
    lastWeekWordsRead: sumBetween(weekStart - 7 * DAY, weekStart),
    dueCount: await dueCount(now),
    savedCount: words.length,
    weekNewWords: weekNew.length,
    weekNewByTag
  };
}
