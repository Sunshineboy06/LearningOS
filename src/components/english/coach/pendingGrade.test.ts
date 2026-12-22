import { describe, expect, it } from 'vitest';
import type { EnglishCoachTurnResult } from '../../../lib';
import { isPendingGradeCard, shouldSuppressInvalidAction, turnHasPendingGrade } from './pendingGrade';

describe('pendingQuizGrade helpers', () => {
  it('recognises persisted pending_grade cards including legacy feedback-only cards', () => {
    expect(isPendingGradeCard({ kind: 'quiz_grade', status: 'pending_grade' })).toBe(true);
    expect(isPendingGradeCard({ kind: 'quiz_grade', gradeStatus: 'pending_grade' })).toBe(true);
    expect(isPendingGradeCard({ kind: 'quiz_grade', countedInScore: false })).toBe(true);
    expect(isPendingGradeCard({ kind: 'quiz_grade', feedback: '本题待判，未计入成绩。' })).toBe(true);
    expect(isPendingGradeCard({ kind: 'quiz_grade', status: 'graded', correct: true })).toBe(false);
    expect(isPendingGradeCard({ kind: 'quiz', quiz: {} })).toBe(false);
    expect(isPendingGradeCard(null)).toBe(false);
  });

  it('treats a turn with a pending card or pending trace as a stored pending grade, not invalid-action', () => {
    const b09Shape: Pick<EnglishCoachTurnResult, 'card' | 'toolCalls'> = {
      card: {
        kind: 'quiz_grade',
        questionId: 'q-1',
        correct: false,
        feedback: '待判',
        status: 'pending_grade',
        countedInScore: false,
        retryable: true
      },
      toolCalls: [{ tool: 'manage_quiz', ok: false, summary: '待判题（未计入成绩）' }]
    };
    expect(turnHasPendingGrade(b09Shape)).toBe(true);
    expect(shouldSuppressInvalidAction('invalid-action', b09Shape)).toBe(true);
    expect(shouldSuppressInvalidAction('timeout', b09Shape)).toBe(false);
    expect(shouldSuppressInvalidAction('invalid-action', null)).toBe(false);
  });

  it('still surfaces invalid-action for genuinely rejected actions without a pending grade', () => {
    const rejected: Pick<EnglishCoachTurnResult, 'card' | 'toolCalls'> = {
      card: undefined,
      toolCalls: [{ tool: 'manage_quiz', ok: false, summary: '缺少你的作答内容', rejectedReason: 'missing_answer' }]
    };
    expect(turnHasPendingGrade(rejected)).toBe(false);
    expect(shouldSuppressInvalidAction('invalid-action', rejected)).toBe(false);
  });
});