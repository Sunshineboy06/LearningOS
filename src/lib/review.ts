import { fsrs } from 'ts-fsrs';
import { db } from './db';
import type { Rating, SavedWord } from './types';
import { cardFromSrs, srsFromCard, updateWordSrs } from './words';

const scheduler = fsrs({ enable_fuzz: true });

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const MONTH = 30 * DAY;
const YEAR = 365 * DAY;

function formatInterval(milliseconds: number): string {
  if (milliseconds < HOUR) return `${Math.max(1, Math.round(milliseconds / MINUTE))} 分钟`;
  if (milliseconds < DAY) return `${Math.round(milliseconds / HOUR)} 小时`;
  if (milliseconds < WEEK) return `${Math.round(milliseconds / DAY)} 天`;
  if (milliseconds < MONTH) return `${Math.round(milliseconds / WEEK)} 周`;
  if (milliseconds < YEAR) return `${Math.round(milliseconds / MONTH)} 个月`;
  return `${Math.round(milliseconds / YEAR * 10) / 10} 年`;
}

export async function dueWords(now = Date.now()): Promise<SavedWord[]> {
  return db.words.where('srs.due').belowOrEqual(now).toArray();
}

export async function dueCount(now = Date.now()): Promise<number> {
  return db.words.where('srs.due').belowOrEqual(now).count();
}

export async function reviewWord(word: string, rating: Rating, now = Date.now()): Promise<SavedWord> {
  return updateWordSrs(word, (state) => srsFromCard(scheduler.next(cardFromSrs(state), now, rating).card));
}

export function previewIntervals(word: SavedWord, now = Date.now()): Record<Rating, string> {
  const preview = scheduler.repeat(cardFromSrs(word.srs), now);
  const interval = (rating: Rating) => formatInterval(preview[rating].card.due.getTime() - now);
  return { 1: interval(1), 2: interval(2), 3: interval(3), 4: interval(4) };
}
