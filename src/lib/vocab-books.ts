// Vocabulary book system: catalogue, my books, active book, daily new words and the globally
// shared memorized state. Word lists are generated under ./wordbooks and loaded lazily per book.
// Memorized state and FSRS scheduling live only on `words`, so every book shares one truth.
import { createEmptyCard, fsrs } from 'ts-fsrs';
import { db, wordTimestamp, type StoredVocabBook, type StoredWord } from './db';
import { exactEntry } from './dict';
import { timelineChanged } from './events';
import { dueCount } from './review';
import { localDate } from './study-utils';
import { nextUpdatedAt } from './sync-types';
import type {
  DictEntry,
  Rating,
  SavedWord,
  VocabBookInfo,
  VocabBookStatus,
  VocabBookToday,
  VocabBookWord,
  VocabGoal,
  VocabGoalState,
  VocabWordMeta
} from './types';
import { emitVocabChanged } from './vocab';
import { cardFromSrs, emitWordsChanged, plainEntry, publicWord, srsFromCard } from './words';
import {
  VOCAB_GOALS,
  WORD_BOOKS,
  loadWordBookData,
  loadWordBookWordIndex,
  type WordBookWordIndex,
  type WordBookWordRow
} from './wordbooks';

const scheduler = fsrs({ enable_fuzz: true });
const GOAL_STATE_KEY = 'vocab.goalState';
const ACTIVE_BOOK_KEY = 'vocab.activeBook';
const DAILY_NEW_KEY = 'vocab.dailyNew';
const DEFAULT_DAILY_NEW = 10;
const MAX_DAILY_NEW = 200;

const VALID_GOALS = new Set<string>(VOCAB_GOALS);
const BOOK_BY_ID = new Map(WORD_BOOKS.map((book) => [book.id, book]));

function sortedBooks(): readonly VocabBookInfo[] {
  return [...WORD_BOOKS].sort((a, b) => a.recommendedOrder - b.recommendedOrder);
}

function normalizeGoals(raw: unknown): VocabGoal[] {
  if (!Array.isArray(raw)) return [];
  const goals: VocabGoal[] = [];
  for (const value of raw) {
    if (typeof value !== 'string' || !VALID_GOALS.has(value)) continue;
    const goal = value as VocabGoal;
    if (!goals.includes(goal)) goals.push(goal);
  }
  return goals;
}

async function readDailyNew(): Promise<number> {
  const raw = await db.metadata.get(DAILY_NEW_KEY);
  const value = Number(raw?.value);
  return Number.isSafeInteger(value) && value >= 1 && value <= MAX_DAILY_NEW ? value : DEFAULT_DAILY_NEW;
}

async function readActiveBookId(): Promise<string | undefined> {
  return (await db.metadata.get(ACTIVE_BOOK_KEY))?.value || undefined;
}

function progressOf(count: number, total: number): number {
  if (!(total > 0)) return 0;
  return Math.min(1, Math.max(0, count / total));
}

async function listForBook(book: VocabBookInfo, index: WordBookWordIndex | null): Promise<string[]> {
  const listed = index?.[book.id];
  if (Array.isArray(listed)) return listed;
  const data = await loadWordBookData(book.id);
  return data.words.map((row) => row.word);
}

function metaFromRow(row: WordBookWordRow): VocabWordMeta {
  return {
    word: row.word,
    ...(row.rank !== undefined ? { rank: row.rank } : {}),
    ...(row.cefr ? { cefr: row.cefr } : {}),
    difficulty: row.difficulty,
    ...(row.examFrequency !== undefined ? { examFrequency: row.examFrequency } : {})
  };
}

export async function getVocabGoalState(): Promise<VocabGoalState> {
  const row = await db.metadata.get(GOAL_STATE_KEY);
  if (row?.value) {
    try {
      const parsed = JSON.parse(row.value) as { onboarded?: unknown; goals?: unknown };
      const goals = normalizeGoals(parsed.goals);
      if (parsed.onboarded === true) {
        return { onboarded: true, goals };
      }
    } catch {
      // fall through to infer from synced vocabBooks
    }
  }
  // Fallback for cross-device sync: if vocabBooks already arrived from another device,
  // treat onboarding as complete and infer goals from the synced books.
  const books = await db.vocabBooks.toArray();
  if (books.length > 0) {
    const inferred: VocabGoal[] = [];
    for (const stored of books) {
      const info = BOOK_BY_ID.get(stored.id);
      if (info && !inferred.includes(info.goal)) inferred.push(info.goal);
    }
    return { onboarded: true, goals: inferred };
  }
  return { onboarded: false, goals: [] };
}

