import { createEmptyCard, type Card } from 'ts-fsrs';
import { db } from './db';
import { createSignal } from './events';
import type { DictEntry, SavedWord, SrsState, WordContext } from './types';

// FSRS also tracks the current learning step. Keep it with the stored state so
// a card resumes the same short-term schedule after reloading.
type StoredSrsState = SrsState & { learningSteps?: number };

const changed = createSignal();
export const onWordsChanged = changed.subscribe;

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

function plainEntry(entry: DictEntry): DictEntry {
  // IndexedDB cannot clone the proxies Svelte uses for reactive state.
  return {
    ...entry,
    senses: entry.senses.map(({ pos, meaning }) => ({ pos, meaning })),
    tags: [...entry.tags],
    forms: [...entry.forms]
  };
}

export async function saveWord(entry: DictEntry, ctx: Omit<WordContext, 'addedAt'>): Promise<SavedWord> {
  const key = entry.word.toLowerCase();
  const { saved, updated } = await db.transaction('rw', db.words, async () => {
    const existing = await db.words.get(key);
    if (existing?.contexts.some((context) => context.sentence === ctx.sentence)) {
      return { saved: existing, updated: false };
    }

    const now = Date.now();
    const context = { ...ctx, addedAt: now };
    const saved: SavedWord = existing
      ? { ...existing, contexts: [context, ...existing.contexts] }
      : { word: key, entry: plainEntry(entry), contexts: [context], savedAt: now, srs: createEmptyCard(now, srsFromCard) };
    await db.words.put(saved);
    return { saved, updated: true };
  });
  if (updated) changed.emit();
  return saved;
}

export async function unsaveWord(word: string): Promise<void> {
  if (await db.words.where('word').equals(word.toLowerCase()).delete()) changed.emit();
}

export async function getSavedWord(word: string): Promise<SavedWord | undefined> {
  return db.words.get(word.toLowerCase());
}

export async function listSavedWords(): Promise<SavedWord[]> {
  return db.words.orderBy('savedAt').reverse().toArray();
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
    const saved = { ...existing, srs: update(existing.srs) };
    await db.words.put(saved);
    return saved;
  });
  changed.emit();
  return saved;
}
