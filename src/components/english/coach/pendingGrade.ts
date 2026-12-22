import type { EnglishCoachTurnResult } from '../../../lib';

type PendingGradeCardLike = {
  kind?: string;
  status?: string;
  gradeStatus?: string;
  countedInScore?: boolean;
  feedback?: string;
};

/** A pending_grade card already persisted a real pending state and must not read as an error. */
export function isPendingGradeCard(card: unknown): boolean {
  if (!card || typeof card !== 'object') return false;
  const value = card as PendingGradeCardLike;
  if (value.kind !== 'quiz_grade') return false;
  if (value.status === 'pending_grade' || value.gradeStatus === 'pending_grade') return true;
  if (value.countedInScore === false) return true;
  return !value.status && !value.gradeStatus && /待判|重新判题|未计入成绩/.test(value.feedback ?? '');
}

export function turnHasPendingGrade(
  result: Pick<EnglishCoachTurnResult, 'card' | 'toolCalls'> | null | undefined
): boolean {
  if (!result) return false;
  if (isPendingGradeCard(result.card)) return true;
  if (!Array.isArray(result.toolCalls)) return false;
  return result.toolCalls.some(
    (call) =>
      Boolean(call) &&
      call.tool === 'manage_quiz' &&
      typeof call.summary === 'string' &&
      call.summary.includes('待判')
  );
}

/**
 * Core builds before the R2 fix could flag a stored pending_grade trace as `invalid-action`.
 * Even if that leaks through, the UI must not show the "model returned an invalid action" banner.
 */
export function shouldSuppressInvalidAction(
  reason: string | undefined | null,
  result: Pick<EnglishCoachTurnResult, 'card' | 'toolCalls'> | null | undefined
): boolean {
  return reason === 'invalid-action' && turnHasPendingGrade(result);
}