export async function chooseVocabGoals(goals: VocabGoal[]): Promise<void> {
  if (!Array.isArray(goals)) throw new Error('请选择有效的学习用途');
  const normalized: VocabGoal[] = [];
  for (const value of goals) {
    if (typeof value !== 'string' || !VALID_GOALS.has(value)) throw new Error('请选择有效的学习用途');
    const goal = value as VocabGoal;
    if (!normalized.includes(goal)) normalized.push(goal);
  }
  const books = sortedBooks();
  const selectedBooks = books.filter((book) => normalized.includes(book.goal));
  const firstGoalBook = normalized.length ? books.find((book) => book.goal === normalized[0]) : undefined;
  const now = Date.now();

  await db.transaction('rw', [db.vocabBooks, db.metadata], async () => {
    const existing = await db.vocabBooks.bulkGet(selectedBooks.map((book) => book.id));
    const toAdd: StoredVocabBook[] = [];
    selectedBooks.forEach((book, i) => {
      if (!existing[i]) toAdd.push({ id: book.id, addedAt: now, updatedAt: nextUpdatedAt() });
    });
    if (toAdd.length) await db.vocabBooks.bulkPut(toAdd);
    await db.metadata.put({
      key: GOAL_STATE_KEY,
      value: JSON.stringify({ onboarded: true, goals: normalized })
    });
    const active = (await db.metadata.get(ACTIVE_BOOK_KEY))?.value;
    const activeRow = active ? await db.vocabBooks.get(active) : undefined;
    const activeValid = Boolean(active && activeRow && BOOK_BY_ID.has(active));
    if (!activeValid) {
      if (firstGoalBook) await db.metadata.put({ key: ACTIVE_BOOK_KEY, value: firstGoalBook.id });
      else if (active) await db.metadata.delete(ACTIVE_BOOK_KEY);
    }
  });
  emitVocabChanged();
}

export async function listVocabBooks(): Promise<VocabBookStatus[]> {
  const [addedRows, activeRaw, words, index] = await Promise.all([
    db.vocabBooks.toArray(),
    readActiveBookId(),
    db.words.toArray(),
    loadWordBookWordIndex()
  ]);
  const added = new Set(addedRows.map((row) => row.id));
  const activeId = activeRaw && added.has(activeRaw) && BOOK_BY_ID.has(activeRaw) ? activeRaw : null;
  const memorized = new Set(words.filter((word) => word.memorized === true).map((word) => word.word.toLowerCase()));
  return Promise.all(sortedBooks().map(async (book) => {
    const wordsInBook = await listForBook(book, index);
    const memorizedCount = wordsInBook.reduce((count, word) => count + (memorized.has(word) ? 1 : 0), 0);
    return {
      ...book,
      added: added.has(book.id),
      active: activeId === book.id,
      memorizedCount,
      progress: progressOf(memorizedCount, book.wordCount)
    };
  }));
}

export async function listMyVocabBooks(): Promise<VocabBookStatus[]> {
  return (await listVocabBooks()).filter((book) => book.added);
}

export async function addVocabBook(bookId: string): Promise<void> {
  const id = String(bookId ?? '').trim();
  if (!BOOK_BY_ID.has(id)) throw new Error('找不到该词书');
  let changed = false;
  const now = Date.now();
  await db.transaction('rw', [db.vocabBooks, db.metadata], async () => {
    const existing = await db.vocabBooks.get(id);
    if (!existing) {
      await db.vocabBooks.put({ id, addedAt: now, updatedAt: nextUpdatedAt() });
      changed = true;
    }
    const active = (await db.metadata.get(ACTIVE_BOOK_KEY))?.value;
    const activeRow = active ? await db.vocabBooks.get(active) : undefined;
    if (!active || !activeRow || !BOOK_BY_ID.has(active)) {
      await db.metadata.put({ key: ACTIVE_BOOK_KEY, value: id });
      if (active !== id) changed = true;
    }
  });
  if (changed) emitVocabChanged();
}

