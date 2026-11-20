import { exercisesChanged } from './events';
import type {
  ExerciseAnswer, ExerciseAvailability, ExerciseOptions, ExerciseResult, ExerciseSet
} from './types';

export async function exerciseAvailability(articleId: string): Promise<ExerciseAvailability> {
  return (await import('./exercises/store')).exerciseAvailability(articleId);
}

export async function generateExercises(
  articleId: string,
  opts: ExerciseOptions = {},
  signal?: AbortSignal
): Promise<ExerciseSet> {
  return (await import('./exercises/store')).generateExercises(articleId, opts, signal);
}

export async function listExerciseSets(articleId: string): Promise<ExerciseSet[]> {
  return (await import('./exercises/store')).listExerciseSets(articleId);
}

export async function deleteExerciseSet(setId: string): Promise<void> {
  await (await import('./exercises/store')).deleteExerciseSet(setId);
}

export async function checkAnswer(
  setId: string,
  exerciseId: string,
  answer: ExerciseAnswer,
  signal?: AbortSignal
): Promise<ExerciseResult> {
  return (await import('./exercises/store')).checkAnswer(setId, exerciseId, answer, signal);
}

export async function listResults(setId: string): Promise<ExerciseResult[]> {
  return (await import('./exercises/store')).listResults(setId);
}

export function onExercisesChanged(cb: () => void): () => void {
  return exercisesChanged.subscribe(cb);
}
