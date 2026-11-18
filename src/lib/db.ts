import Dexie, { type Table } from 'dexie';
import type { Article, ArticleSummary, SavedWord, TranslationResult } from './types';

type ReadingDay = { date: string; words: number };
type ReadingRecord = ReadingDay & { articleId: string };
type Translation = Omit<TranslationResult, 'cached'> & { source: string; lastUsed: number };

const LEGACY_LOG_KEY = 'lo.readingLog';
const LEGACY_LOG_MIGRATED = 'reading-log-migrated';

class LearningDatabase extends Dexie {
  articles!: Table<Pick<Article, 'id' | 'blocks'>, string>;
  articleSummaries!: Table<ArticleSummary, string>;
  words!: Table<SavedWord, string>;
  metadata!: Table<{ key: string }, string>;
  readingRecords!: Table<ReadingRecord, [string, string]>;
  readingDays!: Table<ReadingDay, string>;
  translations!: Table<Translation, [string, TranslationResult['engine']]>;

  constructor() {
    super('learningos');
    this.version(1).stores({
      articles: 'id',
      articleSummaries: 'id, createdAt',
      words: 'word, savedAt, srs.due',
      metadata: 'key'
    });
    this.version(2).stores({
      readingRecords: '[date+articleId], articleId',
      readingDays: 'date'
    });
    this.version(3).stores({
      translations: '[source+engine], lastUsed'
    });
    this.on('ready', (database) => migrateLegacyReading(database as LearningDatabase), true);
  }
}

function parseLegacyReading(raw: string): ReadingRecord[] {
  let log: unknown;
  try {
    log = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!log || typeof log !== 'object' || Array.isArray(log)) return [];

  const records: ReadingRecord[] = [];
  for (const [date, words] of Object.entries(log)) {
    if (typeof words !== 'number' || !Number.isFinite(words) || words <= 0) continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const midnight = new Date(`${date}T00:00:00Z`);
    if (Number.isNaN(midnight.getTime()) || midnight.toISOString().slice(0, 10) !== date) continue;
    records.push({ date, articleId: '', words });
  }
  return records;
}

async function migrateLegacyReading(database: LearningDatabase): Promise<void> {
  let raw: string | null;
  try {
    raw = localStorage.getItem(LEGACY_LOG_KEY);
  } catch {
    return;
  }
  if (raw === null) return;

  const { metadata, readingRecords, readingDays } = database;
  await database.transaction('rw', metadata, readingRecords, readingDays, async () => {
    if (await metadata.get(LEGACY_LOG_MIGRATED)) return;

    const records = parseLegacyReading(raw);
    if (records.length > 0) {
      const days = await readingDays.bulkGet(records.map(({ date }) => date));
      await readingRecords.bulkAdd(records);
      await readingDays.bulkPut(records.map(({ date, words }, i) => ({ date, words: (days[i]?.words ?? 0) + words })));
    }
    await metadata.add({ key: LEGACY_LOG_MIGRATED });
  });

  // Commit the records and marker before removing the source. A failed cleanup is safe to retry.
  try {
    localStorage.removeItem(LEGACY_LOG_KEY);
  } catch {
    // Storage can become unavailable between reads and writes.
  }
}

export const db = new LearningDatabase();