export async function removeVocabBook(bookId: string): Promise<void> {
  const id = String(bookId ?? '').trim();
  if (!BOOK_BY_ID.has(id)) throw new Error('找不到该词书');
  let changed = false;
  await db.transaction('rw', [db.vocabBooks, db.metadata], async () => {
    const existing = await db.vocabBooks.get(id);
    if (!existing) return;
    await db.vocabBooks.delete(id);
    changed = true;
    const active = (await db.metadata.get(ACTIVE_BOOK_KEY))?.value;
    if (active === id) {
      const remaining = new Set((await db.vocabBooks.toCollection().primaryKeys()).map(String));
      const next = sortedBooks().find((book) => book.id !== id && remaining.has(book.id));
      if (next) await db.metadata.put({ key: ACTIVE_BOOK_KEY, value: next.id });
      else await db.metadata.delete(ACTIVE_BOOK_KEY);
    }
  });
  if (changed) emitVocabChanged();
}

export async function setActiveVocabBook(bookId: string): Promise<void> {
  const id = String(bookId ?? '').trim();
  if (!BOOK_BY_ID.has(id)) throw new Error('找不到该词书');
  let changed = false;
  await db.transaction('rw', [db.vocabBooks, db.metadata], async () => {
    const row = await db.vocabBooks.get(id);
    if (!row) throw new Error('请先把这本词书加入我的词书');
    const current = (await db.metadata.get(ACTIVE_BOOK_KEY))?.value;
    if (current === id) return;
    await db.metadata.put({ key: ACTIVE_BOOK_KEY, value: id });
    changed = true;
  });
  if (changed) emitVocabChanged();
}

export async function setVocabDailyNew(count: number): Promise<void> {
  if (!Number.isSafeInteger(count) || count < 1 || count > MAX_DAILY_NEW) {
    throw new Error('每日新词数量需为 1 到 200 的整数');
  }
  const raw = (await db.metadata.get(DAILY_NEW_KEY))?.value;
  if (raw === String(count)) return;
  await db.metadata.put({ key: DAILY_NEW_KEY, value: String(count) });
  emitVocabChanged();
}

export async function getVocabBookToday(): Promise<VocabBookToday> {
  const dailyNew = await readDailyNew();
  const [addedRows, activeRaw, words, index] = await Promise.all([
    db.vocabBooks.toArray(),
    readActiveBookId(),
    db.words.toArray(),
    loadWordBookWordIndex()
  ]);
  const added = new Set(addedRows.map((row) => row.id));
  const activeId = activeRaw && added.has(activeRaw) && BOOK_BY_ID.has(activeRaw) ? activeRaw : null;
  const memorized = new Map<string, StoredWord>();
  for (const word of words) {
    if (word.memorized === true) memorized.set(word.word.toLowerCase(), word);
  }
  if (!activeId) {
    return {
      book: null,
      newWords: [],
      learnedToday: 0,
      dailyNew,
      dueCount: await dueCount(),
      otherBooks: []
    };
  }

  const activeInfo = BOOK_BY_ID.get(activeId)!;
  const books = sortedBooks();
  const activeWords = await listForBook(activeInfo, index);
  const activeMemorized = activeWords.reduce((count, word) => count + (memorized.has(word) ? 1 : 0), 0);
  const activeStatus: VocabBookStatus = {
    ...activeInfo,
    added: true,
    active: true,
    memorizedCount: activeMemorized,
    progress: progressOf(activeMemorized, activeInfo.wordCount)
  };

  const today = localDate();
  let learnedToday = 0;
  for (const word of activeWords) {
    const row = memorized.get(word);
    if (!row) continue;
    if (row.memorized === true && typeof row.memorizedAt === 'number' && Number.isFinite(row.memorizedAt)
      && localDate(new Date(row.memorizedAt)) === today) {
      learnedToday++;
    }
  }

  const newWords: VocabBookWord[] = [];
  const limit = Math.max(0, dailyNew - learnedToday);
  if (limit > 0) {
    const data = await loadWordBookData(activeInfo.id);
    for (const row of data.words) {
      if (newWords.length >= limit) break;
      const word = row.word.toLowerCase();
      if (memorized.has(word)) continue;
      let entry: DictEntry;
      try {
        entry = await exactEntry(word);
      } catch {
        // A dictionary shard can be unavailable offline; skip it instead of blocking the queue.
        continue;
      }
      newWords.push({
        word,
        entry,
        order: row.order,
        meta: metaFromRow({ ...row, word }),
        ...(row.example ? { example: row.example } : {})
      });
    }
  }

  const otherBooks: VocabBookToday['otherBooks'] = [];
  for (const book of books) {
    if (book.id === activeId || !added.has(book.id)) continue;
    const listed = await listForBook(book, index);
    const count = listed.reduce((sum, word) => sum + (memorized.has(word) ? 1 : 0), 0);
    otherBooks.push({
      id: book.id,
      title: book.title,
      progress: progressOf(count, book.wordCount),
      remaining: Math.max(0, book.wordCount - count)
    });
  }

  return {
    book: activeStatus,
    newWords,
    learnedToday,
    dailyNew,
    dueCount: await dueCount(),
    otherBooks
  };
}

