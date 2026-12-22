// Local UI state for daily-push cards (saved / not interested). These are lightweight preferences
// stored on this device; the pushed article itself is already stored locally by the core service
// and stays readable offline even if the browser refuses localStorage.
import type { BookshelfItem } from '../../lib';

const SAVED_KEY = 'lo.reading.push.saved.v1';
const DISMISSED_KEY = 'lo.reading.push.dismissed.v1';

export const PUSH_STATE_KEYS = {
  saved: SAVED_KEY,
  dismissed: DISMISSED_KEY
} as const;

/** Stable identity for a pushed item: URL+content hash first, article id as fallback. */
export function pushKey(item: Pick<BookshelfItem, 'articleId' | 'contentHash'>): string {
  return item.contentHash || item.articleId;
}

function readSet(key: string): Set<string> {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((value): value is string => typeof value === 'string'));
  } catch {
    return new Set();
  }
}

function writeSet(key: string, values: Set<string>): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, JSON.stringify([...values]));
  } catch {
    // Storage is a convenience; the in-memory state still controls this session.
  }
}

export function readSavedPushKeys(): Set<string> {
  return readSet(SAVED_KEY);
}

export function writeSavedPushKeys(values: Set<string>): void {
  writeSet(SAVED_KEY, values);
}

export function readDismissedPushKeys(): Set<string> {
  return readSet(DISMISSED_KEY);
}

export function writeDismissedPushKeys(values: Set<string>): void {
  writeSet(DISMISSED_KEY, values);
}
