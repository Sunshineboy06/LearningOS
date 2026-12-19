import Dexie from 'dexie';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { db } from './db';
import {
  createArticle, deleteArticle, getArticle, getDailyGoal, getHomeStats, getSavedWord, logReading,
  onStatsChanged, onWordsChanged, reviewWord, saveWord, setDailyGoal, unsaveWord
} from './index';
import type { ArticleSummary, Block, DictEntry, SavedWord } from './types';

const originalLogKey = 'lo.readingLog';
const goalKey = 'lo.dailyGoal';

const entry: DictEntry = {
  word: 'study', senses: [{ pos: 'v.', meaning: '学习' }], tags: ['cet4', 'ky'],
  collins: 0, oxford: false, forms: ['study']
};
const context = { articleId: 'fixture', articleTitle: 'Article', sentence: 'We study English every morning.' };

const time = (day: number, hours = 0, minutes = 0) => new Date(2026, 2, day, hours, minutes).getTime();

function dateKey(date: Date): string {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0')).join('-');
}

function addArticle(wordCount: number) {
  return createArticle({ title: 'Reading stats', kind: 'text', blocks: [{ type: 'p', text: 'word '.repeat(wordCount) }] });
}

function storedWord(i: number, at: number): SavedWord {
  const word = `study-${i}`;
  return {
    word,
    entry: { ...entry, word, forms: [word] },
    contexts: [{ ...context, addedAt: at }],
    savedAt: at,
    srs: { due: at, stability: 0, difficulty: 0, elapsedDays: 0, scheduledDays: 0, reps: 0, lapses: 0, state: 0 }
  };
}

afterEach(async () => {
  vi.restoreAllMocks();
  localStorage.clear();
  await db.delete({ disableAutoOpen: false });
});

describe('reading statistics', () => {
  it('places reads on either side of local midnight and orders all 14 days oldest first', async () => {
    const { id } = await addArticle(100);
    await logReading(id, 4, time(1, 8));
    await logReading(id, 12, time(13, 23, 59));
    expect((await getHomeStats(time(13, 23, 59))).todayWordsRead).toBe(12);

    const beforeReading = await getHomeStats(time(14));
    expect(beforeReading.last14Days).toEqual([4, ...Array(11).fill(0), 12, 0]);
    expect(beforeReading.streakDays).toBe(1);

    await logReading(id, 8, time(14));
    const afterReading = await getHomeStats(time(14, 0, 1));
    expect(afterReading.last14Days).toEqual([4, ...Array(11).fill(0), 12, 8]);
    expect(afterReading.todayWordsRead).toBe(8);
    expect(afterReading.streakDays).toBe(2);
  });

  it('moves the week at Monday 00:00 local time, including across a daylight saving change', async () => {
    const { id } = await addArticle(100);
    await logReading(id, 1, time(1, 23, 59));
    await logReading(id, 2, time(2));
    await logReading(id, 4, time(8, 23, 59));
    await logReading(id, 8, time(9));
    await logReading(id, 16, time(10));

    const sunday = await getHomeStats(time(8, 23, 59));
    expect(sunday).toMatchObject({ todayWordsRead: 4, weekWordsRead: 6, lastWeekWordsRead: 1 });
    const monday = await getHomeStats(time(9, 0, 1));
    expect(monday).toMatchObject({ todayWordsRead: 8, weekWordsRead: 8, lastWeekWordsRead: 6, streakDays: 2 });
    expect(monday.last14Days.slice(-3)).toEqual([0, 4, 8]);
  });

  it('counts from yesterday on unread mornings and stops at the first gap', async () => {
    const { id } = await addArticle(100);
    for (const day of [3, 5, 6]) await logReading(id, 1, time(day));
    expect((await getHomeStats(time(7))).streakDays).toBe(2);
    expect((await getHomeStats(time(8))).streakDays).toBe(0);
    await logReading(id, 1, time(8));
    expect((await getHomeStats(time(8))).streakDays).toBe(1);
  });

  it('continues a streak across historical batches and past one year', async () => {
    const log = Object.fromEntries(Array.from({ length: 401 }, (_, i) => [dateKey(new Date(2026, 2, 14 - i)), 1]));
    delete log[dateKey(new Date(2026, 2, 14 - 399))];
    localStorage.setItem(originalLogKey, JSON.stringify(log));

    const stats = await getHomeStats(time(15));
    expect(stats.streakDays).toBe(399);
    expect(stats.last14Days).toEqual([...Array(13).fill(1), 0]);
  });

  it('caps concurrent deltas across days, ignores invalid input and rereads, and preserves history after deletion', async () => {
    const { id } = await addArticle(10);
    const listener = vi.fn();
    const unsubscribe = onStatsChanged(listener);
    try {
      await Promise.all([0, -5, NaN, Infinity, 0.1].map((delta) => logReading(id, delta, time(5))));
      await logReading('missing-article', 5, time(5));
      expect(listener).not.toHaveBeenCalled();

      await Promise.all([logReading(id, 2, time(5)), logReading(id, 4, time(5))]);
      const other = await addArticle(2);
      await logReading(other.id, 1, time(5));
      expect((await getHomeStats(time(5))).todayWordsRead).toBe(7);

      await Promise.all([logReading(id, 7, time(6)), logReading(id, 8, time(6))]);
      await logReading(id, 10, time(7));
      await deleteArticle(id);
      await logReading(id, 1, time(7));
      db.close();
      await db.open();

      const stats = await getHomeStats(time(7));
      expect(stats.last14Days.slice(-3)).toEqual([7, 4, 0]);
      expect(stats.weekWordsRead).toBe(11);
      expect(listener).toHaveBeenCalledTimes(4);
    } finally {
      unsubscribe();
    }
  });
});

