import type { BankQuestion, DiagnosticSession, MockExam, NoteSource } from './types';
import type { AssembleMockExamOptions, StartDiagnosticOutput } from './exams';

export type ScopedQuestion = BankQuestion & { lessonId?: string; sources?: NoteSource[] };
export type ScopedMockExam = MockExam & { examPlanId?: string; includeUnassigned?: boolean };
export type ScopedDiagnosticSession = DiagnosticSession & { examPlanId?: string; includeUnassigned?: boolean };

export interface ExamWeakSpot {
  kind: 'knowledge_point' | 'lesson';
  id: string;
  label: string;
  /** 0..1，来自最近一次范围诊断及之后的作答 */
  accuracy: number;
  attempts: number;
}

export interface ExamPracticeOverview {
  planId: string;
  /** 范围内可用的题目数 */
  questionCount: number;
  /** 课程里没有标课堂、默认不算进范围的题目数（界面可让学生选择一起用） */
  unassignedCount: number;
  byLesson: { lessonId: string; title: string; questions: number }[];
  latestDiagnostic?: { sessionId: string; completedAt: number; accuracy: number; weak: ExamWeakSpot[] };
  openWrong: number;
  masteredWrong: number;
  latestMock?: { examId: string; submittedAt: number; score: number; totalPoints: number };
}

export interface ExamDrillItem {
  question: BankQuestion;
  reason: 'wrong' | 'weak_spot';
  wrongQuestionId?: string;
  weakSpot?: ExamWeakSpot;
}

export interface ExamScopeOptions {
  /** 把课程里未标课堂的题也算进范围；默认 false */
  includeUnassigned?: boolean;
}

export interface GenerateExamQuestionsOptions {
  count?: number;              // 默认 8，上限 20
  lessonIds?: string[];        // 只从这些课堂出题；默认整个考试范围
  signal?: AbortSignal;
}

export interface GenerateExamQuestionsResult {
  planId: string;
  source: 'ai' | 'local';
  fallbackReason?: string;
  questions: BankQuestion[];
}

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