export type VocabBookWordStatus = 'all' | 'unlearned' | 'learned';

export interface VocabBookWordQuery {
  /** Match the English headword or example sentence (case-insensitive substring). */
  query?: string;
  status?: VocabBookWordStatus;
  offset?: number;
  limit?: number;
}

export interface VocabBookWordPage {
  items: VocabBookWord[];
  total: number;
  offset: number;
  limit: number;
}

/**
 * One page of a word book with full dictionary entries, for the mobile quick word picker.
 * Reads the same generated word-book data and dictionary as the desktop vocabulary views.
 */
export async function getVocabBookWords(
  bookId: string,
  options: VocabBookWordQuery = {}
): Promise<VocabBookWordPage> {
  const id = String(bookId ?? '').trim();
  const info = BOOK_BY_ID.get(id);
  if (!info) throw new Error('找不到该词书');
  const offset = Number.isSafeInteger(options.offset) && (options.offset ?? 0) > 0 ? options.offset! : 0;
  const requestedLimit = Number.isSafeInteger(options.limit) && (options.limit ?? 0) > 0 ? options.limit! : 60;
  const limit = Math.min(100, requestedLimit);
  const status: VocabBookWordStatus =
    options.status === 'learned' || options.status === 'unlearned' ? options.status : 'all';
  const query = typeof options.query === 'string' ? options.query.trim().toLowerCase() : '';
  const [data, words] = await Promise.all([loadWordBookData(info.id), db.words.toArray()]);
  const memorized = new Set(
    words.filter((word) => word.memorized === true).map((word) => word.word.toLowerCase())
  );
  const rows = data.words
    .filter((row) => {
      const word = row.word.toLowerCase();
      const learned = memorized.has(word);
      if (status === 'learned' && !learned) return false;
      if (status === 'unlearned' && learned) return false;
      if (query) {
        const inWord = word.includes(query);
        const inExample = typeof row.example === 'string' && row.example.toLowerCase().includes(query);
        if (!inWord && !inExample) return false;
      }
      return true;
    })
    .sort((a, b) => a.order - b.order);
  const slice = rows.slice(offset, offset + limit);
  const items: VocabBookWord[] = [];
  for (const row of slice) {
    const word = row.word.toLowerCase();
    let entry: DictEntry;
    try {
      entry = await exactEntry(word);
    } catch {
      continue;
    }
    items.push({
      word,
      entry,
      order: row.order,
      meta: metaFromRow({ ...row, word }),
      ...(row.example ? { example: row.example } : {})
    });
  }
  return { items, total: rows.length, offset, limit };
}

