// Coordinator stub for D1 exercises: in-memory, deterministic, one exercise of every kind, so the
// UI can be built before the real generator exists. Codex replaces the insides (Dexie storage,
// AI generation, saved-word generation, grading) without changing any exported signature, and
// must keep the heavy implementation behind a dynamic import.
import { getArticle } from './articles';
import { aiConfigured } from './ai';
import type {
  Exercise,
  ExerciseAnswer,
  ExerciseAvailability,
  ExerciseOptions,
  ExerciseResult,
  ExerciseSet
} from './types';
import { ExerciseError } from './types';

const sets = new Map<string, ExerciseSet>();
const results = new Map<string, Map<string, ExerciseResult>>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((cb) => cb());

export async function exerciseAvailability(articleId: string): Promise<ExerciseAvailability> {
  void articleId;
  return { ai: aiConfigured(), savedInArticle: 0 };
}

function sentencesOf(text: string): string[] {
  return text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter((s) => s.split(/\s+/).length >= 5);
}

export async function generateExercises(
  articleId: string,
  opts: ExerciseOptions = {},
  signal?: AbortSignal
): Promise<ExerciseSet> {
  void signal;
  const article = await getArticle(articleId);
  if (!article) throw new ExerciseError('not-found', '找不到这篇文章。');
  const sentences = sentencesOf(article.blocks.map((b) => b.text).join(' '));
  if (sentences.length < 3) throw new ExerciseError('too-short', '文章太短，至少需要三句完整的句子才能出题。');
  const s = sentences.slice(0, 4);
  const words = s[0].split(/\s+/);
  const target = words.find((w) => w.replace(/\W/g, '').length >= 5)?.replace(/\W/g, '') ?? words[0];
  const exercises: Exercise[] = [
    { id: 'e1', kind: 'choice', prompt: '这篇文章主要讲什么？', options: [article.title, '一则天气预报', '一份菜谱', '一封求职信'], answer: 0 },
    { id: 'e2', kind: 'truefalse', prompt: '判断正误', statement: s[1], answer: true },
    { id: 'e3', kind: 'gapfill', prompt: '根据原文填空', text: s[0].replace(target, '{{1}}'), blanks: [{ answer: target }] },
    { id: 'e4', kind: 'matching', prompt: '把单词和释义配对', left: ['article', 'reader'], right: ['读者', '文章'], answer: [1, 0] },
    { id: 'e5', kind: 'order', prompt: '按原文顺序排列句子', items: [s[2], s[0], s[1]], answer: [1, 2, 0] },
    { id: 'e6', kind: 'discussion', prompt: '你同意作者的观点吗？用两三句英文说明理由。', reference: 'I partly agree, because …' },
    { id: 'e7', kind: 'dictation', prompt: '听写这一句', answer: s[3] ?? s[0] },
    { id: 'e8', kind: 'vocab', prompt: '本文值得收藏的词', items: [{ word: target.toLowerCase(), gloss: '（示例释义）', sentence: s[0] }] }
  ];
  const set: ExerciseSet = {
    id: crypto.randomUUID(),
    articleId,
    source: opts.source ?? (aiConfigured() ? 'ai' : 'words'),
    createdAt: Date.now(),
    exercises: opts.kinds ? exercises.filter((e) => opts.kinds!.includes(e.kind)) : exercises
  };
  sets.set(set.id, set);
  emit();
  return set;
}

export async function listExerciseSets(articleId: string): Promise<ExerciseSet[]> {
  return [...sets.values()].filter((x) => x.articleId === articleId).sort((a, b) => b.createdAt - a.createdAt);
}

export async function deleteExerciseSet(setId: string): Promise<void> {
  sets.delete(setId);
  results.delete(setId);
  emit();
}

const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9' ]/g, ' ').split(/\s+/).filter(Boolean);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export async function checkAnswer(
  setId: string,
  exerciseId: string,
  answer: ExerciseAnswer,
  signal?: AbortSignal
): Promise<ExerciseResult> {
  void signal;
  const ex = sets.get(setId)?.exercises.find((e) => e.id === exerciseId);
  if (!ex) throw new ExerciseError('not-found', '找不到这道题。');
  const r: ExerciseResult = { exerciseId, answeredAt: Date.now() };
  switch (ex.kind) {
    case 'choice':
    case 'truefalse':
    case 'matching':
    case 'order':
      r.correct = same(answer, ex.answer);
      r.score = r.correct ? 1 : 0;
      break;
    case 'gapfill': {
      const got = (answer as string[]).map((x) => x.trim().toLowerCase());
      const ok = ex.blanks.filter((b, i) => b.answer.toLowerCase() === got[i]).length;
      r.score = ok / ex.blanks.length;
      r.correct = r.score === 1;
      break;
    }
    case 'dictation': {
      const want = norm(ex.answer);
      const got = new Set(norm(String(answer)));
      r.score = want.filter((w) => got.has(w)).length / want.length;
      r.correct = r.score === 1;
      break;
    }
    case 'discussion':
      r.feedback = aiConfigured() ? '（示例 AI 点评）观点清楚，可以再补一个例子。' : undefined;
      break;
    case 'vocab':
      break;
  }
  if (!r.correct && 'answer' in ex && ex.kind !== 'dictation') r.feedback ??= '正确答案已标出。';
  let m = results.get(setId);
  if (!m) results.set(setId, (m = new Map()));
  m.set(exerciseId, r);
  emit();
  return r;
}

export async function listResults(setId: string): Promise<ExerciseResult[]> {
  return [...(results.get(setId)?.values() ?? [])];
}

export function onExercisesChanged(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
