import { requestAccount } from './account-api';
import { db, wordTimestamp } from './db';
import { lookup } from './dict';
import { dailyGoalRecord, emitStatsChanged, storeDailyGoal, storeDeviceReadingDay } from './stats';
import type { SyncBatch, SyncCheckpoint, SyncRecord } from './sync-types';
import { AccountError, type AccountUser, type DictEntry, type SrsState } from './types';
import { emitWordsChanged } from './words';

const MAX_RECORDS = 500;
const MAX_BODY_BYTES = 1024 * 1024;
const MAX_RECORD_BYTES = 16 * 1024;
const encoder = new TextEncoder();
type WordRecord = Extract<SyncRecord, { kind: 'word'; deleted: false }>;

export const accountKey = ({ username, createdAt }: AccountUser): string => JSON.stringify([username, createdAt]);
const recordKey = ({ kind, key }: Pick<SyncRecord, 'kind' | 'key'>): string => kind + ':' + key;

function wireSrs(srs: SrsState): SrsState {
  const { due, stability, difficulty, elapsedDays, scheduledDays, reps, lapses, state, lastReview } = srs;
  return { due, stability, difficulty, elapsedDays, scheduledDays, reps, lapses, state, lastReview };
}

async function pendingRecords(owner: string): Promise<SyncRecord[]> {
  const { words, wordTombstones, deviceReadingDays, syncAcknowledgements } = db;
  return db.transaction('r', [words, wordTombstones, deviceReadingDays, syncAcknowledgements], async () => {
    const confirmations = await syncAcknowledgements.where('owner').equals(owner).toArray();
    const acknowledged = new Map(confirmations.map((record) => [recordKey(record), record.updatedAt]));
    const pending: SyncRecord[] = [];
    const needsUpload = (kind: SyncRecord['kind'], key: string, updatedAt: number) =>
      updatedAt > (acknowledged.get(recordKey({ kind, key })) ?? -1);

    await words.each((word) => {
      const updatedAt = wordTimestamp(word);
      if (needsUpload('word', word.word, updatedAt)) pending.push({
        kind: 'word', key: word.word, updatedAt, deleted: false,
        data: { contexts: word.contexts, savedAt: word.savedAt, srs: wireSrs(word.srs) }
      });
    });
    await wordTombstones.each(({ word, updatedAt }) => {
      if (needsUpload('word', word, updatedAt)) pending.push({
        kind: 'word', key: word, updatedAt, deleted: true, data: null
      });
    });
    await deviceReadingDays.each(({ date, deviceId, updatedAt, words, deleted }) => {
      const key = `${date}:${deviceId}`;
      if (needsUpload('day', key, updatedAt)) pending.push(deleted
        ? { kind: 'day', key, updatedAt, deleted: true, data: null }
        : { kind: 'day', key, updatedAt, deleted: false, data: { words } });
    });
    const goal = dailyGoalRecord();
    if (goal && needsUpload(goal.kind, goal.key, goal.updatedAt)) pending.push(goal);
    return pending;
  });
}

export async function syncSnapshot(owner: string): Promise<{ pending: number; lastSyncedAt?: number }> {
  const [records, checkpoint] = await Promise.all([pendingRecords(owner), db.syncCheckpoints.get(owner)]);
  return { pending: records.length, lastSyncedAt: checkpoint?.lastSyncedAt };
}

function checkpointFor(owner: string): Promise<SyncCheckpoint> {
  return db.syncCheckpoints.get(owner).then((checkpoint) => checkpoint ?? { key: owner, cursor: 0 });
}

async function acknowledge(owner: string, records: SyncRecord[]): Promise<void> {
  const keys = records.map(({ kind, key }): [string, SyncRecord['kind'], string] => [owner, kind, key]);
  const previous = await db.syncAcknowledgements.bulkGet(keys);
  await db.syncAcknowledgements.bulkPut(records.flatMap(({ kind, key, updatedAt }, index) =>
    updatedAt > (previous[index]?.updatedAt ?? -1) ? [{ owner, kind, key, updatedAt }] : []
  ));
}

async function push(checkpoint: SyncCheckpoint, batch: SyncBatch, signal: AbortSignal): Promise<void> {
  const { syncAcknowledgements, syncCheckpoints } = db;
  signal.throwIfAborted();
  if (!checkpoint.batch) {
    checkpoint.batch = batch;
    await syncCheckpoints.put(checkpoint);
  }
  try {
    await requestAccount('sync', { post: true, body: batch, signal });
  } catch (error) {
    // These responses definitively reject the batch, so a corrected local record can be sent.
    if (error instanceof AccountError && error.code === 'invalid' && [400, 409, 413].includes(error.status ?? 0)) {
      delete checkpoint.batch;
      await syncCheckpoints.put(checkpoint);
    }
    throw error;
  }
  signal.throwIfAborted();
  await db.transaction('rw', [syncAcknowledgements, syncCheckpoints], async () => {
    await acknowledge(checkpoint.key, batch.records);
    delete checkpoint.batch;
    // Only a pull can advance the read cursor. The push cursor can cover another device's writes.
    await syncCheckpoints.put(checkpoint);
  });
}

function fallbackEntry(word: string): DictEntry {
  return { word, senses: [], tags: [], forms: [word], collins: 0, oxford: false };
}

