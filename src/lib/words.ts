import { createEmptyCard, type Card } from 'ts-fsrs';
import { db, fillMarked, wordTimestamp, type StoredWord } from './db';
import { createSignal, timelineChanged } from './events';
import { nextUpdatedAt, type StoredSrsState } from './sync-types';
import type { DictEntry, SavedWord, SrsState, WordContext } from './types';

const changed = createSignal();
export const onWordsChanged = changed.subscribe;
export const emitWordsChanged = changed.emit;

export function publicWord({ updatedAt: _updatedAt, ...word }: StoredWord): SavedWord {
  fillMarked(word);
  return word;
}

export function srsFromCard(card: Card): StoredSrsState {
  return {
    due: card.due.getTime(),
    stability: card.stability,
    difficulty: card.difficulty,
    elapsedDays: card.elapsed_days,
    scheduledDays: card.scheduled_days,
    learningSteps: card.learning_steps,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    lastReview: card.last_review?.getTime()
  };
}

export function cardFromSrs(state: StoredSrsState): Card {
  return {
    due: new Date(state.due),
    stability: state.stability,
    difficulty: state.difficulty,
    elapsed_days: state.elapsedDays,
    scheduled_days: state.scheduledDays,
    learning_steps: state.learningSteps ?? 0,
    reps: state.reps,
    lapses: state.lapses,
    state: state.state,
    last_review: state.lastReview === undefined ? undefined : new Date(state.lastReview)
  };
}

export function plainEntry(entry: DictEntry): DictEntry {
  const enSenses = entry.enSenses?.map(({ pos, meaning }) => ({ pos, meaning }));
  // IndexedDB cannot clone the proxies Svelte uses for reactive state.
  return {
    ...entry,
    senses: entry.senses.map(({ pos, meaning }) => ({ pos, meaning })),
    ...(enSenses && enSenses.length > 0 ? { enSenses } : {}),
    tags: [...entry.tags],
    forms: [...entry.forms]
  };
}

export async function saveWord(entry: DictEntry, ctx: Omit<WordContext, 'addedAt'>): Promise<SavedWord> {
  const key = entry.word.toLowerCase();
  let added = false;
  const saved = await db.transaction('rw', [db.words, db.wordTombstones, db.timelineEvents], async () => {
    const existing = await db.words.get(key);
    const duplicate = existing?.contexts.some(context => context.sentence === ctx.sentence);
    const now = Date.now();
    const context = { ...ctx, addedAt: now };
    const saved: SavedWord = existing
      ? { ...existing, contexts: duplicate ? existing.contexts : [context, ...existing.contexts] }
      : { word: key, entry: plainEntry(entry), contexts: [context], savedAt: now, srs: createEmptyCard(now, srsFromCard) };
    const tombstone = existing ? undefined : await db.wordTombstones.get(key);
    const updatedAt = nextUpdatedAt(existing ? wordTimestamp(existing) : tombstone?.updatedAt);
    const lastMarkedAt = Math.max(now, (existing?.lastMarkedAt ?? 0) + 1);
    const stored: StoredWord = { ...saved, lastMarkedAt, updatedAt };
    await db.words.put(stored);
    if (!existing) {
      await db.timelineEvents.add({
        id: crypto.randomUUID(), type: 'word_saved', title: '收藏生词 · ' + key,
        entityId: key, createdAt: now
      });
      added = true;
    }
    if (tombstone) await db.wordTombstones.delete(key);
    return stored;
  });
  if (added) timelineChanged.emit();
  changed.emit();
  return publicWord(saved);
}

export async function unsaveWord(word: string): Promise<void> {
  const key = word.toLowerCase();
  const removed = await db.transaction('rw', db.words, db.wordTombstones, async () => {
    const existing = await db.words.get(key);
    if (!existing) return false;
    await db.wordTombstones.put({ word: key, updatedAt: nextUpdatedAt(wordTimestamp(existing)) });
    await db.words.delete(key);
    return true;
  });
  if (removed) changed.emit();
}

export async function getSavedWord(word: string): Promise<SavedWord | undefined> {
  const saved = await db.words.get(word.toLowerCase());
  return saved && publicWord(saved);
}

export async function listSavedWords(): Promise<SavedWord[]> {
  return (await db.words.toArray()).map(publicWord).sort((a,b) =>
    (b.lastMarkedAt ?? b.savedAt) - (a.lastMarkedAt ?? a.savedAt));
}

export async function savedForms(): Promise<Set<string>> {
  const forms = new Set<string>();
  await db.words.each(({ word, entry }) => {
    forms.add(word);
    for (const form of entry.forms) forms.add(form.toLowerCase());
  });
  return forms;
}

export async function updateWordSrs(word: string, update: (state: SrsState) => SrsState): Promise<SavedWord> {
  const saved = await db.transaction('rw', db.words, async () => {
    const existing = await db.words.get(word.toLowerCase());
    if (!existing) throw new Error(`词本里没有“${word}”`);
    const saved = { ...existing, srs: update(existing.srs), updatedAt: nextUpdatedAt(wordTimestamp(existing)) };
    await db.words.put(saved);
    return saved;
  });
  changed.emit();
  return publicWord(saved);
}

export async function listDictionaryWords(opts: {
  tag?: import('./types').ExamTag; query?: string; offset?: number; limit?: number;
  /** Group similar-looking words into clusters instead of plain rank order. */
  grouped?: boolean;
} = {}): Promise<import('./types').DictionaryWordPage> {
  return (await import('./dict/catalog')).page(opts);
}
