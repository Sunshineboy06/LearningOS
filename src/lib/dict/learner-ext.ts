import type { DictLearnerExtension, DictLearnerExtMeta } from '../types';
import { getDictionaryProvider } from './provider';

const EXT_CACHE_NAME = 'lo-dict-ext-v1';
const shards = new Map<string, Promise<Record<string, DictLearnerExtension> | null>>();
let metaPromise: Promise<DictLearnerExtMeta | null> | undefined;

function clearMemory(): void {
  shards.clear();
  metaPromise = undefined;
}

if (typeof navigator !== 'undefined') {
  navigator.serviceWorker?.addEventListener('message', (event) => {
    if (event.data?.type === 'dictionary-updated') {
      clearMemory();
      // The service worker owns the active versioned dictionary cache; drop the older
      // page-side extension fallback so an updated dictionary never mixes versions.
      if (typeof caches !== 'undefined' && typeof caches.delete === 'function') {
        void caches.delete(EXT_CACHE_NAME).catch(() => {});
      }
    }
  });
  navigator.serviceWorker?.addEventListener('controllerchange', clearMemory);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extBaseUrl(relPath: string): string {
  const base = typeof document !== 'undefined' && document.baseURI
    ? document.baseURI
    : 'http://localhost/';
  return new URL(relPath, base).href;
}

async function readFromCache(url: string): Promise<Response | undefined> {
  if (typeof caches === 'undefined') return undefined;
  try {
    const cache = await caches.open(EXT_CACHE_NAME);
    return (await cache.match(url)) ?? undefined;
  } catch {
    return undefined;
  }
}

async function writeToCache(url: string, res: Response): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const cache = await caches.open(EXT_CACHE_NAME);
    await cache.put(url, res);
  } catch {
    // Cache API errors must never break dictionary lookup
  }
}

async function fetchJsonWithOfflineCache<T>(relPath: string): Promise<T | null> {
  const url = extBaseUrl(relPath);
  try {
    const res = await fetch(url);
    if (res.ok) {
      await writeToCache(url, res.clone());
      return (await res.json()) as T;
    }
  } catch {
    // Offline or network unavailable: try Cache API fallback
  }
  const cached = await readFromCache(url);
  if (cached && cached.ok) {
    try {
      return (await cached.json()) as T;
    } catch {
      return null;
    }
  }
  return null;
}

export async function getDictLearnerMeta(): Promise<DictLearnerExtMeta | null> {
  metaPromise ??= fetchJsonWithOfflineCache<DictLearnerExtMeta>('dict/ext/meta.json')
    .then((data) => (isRecord(data) && typeof data.version === 'string' ? data : null))
    .catch(() => null);
  const meta = await metaPromise;
  if (!meta) metaPromise = undefined;
  return meta;
}

async function loadExtShard(letter: string): Promise<Record<string, DictLearnerExtension> | null> {
  if (!/^[a-z]$/.test(letter)) return null;
  const cached = shards.get(letter);
  if (cached) return cached;
  const pending = fetchJsonWithOfflineCache<unknown>(`dict/ext/${letter}.json`)
    .then((data) => {
      if (!isRecord(data)) return null;
      const entries = isRecord(data.entries) ? data.entries : data;
      return entries as Record<string, DictLearnerExtension>;
    })
    .catch(() => null);
  shards.set(letter, pending);
  const result = await pending;
  if (!result && shards.get(letter) === pending) {
    shards.delete(letter);
  }
  return result;
}

/**
 * Lazily load learner-facing extension data (collocations, examples, secondary senses,
 * confusables, derivations, POS pronunciations, anomaly notes) from `public/dict/ext/<letter>.json`.
 * Never blocks or throws when extension shards are absent or offline.
 */
export async function lookupLearnerExtension(word: string): Promise<DictLearnerExtension | null> {
  const normalized = typeof word === 'string' ? word.trim() : '';
  if (!normalized || !/^[A-Za-z]/.test(normalized)) return null;
  const provider = getDictionaryProvider();
  if (provider) {
    try {
      return await provider.learnerExtension(normalized);
    } catch {
      // Fall through to the JSON extension shards below.
    }
  }
  const letter = normalized[0].toLowerCase();
  const shard = await loadExtShard(letter);
  if (!shard) return null;

  if (Object.hasOwn(shard, normalized)) {
    return shard[normalized];
  }
  const lower = normalized.toLowerCase();
  if (Object.hasOwn(shard, lower)) {
    return shard[lower];
  }
  for (const [key, val] of Object.entries(shard)) {
    if (key.toLowerCase() === lower) return val;
  }
  return null;
}

export function clearLearnerExtCache(): void {
  shards.clear();
  metaPromise = undefined;
}
