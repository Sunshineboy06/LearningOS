import type { LongTermMemory } from './types';
import { memoryChanged } from './events';

export type {
  CreateMemoryInput,
  UpdateMemoryPatch,
  MemoryConflictDetail,
  AnalyzeSpaceMemoriesResult,
  AnalyzeMemoriesOptions,
  MemoryContextOptions,
  MemoryPromptSelection
} from './memory-store';

export const onMemoryChanged = memoryChanged.subscribe;

// W4: the user's master switch. Off = no AI feature receives long-term memories; the memories
// themselves stay untouched and can still be viewed, edited and deleted.
const MEMORY_SWITCH_KEY = 'lo.memoryEnabled';

export function isMemoryEnabled(): boolean {
  try {
    return localStorage.getItem(MEMORY_SWITCH_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setMemoryEnabled(enabled: boolean): void {
  try {
    if (enabled) localStorage.removeItem(MEMORY_SWITCH_KEY);
    else localStorage.setItem(MEMORY_SWITCH_KEY, 'off');
  } catch {
    /* storage unavailable: the default (on) applies */
  }
  memoryChanged.emit();
}

export const LOCKED_MEMORY_TAG = 'locked';

export function isMemoryLocked(memory: Pick<LongTermMemory, 'tags'>): boolean {
  return Boolean(memory.tags?.includes(LOCKED_MEMORY_TAG));
}

export function buildBilingualBag(text: string): Map<string, number> {
  const vec = new Map<string, number>();
  const add = (token: string, weight = 1) => {
    if (!token) return;
    vec.set(token, (vec.get(token) ?? 0) + weight);
  };

  const lower = text.toLowerCase();
  // Chinese character sequences -> 2-grams (plus unigram fallback for single chars)
  const cjkSegments = lower.match(/[\u4e00-\u9fff]+/g) ?? [];
  for (const seg of cjkSegments) {
    if (seg.length === 1) {
      add(`c1:${seg}`, 1);
    } else {
      for (let i = 0; i < seg.length - 1; i++) {
        add(`c2:${seg.slice(i, i + 2)}`, 1);
      }
    }
  }

  // English / numeric word tokens + word bigrams
  const latinWords = lower.match(/[a-z0-9]+(?:'[a-z]+)?/g) ?? [];
  for (let i = 0; i < latinWords.length; i++) {
    const w = latinWords[i];
    if (w.length >= 2) add(`w1:${w}`, 1);
    if (i + 1 < latinWords.length) {
      add(`w2:${w}_${latinWords[i + 1]}`, 0.7);
    }
  }

  return vec;
}

export function cosineSimilarity(a: Map<string, number>, b: Map<string, number>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (const [k, v] of a) {
    normA += v * v;
    const bv = b.get(k);
    if (bv !== undefined) dot += v * bv;
  }
  for (const v of b.values()) normB += v * v;
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function textSimilarity(a: string, b: string): number {
  return cosineSimilarity(buildBilingualBag(a), buildBilingualBag(b));
}

type Store = typeof import('./memory-store');
const load = () => import('./memory-store');

export const listMemories: Store['listMemories'] = async (...args) =>
  (await load()).listMemories(...args);

export const createMemory: Store['createMemory'] = async (...args) =>
  (await load()).createMemory(...args);

export const updateMemory: Store['updateMemory'] = async (...args) =>
  (await load()).updateMemory(...args);

export const confirmMemory: Store['confirmMemory'] = async (...args) =>
  (await load()).confirmMemory(...args);

export const rejectMemory: Store['rejectMemory'] = async (...args) =>
  (await load()).rejectMemory(...args);

export const toggleMemoryLock: Store['toggleMemoryLock'] = async (...args) =>
  (await load()).toggleMemoryLock(...args);

export const deleteMemory: Store['deleteMemory'] = async (...args) =>
  (await load()).deleteMemory(...args);

export const detectMemoryConflicts: Store['detectMemoryConflicts'] = async (...args) =>
  (await load()).detectMemoryConflicts(...args);

export const analyzeSpaceMemories: Store['analyzeSpaceMemories'] = async (...args) =>
  (await load()).analyzeSpaceMemories(...args);

export const analyzeLearnerMemories: Store['analyzeLearnerMemories'] = async (...args) =>
  (await load()).analyzeLearnerMemories(...args);

export const buildMemoryPromptContext: Store['buildMemoryPromptContext'] = async (...args) =>
  (await load()).buildMemoryPromptContext(...args);

export const selectPromptMemories: Store['selectPromptMemories'] = async (...args) =>
  (await load()).selectPromptMemories(...args);

export const selectMemoriesForPrompt: Store['selectMemoriesForPrompt'] = async (...args) =>
  (await load()).selectMemoriesForPrompt(...args);

export const buildLearnerProfile: Store['buildLearnerProfile'] = async (...args) =>
  (await load()).buildLearnerProfile(...args);