function receivedSrs({ srs, savedAt }: WordRecord['data']): SrsState & { learningSteps: number } {
  const state = [0, 1, 2, 3].includes(srs.state) ? srs.state : 0;
  const due = srs.due ?? savedAt;
  // S1 does not accept learningSteps. The default second learning step is ten minutes.
  const learningSteps = state === 1 && srs.lastReview !== undefined && due - srs.lastReview === 600_000 ? 1 : 0;
  return {
    due, learningSteps, stability: srs.stability ?? 0, difficulty: srs.difficulty ?? 0,
    elapsedDays: srs.elapsedDays ?? 0, scheduledDays: srs.scheduledDays ?? 0,
    reps: srs.reps ?? 0, lapses: srs.lapses ?? 0, state, lastReview: srs.lastReview
  };
}

async function mergePage(checkpoint: SyncCheckpoint, records: SyncRecord[], signal: AbortSignal): Promise<void> {
  const { words, wordTombstones, deviceReadingDays, readingDays, syncCheckpoints, syncAcknowledgements } = db;
  const wordUpdates = records.filter((record): record is WordRecord => record.kind === 'word' && !record.deleted);
  const localWords = await words.bulkGet(wordUpdates.map(({ key }) => key));
  const entries = new Map<string, DictEntry>();
  await Promise.all(wordUpdates.map(async ({ key, updatedAt }, index) => {
    const local = localWords[index];
    if (local && wordTimestamp(local) >= updatedAt) return;
    entries.set(key, (await lookup(key)).entry ?? fallbackEntry(key));
  }));

  signal.throwIfAborted();
  let wordsChanged = false;
  let statsChanged = false;
  await db.transaction('rw', [words, wordTombstones, deviceReadingDays, readingDays, syncCheckpoints, syncAcknowledgements], async () => {
    for (const record of records) {
      const { kind, key, updatedAt, deleted, data } = record;
      if (kind === 'word') {
        const existing = await words.get(key);
        const previous = existing ? wordTimestamp(existing) : (await wordTombstones.get(key))?.updatedAt ?? -1;
        if (updatedAt <= previous) continue;
        if (deleted) {
          await words.delete(key);
          await wordTombstones.put({ word: key, updatedAt });
        } else {
          const entry = entries.get(key) ?? fallbackEntry(key);
          await words.put({
            word: key, entry: { ...entry, word: key }, contexts: data.contexts,
            savedAt: data.savedAt, srs: receivedSrs(data), updatedAt
          });
          await wordTombstones.delete(key);
        }
        wordsChanged = true;
      } else if (kind === 'day') {
        const [date, deviceId] = key.split(':');
        const previous = await deviceReadingDays.get([date, deviceId]);
        if (updatedAt <= (previous?.updatedAt ?? -1)) continue;
        await storeDeviceReadingDay({ date, deviceId, words: deleted ? 0 : data.words, updatedAt, deleted }, previous);
        statsChanged = true;
      } else if (updatedAt > (dailyGoalRecord()?.updatedAt ?? -1)) {
        storeDailyGoal(record);
        statsChanged = true;
      }
    }
    await acknowledge(checkpoint.key, records);
    await syncCheckpoints.put(checkpoint);
  });
  if (wordsChanged) emitWordsChanged();
  if (wordsChanged || statsChanged) emitStatsChanged();
}

type SyncPage = { records: SyncRecord[]; cursor: number; hasMore: boolean };

export async function synchronize(
  owner: string,
  signal: AbortSignal,
  onPending: (count: number) => void
): Promise<void> {
  const checkpoint = await checkpointFor(owner);
  if (checkpoint.batch) await push(checkpoint, checkpoint.batch, signal);
  const pending = await pendingRecords(owner);
  let remaining = pending.length;
  onPending(remaining);
  let batch: SyncBatch = { requestId: crypto.randomUUID(), records: [] };
  let bytes = 64; // JSON envelope, including the UUID.
  let largestRecord: SyncRecord | undefined;
  const flush = async () => {
    if (!batch.records.length) return;
    await push(checkpoint, batch, signal);
    remaining -= batch.records.length;
    onPending(remaining);
    batch = { requestId: crypto.randomUUID(), records: [] };
    bytes = 64;
  };
  for (const record of pending) {
    if (encoder.encode(JSON.stringify(record.data)).byteLength > MAX_RECORD_BYTES) {
      largestRecord ??= record;
      continue;
    }
    const size = encoder.encode(JSON.stringify(record)).byteLength + 1;
    if (batch.records.length >= MAX_RECORDS || bytes + size > MAX_BODY_BYTES) await flush();
    batch.records.push(record);
    bytes += size;
  }
  await flush();

  let hasMore: boolean;
  do {
    const previous = checkpoint.cursor;
    const page = await requestAccount<SyncPage>(`sync?since=${previous}&limit=${MAX_RECORDS}`, { signal });
    if (!Array.isArray(page.records) || !Number.isSafeInteger(page.cursor) || page.cursor < previous ||
      typeof page.hasMore !== 'boolean' || (page.hasMore && page.cursor === previous)) {
      throw new AccountError('server', '账号服务返回了无效的同步游标，请稍后再试');
    }
    checkpoint.cursor = page.cursor;
    hasMore = page.hasMore;
    if (page.records.length || checkpoint.cursor !== previous) await mergePage(checkpoint, page.records, signal);
  } while (hasMore);

  if (largestRecord) {
    throw new AccountError('invalid', `“${largestRecord.key}”的内容超过单条同步上限 16 KB，已保留在本机`);
  }
  signal.throwIfAborted();
  checkpoint.lastSyncedAt = Date.now();
  await db.syncCheckpoints.put(checkpoint);
}
