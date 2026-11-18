import type { DictEntry, SavedWord, WordContext } from './types';
import { createSignal } from './events';

// STUB: in-memory word book. Codex: persist in IndexedDB; initialise srs with ts-fsrs createEmptyCard.

const store = new Map<string, SavedWord>();
const changed = createSignal();
export const onWordsChanged = changed.subscribe;

const emptySrs = (now: number): SavedWord['srs'] => ({
  due: now,
  stability: 0,
  difficulty: 0,
  elapsedDays: 0,
  scheduledDays: 0,
  reps: 0,
  lapses: 0,
  state: 0
});

export async function saveWord(entry: DictEntry, ctx: Omit<WordContext, 'addedAt'>): Promise<SavedWord> {
  const now = Date.now();
  const key = entry.word.toLowerCase();
  const existing = store.get(key);
  const context: WordContext = { ...ctx, addedAt: now };
  const saved: SavedWord = existing
    ? {
        ...existing,
        contexts: existing.contexts.some((c) => c.sentence === ctx.sentence) ? existing.contexts : [context, ...existing.contexts]
      }
    : { word: key, entry, contexts: [context], savedAt: now, srs: emptySrs(now) };
  store.set(key, saved);
  changed.emit();
  return saved;
}

export async function unsaveWord(word: string): Promise<void> {
  store.delete(word.toLowerCase());
  changed.emit();
}

export async function getSavedWord(word: string): Promise<SavedWord | undefined> {
  return store.get(word.toLowerCase());
}

export async function listSavedWords(): Promise<SavedWord[]> {
  return [...store.values()].sort((a, b) => b.savedAt - a.savedAt);
}

export async function savedForms(): Promise<Set<string>> {
  const forms = new Set<string>();
  for (const w of store.values()) for (const f of w.entry.forms) forms.add(f.toLowerCase());
  return forms;
}