describe('reading migration', () => {
  it('upgrades the v1 database and preserves article content, summaries, words, and metadata', async () => {
    const oldDb = new Dexie(db.name);
    oldDb.version(1).stores({ articles: 'id', articleSummaries: 'id, createdAt', words: 'word, savedAt, srs.due', metadata: 'key' });
    const summary: ArticleSummary = {
      id: 'v1-article', title: 'Saved with v1', kind: 'text', wordCount: 3, progress: 0.5,
      createdAt: time(3), updatedAt: time(4)
    };
    const blocks: Block[] = [{ type: 'p', text: 'Three short words.' }];
    const word = storedWord(0, time(3));
    const marker = { key: 'sample-seeded' };
    try {
      await oldDb.open();
      await oldDb.table('articles').add({ id: summary.id, blocks });
      await oldDb.table('articleSummaries').add(summary);
      await oldDb.table('words').add(word);
      await oldDb.table('metadata').add(marker);
    } finally {
      oldDb.close();
    }

    await logReading(summary.id, 12, time(4));
    expect(db.verno).toBe(13);
    expect(db.backendDB().version).toBe(130);
    expect(await getArticle(summary.id)).toEqual({ ...summary, blocks });
    expect(await getSavedWord(word.word)).toEqual({...word,lastMarkedAt:word.savedAt});
    expect(await db.metadata.get(marker.key)).toEqual(marker);
    expect((await getHomeStats(time(4))).todayWordsRead).toBe(3);
  });

  it('imports valid stub data at open and does not replay it after the source key reappears', async () => {
    const raw = JSON.stringify({
      '2026-03-04': 5, '2026-03-05': 7, '2026-02-30': 3, '2026-03-06': -1, '2026-03-07': '8', bad: 15
    });
    localStorage.setItem(originalLogKey, raw);
    const { id } = await addArticle(10);
    expect(localStorage.getItem(originalLogKey)).toBeNull();
    expect(await db.readingRecords.where('articleId').equals('').count()).toBe(2);
    await logReading(id, 3, time(5));

    db.close();
    localStorage.setItem(originalLogKey, raw);
    await db.open();
    expect(localStorage.getItem(originalLogKey)).toBeNull();
    const stats = await getHomeStats(time(5));
    expect(stats.last14Days.slice(-2)).toEqual([5, 10]);
    expect(stats.weekWordsRead).toBe(15);
    expect(await db.readingRecords.count()).toBe(3);
  });
});

