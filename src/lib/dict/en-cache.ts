import { db, wordTimestamp } from '../db';
import { nextUpdatedAt } from '../sync-types';
import type { DictEnCacheRecord, Sense } from '../types';
import { emitWordsChanged } from '../words';

/** Old localStorage key; its entries are migrated into db.dictEnCache on first read. */
export const LEGACY_SIMPLE_EN_CACHE_KEY = 'lo.simpleEn.cache.v1';

function normalizeKey(word: string): string {
  return word.trim().toLowerCase();
}

function toSenses(input: string | Sense[]): Sense[] {
  if (typeof input === 'string') {
    return input
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((meaning) => ({ pos: '', meaning }));
  }
  const senses: Sense[] = [];
  for (const sense of input) {
    if (!sense || typeof sense.meaning !== 'string') continue;
    const meaning = sense.meaning.trim();
    if (!meaning) continue;
    const pos = typeof sense.pos === 'string' ? sense.pos.trim() : '';
    senses.push({ pos, meaning });
  }
  return senses;
}

function removeLegacyKey(): void {
  try {
    localStorage.removeItem(LEGACY_SIMPLE_EN_CACHE_KEY);
  } catch {
    // Storage can become unavailable between reads and writes.
  }
}

export async function migrateLegacySimpleEnCache(): Promise<number> {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(LEGACY_SIMPLE_EN_CACHE_KEY);
  } catch {
    return 0;
  }
  if (raw === null) return 0;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    removeLegacyKey();
    return 0;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    removeLegacyKey();
    return 0;
  }

  const records: DictEnCacheRecord[] = [];
  for (const [rawWord, value] of Object.entries(parsed as Record<string, unknown>)) {
    const word = normalizeKey(rawWord);
    if (!word || !value || typeof value !== 'object') continue;
    const entry = value as { text?: unknown; updatedAt?: unknown };
    const text = typeof entry.text === 'string' ? entry.text.trim() : '';
    if (!text) continue;
    const enSenses = toSenses(text);
    if (enSenses.length === 0) continue;
    const updatedAt = typeof entry.updatedAt === 'number' && Number.isFinite(entry.updatedAt)
      ? entry.updatedAt
      : Date.now();
    records.push({ word, enSenses, source: 'ai', updatedAt });
  }

  if (records.length > 0) {
    try {
      await db.transaction('rw', db.dictEnCache, async () => {
        const existing = await db.dictEnCache.bulkGet(records.map((record) => record.word));
        const toWrite = records.filter((record, index) => {
          const current = existing[index];
          return !current || current.updatedAt < record.updatedAt;
        });
        if (toWrite.length > 0) await db.dictEnCache.bulkPut(toWrite);
      });
    } catch {
      // Keep the legacy key so the migration can be retried later.
      return 0;
    }
  }

  removeLegacyKey();
  return records.length;
}

export async function getCachedEnSenses(word: string): Promise<DictEnCacheRecord | undefined> {
  const key = normalizeKey(word);
  if (!key) return undefined;
  try {
    await migrateLegacySimpleEnCache();
    const record = await db.dictEnCache.get(key);
    if (!record || !Array.isArray(record.enSenses) || record.enSenses.length === 0) return undefined;
    return record;
  } catch {
    return undefined;
  }
}

export async function saveCachedEnSenses(
  word: string,
  textOrSenses: string | Sense[],
  model?: string
): Promise<DictEnCacheRecord> {
  const key = normalizeKey(word);
  if (!key) throw new Error('缺少可保存的词条');
  const enSenses = toSenses(textOrSenses);
  if (enSenses.length === 0) throw new Error('简单英文释义为空，无法写入词库');
  const cleanModel = model?.trim();
  const record: DictEnCacheRecord = {
    word: key,
    enSenses,
    source: 'ai',
    ...(cleanModel ? { model: cleanModel } : {}),
    updatedAt: Date.now()
  };

  let wordChanged = false;
  await db.transaction('rw', db.dictEnCache, db.words, async () => {
    await db.dictEnCache.put(record);
    const existing = await db.words.get(key);
    if (existing && !(existing.entry.enSenses && existing.entry.enSenses.length > 0)) {
      const entry = {
        ...existing.entry,
        enSenses: enSenses.map((sense) => ({ pos: sense.pos, meaning: sense.meaning })),
        enSource: 'ai' as const
      };
      await db.words.put({
        ...existing,
        entry,
        updatedAt: nextUpdatedAt(wordTimestamp(existing))
      });
      wordChanged = true;
    }
  });
  if (wordChanged) emitWordsChanged();
  return record;
}

export async function deleteCachedEnSenses(word: string): Promise<void> {
  const key = normalizeKey(word);
  if (!key) return;
  try {
    await db.dictEnCache.delete(key);
  } catch {
    // Cache cleanup failures are not fatal.
  }
}
