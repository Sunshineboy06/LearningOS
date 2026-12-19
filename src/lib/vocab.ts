// H1 contract stub (coordinator-written). Codex replaces the insides in core-H1 without changing
// any exported signature; the real implementation must live behind `await import()`.
// The stub keeps state in memory and returns fixed-but-plausible difficulty values so the UI can
// render every band and state now.
import { listArticles } from './articles';
import { createSignal } from './events';
import { getHomeStats } from './stats';
import type {
  ExamTag, Rating, SavedWord, VocabPlan, VocabToday, ArticleDifficulty, DifficultyBand, TodayPlan, VocabLevel, VocabProfile, WordStatus
} from './types';

const LEVEL_KEY = 'lo.vocabLevel';
const LEVELS: readonly VocabLevel[] = ['junior', 'senior', 'cet4', 'cet6', 'ky', 'ielts', 'gre'];

const changed = createSignal();
export const onVocabChanged = changed.subscribe;
export const emitVocabChanged = changed.emit;

const known = new Set<string>();

export function getVocabLevel(): VocabLevel | null {
  const stored = localStorage.getItem(LEVEL_KEY);
  return LEVELS.includes(stored as VocabLevel) ? (stored as VocabLevel) : null;
}

export function setVocabLevel(level: VocabLevel): void {
  if (!LEVELS.includes(level) || level === getVocabLevel()) return;
  localStorage.setItem(LEVEL_KEY, level);
  changed.emit();
}

export async function getVocabProfile(): Promise<VocabProfile> {
  return {
    level: getVocabLevel(),
    knownCount: 3000 + known.size,
    learningCount: 0,
    examCoverage: {
      cet4: { known: 3400, total: 4500 },
      cet6: { known: 3900, total: 6200 },
      ky: { known: 3800, total: 5500 }
    }
  };
}

export async function wordStatus(word: string): Promise<WordStatus> {
  return known.has(word.toLowerCase()) ? 'known' : 'new';
}

export async function setWordKnown(word: string, isKnown: boolean): Promise<void> {
  const key = word.toLowerCase();
  if (isKnown) known.add(key);
  else known.delete(key);
  changed.emit();
}

export async function noteLookup(word: string, articleId: string): Promise<void> {
  void word;
  void articleId;
}

export async function markArticleRead(articleId: string): Promise<void> {
  void articleId;
  changed.emit();
}

const STUB_BANDS: { band: DifficultyBand; coverage: number }[] = [
  { band: 'easy', coverage: 0.985 },
  { band: 'fit', coverage: 0.962 },
  { band: 'hard', coverage: 0.93 },
  { band: 'too-hard', coverage: 0.86 }
];

export async function articleDifficulty(articleId: string): Promise<ArticleDifficulty | null> {
  let hash = 0;
  for (const ch of articleId) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const { band, coverage } = STUB_BANDS[hash % STUB_BANDS.length];
  const totalWords = 400;
  return {
    articleId,
    coverage,
    newWords: Math.round(totalWords * (1 - coverage)),
    totalWords,
    band,
    preview: ['consolidate', 'ubiquitous', 'retrieval', 'salient', 'interleave'].filter((w) => !known.has(w))
  };
}

export async function getTodayPlan(now = Date.now()): Promise<TodayPlan> {
  const [stats, rows] = await Promise.all([getHomeStats(now), listArticles()]);
  const articles = rows.filter(a => a.readability === 'ok');
  const half = articles
    .filter((a) => a.progress >= 0.05 && a.progress < 0.9)
    .sort((a, b) => b.updatedAt - a.updatedAt)[0];
  const unread = articles.find((a) => a.progress < 0.05 && a.kind !== 'sample')
    ?? articles.find((a) => a.progress < 0.05);
  const pick = half ?? unread;
  return {
    reviewDue: stats.dueCount,
    reviewMinutes: stats.dueCount > 0 ? Math.max(1, Math.ceil((stats.dueCount * 8) / 60)) : 0,
    reviewedToday: 0,
    reading: pick
      ? { article: pick, difficulty: await articleDifficulty(pick.id), reason: half ? 'continue' : 'fit' }
      : null,
    todayWordsRead: stats.todayWordsRead,
    dailyGoal: stats.dailyGoal,
    streakDays: stats.streakDays,
    done: { review: stats.dueCount === 0, reading: stats.todayWordsRead >= stats.dailyGoal }
  };
}

export async function getVocabPlan(): Promise<VocabPlan | null> {
  return (await import('./vocab-store')).getVocabPlan();
}
export async function setVocabPlan(input: { tag: ExamTag; dailyNew: number }): Promise<VocabPlan> {
  return (await import('./vocab-store')).setVocabPlan(input);
}
export async function getVocabToday(): Promise<VocabToday> {
  return (await import('./vocab-store')).getVocabToday();
}
export async function markNewWordLearned(word: string, rating: Rating): Promise<SavedWord> {
  return (await import('./vocab-store')).markNewWordLearned(word,rating);
}
