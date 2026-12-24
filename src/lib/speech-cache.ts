// Two-tier cache for synthesized narration chunks: a small in-memory LRU plus a persistent
// IndexedDB copy so revisiting a paragraph (even after a reload) plays without re-synthesizing.
export interface CachedSpeech {
  wav: ArrayBuffer;
  duration: number;
}

const MEMORY_MAX_ENTRIES = 64;
const MEMORY_MAX_BYTES = 64 * 1024 * 1024;
const DB_NAME = 'lo-tts-speech-cache';
const STORE = 'clips';
const DB_MAX_ENTRIES = 160;
const DB_MAX_BYTES = 96 * 1024 * 1024;

const memory = new Map<string, CachedSpeech>();
let memoryBytes = 0;

export function getMemorySpeech(key: string): CachedSpeech | undefined {
  const clip = memory.get(key);
  if (!clip) return undefined;
  memory.delete(key);
  memory.set(key, clip);
  return clip;
}

export function putMemorySpeech(key: string, clip: CachedSpeech): void {
  const existing = memory.get(key);
  if (existing) {
    memoryBytes -= existing.wav.byteLength;
    memory.delete(key);
  }
  if (clip.wav.byteLength > 16 * 1024 * 1024) return;
  memory.set(key, clip);
  memoryBytes += clip.wav.byteLength;
  while (memory.size > MEMORY_MAX_ENTRIES || memoryBytes > MEMORY_MAX_BYTES) {
    const oldest = memory.keys().next();
    if (oldest.done) break;
    const removed = memory.get(oldest.value);
    memory.delete(oldest.value);
    if (removed) memoryBytes -= removed.wav.byteLength;
  }
}

interface StoredClip {
  key: string;
  wav: ArrayBuffer;
  duration: number;
  bytes: number;
  at: number;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  if (typeof indexedDB === 'undefined') {
    dbPromise = Promise.resolve(null);
    return dbPromise;
  }
  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'key' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

export async function getStoredSpeech(key: string): Promise<CachedSpeech | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(key);
      request.onsuccess = () => {
        const value = request.result as Partial<StoredClip> | undefined;
        if (value && value.wav instanceof ArrayBuffer && value.wav.byteLength > 0) {
          resolve({ wav: value.wav, duration: Number(value.duration) || 0 });
        } else {
          resolve(null);
        }
      };
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function putStoredSpeech(key: string, clip: CachedSpeech): Promise<void> {
  const db = await openDb();
  if (!db) return;
  const record: StoredClip = {
    key,
    wav: clip.wav,
    duration: clip.duration,
    bytes: clip.wav.byteLength,
    at: Date.now()
  };
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
  void prune(db);
}

function prune(db: IDBDatabase): Promise<void> {
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      const entries: Array<{ key: string; bytes: number; at: number }> = [];
      const request = store.openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (cursor) {
          const value = cursor.value as Partial<StoredClip>;
          entries.push({
            key: String(cursor.key),
            bytes: Number(value.bytes) || 0,
            at: Number(value.at) || 0
          });
          cursor.continue();
          return;
        }
        entries.sort((a, b) => a.at - b.at);
        let bytes = entries.reduce((sum, entry) => sum + entry.bytes, 0);
        let count = entries.length;
        for (const entry of entries) {
          if (bytes <= DB_MAX_BYTES && count <= DB_MAX_ENTRIES) break;
          store.delete(entry.key);
          bytes -= entry.bytes;
          count -= 1;
        }
      };
      request.onerror = () => resolve();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function clearSpeechCache(): void {
  memory.clear();
  memoryBytes = 0;
  dbPromise = null;
}