describe('wordbook and goals', () => {
  it('counts each exam tag once per new word and reflects saves, reviews and removals immediately', async () => {
    const clock = vi.spyOn(Date, 'now');
    clock.mockReturnValue(time(8, 23, 59));
    await saveWord({ ...entry, word: 'previous-week' }, context);

    const wordsChanged = vi.fn();
    const statsChanged = vi.fn();
    const stopWords = onWordsChanged(wordsChanged);
    const stopStats = onStatsChanged(statsChanged);
    try {
      clock.mockReturnValue(time(9));
      await saveWord({ ...entry, tags: ['cet4', 'ky', 'cet4'] }, context);
      await saveWord({ ...entry, word: 'work', tags: ['cet4'] }, context);
      await saveWord({ ...entry, word: 'plain', tags: [] }, context);
      clock.mockReturnValue(time(10));
      await saveWord({ ...entry, word: 'future' }, context);

      const now = time(9, 0, 1);
      expect(await getHomeStats(now)).toMatchObject({
        savedCount: 5, dueCount: 4, weekNewWords: 3, weekNewByTag: { cet4: 2, ky: 1 }
      });

      await reviewWord(entry.word, 3, now);
      expect((await getHomeStats(now)).dueCount).toBe(3);
      await unsaveWord('work');
      expect(await getHomeStats(now)).toMatchObject({
        savedCount: 4, dueCount: 2, weekNewWords: 2, weekNewByTag: { cet4: 1, ky: 1 }
      });
      expect(wordsChanged).toHaveBeenCalledTimes(6);
      expect(statsChanged).not.toHaveBeenCalled();
    } finally {
      stopWords();
      stopStats();
    }
  });

  it('defaults to 1000 words and signals only persisted changes to a rounded goal of at least 100', async () => {
    expect(getDailyGoal()).toBe(1000);
    const listener = vi.fn();
    const unsubscribe = onStatsChanged(listener);
    try {
      setDailyGoal(875.8);
      expect(localStorage.getItem(goalKey)).toBe('876');
      expect((await getHomeStats(time(9))).dailyGoal).toBe(876);
      setDailyGoal(50);
      setDailyGoal(99.6);
      setDailyGoal(NaN);
      setDailyGoal(Infinity);
      expect(localStorage.getItem(goalKey)).toBe('100');
      expect(getDailyGoal()).toBe(100);
      expect(listener).toHaveBeenCalledTimes(2);
    } finally {
      unsubscribe();
    }
  });
});

it('returns home stats within 50 ms with 10,000 reading records and 1,000 saved words', async () => {
  const now = time(11, 12);
  const wordsByDay = new Map<string, number>();
  const records = Array.from({ length: 10_000 }, (_, i) => {
    const date = dateKey(new Date(2026, 2, 11 - i % 100));
    wordsByDay.set(date, (wordsByDay.get(date) ?? 0) + 1);
    return { date, articleId: `article-${i}`, words: 1 };
  });
  await db.transaction('rw', db.readingRecords, db.readingDays, db.words, async () => {
    await db.readingRecords.bulkAdd(records);
    await db.readingDays.bulkAdd(Array.from(wordsByDay, ([date, words]) => ({ date, words })));
    await db.words.bulkAdd(Array.from({ length: 1000 }, (_, i) => storedWord(i, now)));
  });
  db.close({ disableAutoOpen: false });

  const timings: number[] = [];
  for (let i = 0; i < 5; i++) {
    const start = performance.now();
    const stats = await getHomeStats(now);
    timings.push(performance.now() - start);
    expect(stats).toMatchObject({
      todayWordsRead: 100, streakDays: 100, weekWordsRead: 300, lastWeekWordsRead: 700,
      dueCount: 1000, savedCount: 1000, weekNewWords: 1000, weekNewByTag: { cet4: 1000, ky: 1000 }
    });
  }

  const median = [...timings].sort((a, b) => a - b)[2];
  console.info(`首页统计耗时（毫秒，首次含打开数据库）：${timings.map((ms) => ms.toFixed(2)).join(' / ')}，中位数 ${median.toFixed(2)}`);
  expect(median).toBeLessThan(50);
});
