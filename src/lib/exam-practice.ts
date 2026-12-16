import type {
  DiagnosticSession, ExamDrillItem, ExamPracticeOverview, ExamScopeOptions, GenerateExamQuestionsOptions,
  GenerateExamQuestionsResult, MockExam
} from './types';
import type { AssembleMockExamOptions, StartDiagnosticOutput } from './exams';

// The public W1 types live in the contract (types.ts); re-exported here for the internal modules.
export type {
  ExamDrillItem, ExamPracticeOverview, ExamScopeOptions, ExamWeakSpot, GenerateExamQuestionsOptions,
  GenerateExamQuestionsResult, ScopedQuestion
} from './types';
// MockExam / DiagnosticSession now carry examPlanId / includeUnassigned themselves.
export type ScopedMockExam = MockExam;
export type ScopedDiagnosticSession = DiagnosticSession;

export async function getExamPracticeOverview(planId: string, opts?: ExamScopeOptions): Promise<ExamPracticeOverview> {
  return (await import('./exam-practice/progress')).overview(planId, opts);
}

export async function generateExamQuestions(
  planId: string, opts?: GenerateExamQuestionsOptions
): Promise<GenerateExamQuestionsResult> {
  return (await import('./exam-practice/generate')).generate(planId, opts);
}

export async function startExamDiagnostic(
  planId: string, opts?: ExamScopeOptions & { maxQuestions?: number }
): Promise<StartDiagnosticOutput> {
  return (await import('./exam-practice/start')).diagnose(planId, opts);
}

export async function getExamDrillQueue(
  planId: string, opts?: ExamScopeOptions & { limit?: number }
): Promise<ExamDrillItem[]> {
  return (await import('./exam-practice/progress')).drill(planId, opts);
}

export async function assembleExamMock(
  planId: string, opts?: ExamScopeOptions & AssembleMockExamOptions
): Promise<MockExam> {
  return (await import('./exam-practice/start')).assemble(planId, opts);
}
