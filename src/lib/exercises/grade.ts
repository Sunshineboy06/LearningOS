import type { Exercise, ExerciseAnswer, ExerciseResult } from '../types';
import { normalizeText, wordTokens } from './text';

function positionalScore<T>(expected: T[], answer: ExerciseAnswer): number {
  const actual = Array.isArray(answer) ? answer : [];
  const matches = expected.filter((value, index) => value === actual[index]).length;
  return matches / Math.max(expected.length, actual.length);
}

// Word error rate counts insertions, omissions and substitutions in order.
function dictationScore(expected: string, answer: ExerciseAnswer): number {
  if (typeof answer !== 'string') return 0;
  const target = wordTokens(expected);
  const actual = wordTokens(answer);
  if (!target.length || actual.length >= 2 * target.length) return 0;

  let previous = Array.from({ length: actual.length + 1 }, (_, index) => index);
  for (const [index, word] of target.entries()) {
    const row = [index + 1];
    for (const [j, token] of actual.entries()) {
      row.push(Math.min(previous[j + 1] + 1, row[j] + 1, previous[j] + Number(word !== token)));
    }
    previous = row;
  }
  return Math.max(0, 1 - previous[actual.length] / target.length);
}

export function gradeExercise(exercise: Exercise, answer: ExerciseAnswer): Pick<ExerciseResult, 'correct' | 'score'> {
  let score: number;
  switch (exercise.kind) {
    case 'choice':
    case 'truefalse':
      score = Number(answer === exercise.answer);
      break;
    case 'gapfill':
      score = positionalScore(
        exercise.blanks.map((blank) => normalizeText(blank.answer)),
        Array.isArray(answer) ? answer.map((part) => typeof part === 'string' ? normalizeText(part) : '') : []
      );
      break;
    case 'matching':
    case 'order':
      score = positionalScore(exercise.answer, answer);
      break;
    case 'dictation':
      score = dictationScore(exercise.answer, answer);
      break;
    case 'discussion':
    case 'vocab':
      return {};
  }
  return { score, correct: score === 1 };
}
