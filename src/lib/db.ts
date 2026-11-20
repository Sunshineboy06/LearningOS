import Dexie, { type Table } from 'dexie';
import type { Article, ArticleSummary, ExerciseAnswer, ExerciseResult, ExerciseSet, SavedWord, TranslationResult } from './types';
import { nextUpdatedAt, type SyncAcknowledgement, type SyncCheckpoint } from './sync-types';

type ReadingDay = { date: string; words: number };
type ReadingRecord = ReadingDay & { articleId: string };
type Metadata = { key: string; value?: string };
export type DeviceReadingDay = ReadingDay & { deviceId: string; updatedAt: number; deleted?: boolean };
export type StoredWord = SavedWord & { updatedAt?: number };
type Translation = Omit<TranslationResult, 'cached'> & { source: string; lastUsed: number };
type ExerciseAttempt = { id?: number; setId: string; answer: ExerciseAnswer; result: ExerciseResult };

const LEGACY_LOG_KEY = 'lo.readingLog';
const LEGACY_LOG_MIGRATED = 'reading-log-migrated';
export const DEVICE_KEY = 'device-id';

export function wordTimestamp(word: StoredWord): number {
  return word.updatedAt ?? word.contexts.reduce(
    (latest, context) => Math.max(latest, context.addedAt),
    Math.max(word.savedAt, word.srs.lastReview ?? 0)
  );
}

export async function deviceId(metadata: Table<Metadata, string>): Promise<string> {
  const current = (await metadata.get(DEVICE_KEY))?.value;
  if (current) return current;
  const value = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
  await metadata.put({ key: DEVICE_KEY, value });
  return value;
}

class LearningDatabase extends Dexie {
  articles!: Table<Pick<Article, 'id' | 'blocks'>, string>;
  articleSummaries!: Table<ArticleSummary, string>;
  words!: Table<StoredWord, string>;
  metadata!: Table<Metadata, string>;
  readingRecords!: Table<ReadingRecord, [string, string]>;
  readingDays!: Table<ReadingDay, string>;
  translations!: Table<Translation, [string, TranslationResult['engine']]>;
  wordTombstones!: Table<{ word: string; updatedAt: number }, string>;
  deviceReadingDays!: Table<DeviceReadingDay, [string, string]>;
  syncCheckpoints!: Table<SyncCheckpoint, string>;
  syncAcknowledgements!: Table<SyncAcknowledgement, [string, SyncAcknowledgement['kind'], string]>;
  exerciseSets!: Table<ExerciseSet, string>;
  exerciseAttempts!: Table<ExerciseAttempt, number>;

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
    this.version(4).stores({
      wordTombstones: 'word',
      deviceReadingDays: '[date+deviceId], date',
      syncCheckpoints: 'key',
      syncAcknowledgements: '[owner+kind+key], owner'
    }).upgrade(async (tx) => {
      const ownDevice = await deviceId(tx.table('metadata'));
      await tx.table<StoredWord>('words').toCollection().modify((word) => {
        word.updatedAt = wordTimestamp(word);
      });
      const days = await tx.table<ReadingDay>('readingDays').toArray();
      await tx.table<DeviceReadingDay>('deviceReadingDays').bulkPut(days.map((day) => ({
        ...day, deviceId: ownDevice, updatedAt: 0
      })));
    });
    this.version(5).stores({
      exerciseSets: 'id, articleId',
      exerciseAttempts: '++id, setId'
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

  const { metadata, readingRecords, readingDays, deviceReadingDays } = database;
  await database.transaction('rw', [metadata, readingRecords, readingDays, deviceReadingDays], async () => {
    if (await metadata.get(LEGACY_LOG_MIGRATED)) return;

    const records = parseLegacyReading(raw);
    if (records.length > 0) {
      const days = await readingDays.bulkGet(records.map(({ date }) => date));
      const ownDevice = await deviceId(metadata);
      const deviceDays = await deviceReadingDays.bulkGet(records.map(({ date }) => [date, ownDevice]));
      await readingRecords.bulkAdd(records);
      await readingDays.bulkPut(records.map(({ date, words }, i) => ({ date, words: (days[i]?.words ?? 0) + words })));
      await deviceReadingDays.bulkPut(records.map(({ date, words }, i) => ({
        date, deviceId: ownDevice, words: (deviceDays[i]?.words ?? 0) + words,
        updatedAt: deviceDays[i] ? nextUpdatedAt(deviceDays[i].updatedAt) : 0
      })));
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
