import { db } from './db';
import { hashBilingualSource, normalizeSource } from './translation-paragraphs';
import type { ContextMeaning } from './types';

export type MeaningEntry = {
  key: string;
  sentence: string;
  value: ContextMeaning;
  lastUsed: number;
};

const LIMIT = 2000;
export async function trimMeanings() {
  const excess = await db.contextMeanings.count() - LIMIT;
  if (excess > 0) await db.contextMeanings.orderBy('lastUsed').limit(excess).delete();
}

export async function meaningCache(word: string, sentence: string, value?: ContextMeaning, signal?: AbortSignal) {
  const normalized = normalizeSource(sentence);
  const key = word.trim().toLowerCase() + ':' + hashBilingualSource(normalized);
  const table = db.contextMeanings;
  try {
    return await db.transaction('rw', table, async () => {
      const cached = value ? undefined : await table.get(key);
      if (!value && (!cached || cached.sentence !== normalized)) return;
      const lastUsed = ((await table.orderBy('lastUsed').last())?.lastUsed ?? 0) + 1;
      if (signal?.aborted) return;
      if (value) {
        await table.put({ key, sentence: normalized, value, lastUsed });
        await trimMeanings();
      } else {
        await table.update(key, { lastUsed });
        return cached?.value;
      }
    });
  } catch {
    // Storage failures must not block a lookup or discard a valid answer.
    return undefined;
  }
}
