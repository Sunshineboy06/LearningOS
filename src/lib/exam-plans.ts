import { examplansChanged as changed } from './events';
import type { ArticleSummary, ExamPlan, ExamScope, ExamSheet, ExamSheetKind } from './types';

export const onExamPlansChanged = changed.subscribe;
export const EXAM_SHEET_TITLES: Record<ExamSheetKind, string> = {
  outline: '考点梳理',
  night_before: '考前一晚复习清单',
  morning: '考试当天早晨速记',
  review_pdf: '完整复习讲义'
};

export interface CreateExamPlanInput {
  targetScore?: number;
  title: string;
  date: string;
  time?: string;
  kind?: ExamPlan['kind'];
  spaceIds: string[];
  scopeText?: string;
  lessonIds?: string[];
  knowledgePointIds?: string[];
  referenceArticleIds?: string[];
  goal?: string;
}

export type UpdateExamPlanPatch = Partial<Omit<ExamPlan, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt'>>;

export interface GenerateExamSheetOptions {
  /** A conversational edit keeps the requested structure instead of forcing a redesign. */
  revision?: { request: string; brief: string; baseId?: string; planUpdatedAt: number };
  /** Target course id when syncing an outline under a multi-course exam. Multi-course exams stay exam-only when omitted. */
  targetSpaceId?: string;
  /** Default true when AI is configured. */
  useAi?: boolean;
  signal?: AbortSignal;
  onDelta?: (delta: string, full: string) => void;
}

export async function listExamPlans(): Promise<ExamPlan[]> {
  return (await import('./exam-plans-store')).listExamPlans();
}

export async function getExamPlan(id: string): Promise<ExamPlan | undefined> {
  return (await import('./exam-plans-store')).getExamPlan(id);
}

export async function createExamPlan(input: CreateExamPlanInput): Promise<ExamPlan> {
  return (await import('./exam-plans-store')).createExamPlan(input);
}

export async function attachExamMaterial(planId: string, articleId: string): Promise<void> {
  return (await import('./exam-plans-store')).attachExamMaterial(planId, articleId);
}

export async function updateExamPlan(id: string, patch: UpdateExamPlanPatch): Promise<ExamPlan | undefined> {
  return (await import('./exam-plans-store')).updateExamPlan(id, patch);
}

export async function deleteExamPlan(id: string): Promise<void> {
  return (await import('./exam-plans-store')).deleteExamPlan(id);
}

export async function collectExamScope(planId: string): Promise<ExamScope> {
  return (await import('./exam-plans-store')).collectExamScope(planId);
}

export async function generateExamSheet(
  planId: string,
  kind: ExamSheetKind,
  opts: GenerateExamSheetOptions = {}
): Promise<ExamSheet> {
  return (await import('./exam-plans-store')).generateExamSheet(planId, kind, opts);
}

export async function saveOutlineMarkdown(
  planId: string,
  markdown: string,
  opts: { targetSpaceId?: string } = {}
): Promise<ExamSheet> {
  return (await import('./exam-plans-store')).saveOutlineMarkdown(planId, markdown, opts);
}

export async function listExamSheets(planId: string): Promise<ExamSheet[]> {
  return (await import('./exam-plans-store')).listExamSheets(planId);
}

/** The course material that receives the plan's fixed-format 考点梳理. */
export async function getExamOutlineMaterial(planId: string): Promise<ArticleSummary | undefined> {
  return (await import('./exam-plans-store')).getExamOutlineMaterial(planId);
}

export async function deleteExamSheet(id: string): Promise<void> {
  return (await import('./exam-plans-store')).deleteExamSheet(id);
}

export async function listExamPlansForSpace(spaceId: string): Promise<ExamPlan[]> {
  return (await import('./course-exams')).listExamPlansForSpace(spaceId);
}

export async function previewSpaceExamMigration(): Promise<{
  spaceId: string; spaceName: string; examDate: string; targetScore?: number
}[]> {
  return (await import('./course-exams')).previewSpaceExamMigration();
}

export async function migrateSpaceExamDates(): Promise<{ created: ExamPlan[]; skipped: string[] }> {
  return (await import('./course-exams')).migrateSpaceExamDates();
}
