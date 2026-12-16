import { abortIfNeeded, aiConfigured } from '../ai';
import { getArticle } from '../articles';
import { db } from '../db';
import { exercisesChanged } from '../events';
import {
  ExerciseError, type ExerciseAnswer, type ExerciseAvailability, type ExerciseKind,
  type ExerciseOptions, type ExerciseResult, type ExerciseSet
} from '../types';
import { aiExercises, discussionFeedback } from './ai';
import { gradeExercise } from './grade';
import { isPracticeSentence, sentencesIn } from './text';
import { isProse, savedMatches, wordExercises } from './words';

const AI_KINDS: ExerciseKind[] = ['choice', 'truefalse', 'gapfill', 'matching', 'order', 'dictation', 'discussion', 'vocab'];
const WORD_KINDS: ExerciseKind[] = ['gapfill', 'matching', 'dictation', 'vocab'];
const NO_SOURCE = '请配置 AI，或先在本文收藏至少 3 个词。';

export async function exerciseAvailability(articleId: string): Promise<ExerciseAvailability> {
  const article = await getArticle(articleId);
  return { ai: aiConfigured(), savedInArticle: article ? (await savedMatches(article)).length : 0 };
}

function aiPlan(kinds: ExerciseKind[], count: number): ExerciseKind[] {
  const graded = kinds.filter((kind) => kind !== 'discussion' && kind !== 'vocab');
  return [
    ...Array.from({ length: graded.length ? count : 0 }, (_, index) => graded[index % graded.length]),
    ...kinds.filter((kind) => kind === 'discussion' || kind === 'vocab')
  ];
}

export async function generateExercises(
  articleId: string,
  opts: ExerciseOptions,
  signal?: AbortSignal
): Promise<ExerciseSet> {
  abortIfNeeded(signal);
  const article = await getArticle(articleId);
  abortIfNeeded(signal);
  if (!article) throw new ExerciseError('not-found', '找不到这篇文章。');
  const prose = article.blocks.filter(isProse).map((block) => block.text.trim()).filter(Boolean);
  if (prose.flatMap(sentencesIn).filter(isPracticeSentence).length < 3) {
    throw new ExerciseError('too-short', '文章太短，至少需要三句完整的句子才能出题。');
  }
  const source = opts.source ?? (aiConfigured() ? 'ai' : 'words');
  const supportedKinds = source === 'ai' ? AI_KINDS : WORD_KINDS;
  const kinds = [...new Set(opts.kinds ?? supportedKinds)].filter((kind) => supportedKinds.includes(kind));
  const requestedCount = opts.count ?? 6;
  const count = Number.isFinite(requestedCount) ? Math.max(3, Math.min(12, Math.round(requestedCount))) : 6;
  if (!kinds.length) throw new ExerciseError('no-source', '当前出题来源不支持所选题型。');

  let exercises;
  if (source === 'ai') {
    const paragraphs = article.blocks.filter(({ type }) => type !== 'pre').map(({ text }) => text.trim()).filter(Boolean);
    exercises = await aiExercises(paragraphs, aiPlan(kinds, count), signal);
  } else {
    const matches = await savedMatches(article);
    abortIfNeeded(signal);
    if (matches.length < 3) throw new ExerciseError('no-source', NO_SOURCE);
    exercises = await wordExercises(matches, kinds, count);
    if (!exercises.length) throw new ExerciseError('no-source', '本文收藏词缺少所选题型需要的原句或词典释义。');
  }

  const set: ExerciseSet = { id: crypto.randomUUID(), articleId, source, createdAt: Date.now(), exercises };
  await db.transaction('rw', db.articleSummaries, db.exerciseSets, async () => {
    abortIfNeeded(signal);
    if (!(await db.articleSummaries.get(articleId))) throw new ExerciseError('not-found', '找不到这篇文章。');
    abortIfNeeded(signal);
    await db.exerciseSets.add(set);
    abortIfNeeded(signal);
  });
  exercisesChanged.emit();
  return set;
}

export async function listExerciseSets(articleId: string): Promise<ExerciseSet[]> {
  const sets = await db.exerciseSets.where('articleId').equals(articleId).toArray();
  return sets.sort((a, b) => b.createdAt - a.createdAt);
}

export async function deleteExerciseSet(setId: string): Promise<void> {
  const deleted = await db.transaction('rw', db.exerciseSets, db.exerciseAttempts, async () => {
    await db.exerciseAttempts.where('setId').equals(setId).delete();
    return db.exerciseSets.where('id').equals(setId).delete();
  });
  if (deleted) exercisesChanged.emit();
}

export async function checkAnswer(
  setId: string,
  exerciseId: string,
  answer: ExerciseAnswer,
  signal?: AbortSignal
): Promise<ExerciseResult> {
  // Copy Svelte's reactive arrays before storing them in IndexedDB.
  const submitted = Array.isArray(answer) ? answer.slice() as string[] | number[] : answer;
  const { exercise, result, attemptId } = await db.transaction('rw', db.exerciseSets, db.exerciseAttempts, async () => {
    const set = await db.exerciseSets.get(setId);
    const exercise = set?.exercises.find(({ id }) => id === exerciseId);
    if (!exercise) throw new ExerciseError('not-found', '找不到这道题。');
    const result = { exerciseId, answeredAt: Date.now(), ...gradeExercise(exercise, submitted) };
    const attemptId = await db.exerciseAttempts.add({ setId, answer: submitted, result });
    return { exercise, result, attemptId };
  });
  await (await import('../skill-evidence')).exerciseEvidence(exercise, submitted, result.correct);
  if (exercise.kind === 'discussion' && typeof submitted === 'string') {
    const feedback = await discussionFeedback(exercise, submitted, signal);
    if (feedback) {
      const reviewed: ExerciseResult = { ...result, feedback };
      if (await db.exerciseAttempts.update(attemptId, { result: reviewed })) {
        exercisesChanged.emit();
        return reviewed;
      }
      return result;
    }
  }
  exercisesChanged.emit();
  return result;
}

export async function listResults(setId: string): Promise<ExerciseResult[]> {
  const latest = new Map<string, ExerciseResult>();
  await db.exerciseAttempts.where('setId').equals(setId).reverse().each(({ result }) => {
    if (!latest.has(result.exerciseId)) latest.set(result.exerciseId, result);
  });
  return [...latest.values()];
}