export async function learnVocabBookWord(word: string, rating: Rating): Promise<SavedWord> {
  if (![1, 2, 3, 4].includes(rating)) throw new Error('请选择有效的熟练度');
  const key = String(word ?? '').trim().toLowerCase();
  if (!key) throw new Error('请选择要学习的单词');
  const known = await db.words.get(key);
  if (known?.memorized === true) return publicWord(known);

  let entry: DictEntry;
  try {
    entry = await exactEntry(key);
  } catch {
    throw new Error(`本地词典中没有“${key}”，无法开始背诵`);
  }
  const now = Date.now();
  const outcome = await db.transaction('rw', [db.words, db.wordTombstones, db.timelineEvents], async () => {
    const existing = await db.words.get(key);
    if (existing?.memorized === true) return { stored: existing, changed: false, timeline: false };
    if (existing) {
      const stored: StoredWord = {
        ...existing,
        srs: srsFromCard(scheduler.next(cardFromSrs(existing.srs), now, rating).card),
        memorized: true,
        memorizedAt: now,
        updatedAt: nextUpdatedAt(wordTimestamp(existing))
      };
      await db.words.put(stored);
      return { stored, changed: true, timeline: false };
    }
    const tombstone = await db.wordTombstones.get(key);
    const stored: StoredWord = {
      word: key,
      entry: plainEntry(entry),
      contexts: [],
      savedAt: now,
      lastMarkedAt: now,
      memorized: true,
      memorizedAt: now,
      srs: srsFromCard(scheduler.next(createEmptyCard(now), now, rating).card),
      updatedAt: nextUpdatedAt(tombstone?.updatedAt)
    };
    await db.words.put(stored);
    if (tombstone) await db.wordTombstones.delete(key);
    await db.timelineEvents.add({
      id: crypto.randomUUID(),
      type: 'word_saved',
      title: '背诵单词 · ' + key,
      entityId: key,
      createdAt: now
    });
    return { stored, changed: true, timeline: true };
  });
  if (outcome.changed) {
    emitWordsChanged();
    emitVocabChanged();
    if (outcome.timeline) timelineChanged.emit();
  }
  return publicWord(outcome.stored);
}

export async function setWordMemorized(word: string, memorized: boolean): Promise<SavedWord | undefined> {
  const key = String(word ?? '').trim().toLowerCase();
  if (!key) return undefined;
  const target = memorized === true;
  const existing = await db.words.get(key);
  if (!existing) {
    if (!target) return undefined;
    let entry: DictEntry;
    try {
      entry = await exactEntry(key);
    } catch {
      throw new Error(`本地词典中没有“${key}”，无法标记为已背诵`);
    }
    const now = Date.now();
    const stored = await db.transaction('rw', [db.words, db.wordTombstones], async () => {
      const current = await db.words.get(key);
      if (current) return current;
      const tombstone = await db.wordTombstones.get(key);
      const created: StoredWord = {
        word: key,
        entry: plainEntry(entry),
        contexts: [],
        savedAt: now,
        lastMarkedAt: now,
        memorized: true,
        memorizedAt: now,
        srs: createEmptyCard(now, srsFromCard),
        updatedAt: nextUpdatedAt(tombstone?.updatedAt)
      };
      await db.words.put(created);
      if (tombstone) await db.wordTombstones.delete(key);
      return created;
    });
    emitWordsChanged();
    emitVocabChanged();
    return publicWord(stored);
  }

  const now = Date.now();
  const outcome = await db.transaction('rw', db.words, async () => {
    const current = await db.words.get(key);
    if (!current) return undefined;
    const wasMemorized = current.memorized === true;
    if (target) {
      if (wasMemorized && typeof current.memorizedAt === 'number' && Number.isFinite(current.memorizedAt)) {
        return { stored: current, changed: false };
      }
      const next: StoredWord = {
        ...current,
        memorized: true,
        memorizedAt: wasMemorized && current.memorizedAt ? current.memorizedAt : now,
        updatedAt: nextUpdatedAt(wordTimestamp(current))
      };
      await db.words.put(next);
      return { stored: next, changed: true };
    }
    if (!wasMemorized && current.memorized === false && current.memorizedAt === undefined) {
      return { stored: current, changed: false };
    }
    const next: StoredWord = {
      ...current,
      memorized: false,
      updatedAt: nextUpdatedAt(wordTimestamp(current))
    };
    delete next.memorizedAt;
    await db.words.put(next);
    return { stored: next, changed: true };
  });
  if (!outcome) return undefined;
  if (outcome.changed) {
    emitWordsChanged();
    emitVocabChanged();
  }
  return publicWord(outcome.stored);
}
