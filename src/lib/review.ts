import type { Rating, SavedWord } from './types';
import { getSavedWord, listSavedWords } from './words';

// STUB: fixed intervals. Codex replaces with ts-fsrs scheduling and persists the new state.

const STUB_DAYS: Record<Rating, number> = { 1: 0, 2: 1, 3: 3, 4: 7 };

export async function dueWords(now = Date.now()): Promise<SavedWord[]> {
  return (await listSavedWords()).filter((w) => w.srs.due <= now).sort((a, b) => a.srs.due - b.srs.due);
}

export async function dueCount(now = Date.now()): Promise<number> {
  return (await dueWords(now)).length;
}

export async function reviewWord(word: string, rating: Rating, now = Date.now()): Promise<SavedWord> {
  const w = await getSavedWord(word);
  if (!w) throw new Error(`not saved: ${word}`);
  const days = STUB_DAYS[rating];
  w.srs = { ...w.srs, reps: w.srs.reps + 1, due: now + (days === 0 ? 60_000 : days * 86_400_000), lastReview: now, state: 2 };
  return w;
}

export function previewIntervals(_word: SavedWord, _now = Date.now()): Record<Rating, string> {
  return { 1: '1 分钟', 2: '1 天', 3: '3 天', 4: '7 天' };
}
