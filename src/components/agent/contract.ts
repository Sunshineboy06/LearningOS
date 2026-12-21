// Contract types are exported from src/lib (CORE-HANDOFF.md). Re-export them here so every
// agent component imports them from one place; only the UI-local request shape lives here.
export type { StudyTool, StudyResult, StudyToolEvent } from '../../lib';
import type { StudyResult } from '../../lib';

export type PracticeStudyResult = Extract<StudyResult, { kind: 'practice' }>;
export type TerminalStudyResult = Exclude<StudyResult, { kind: 'evidence' }>;

/** A concrete persisted question group opened from a practice study result. */
export interface PracticeRequest {
  id: string;
  planId: string;
  questionIds: string[];
  label?: string;
}
