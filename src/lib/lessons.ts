import { lessonsChanged as changed } from './events';
import type {
  Lesson,
  LessonAsset,
  LessonMark,
  LessonMarkKind,
  LessonStatus
} from './types';

export const onLessonsChanged = changed.subscribe;
export interface CreateLessonInput {
  spaceId: string;
  title?: string;
  /** Default today. */
  date?: string;
  status?: LessonStatus;
  articleIds?: string[];
}

export type UpdateLessonPatch = Partial<
  Pick<Lesson, 'title' | 'index' | 'date' | 'status' | 'articleIds' | 'draftMarkdown' | 'notesMarkdown'>
>;

export interface AddLessonAssetsResult {
  added: LessonAsset[];
  /** Files whose bytes were already stored for this lesson (same SHA-256). */
  duplicates: LessonAsset[];
}

export type UpdateLessonAssetPatch = Partial<
  Pick<LessonAsset, 'name' | 'kind' | 'text' | 'recognizedMarkdown' | 'lowConfidence' | 'verified' | 'takenAt'>
>;

export interface OrganizeLessonOptions {
  signal?: AbortSignal;
  /** Default true. false = assemble locally without AI (cold start / no key). */
  useAi?: boolean;
  onDelta?: (delta: string, full: string) => void;
}

export interface CreateLessonMarkInput {
  lessonId: string;
  kind: LessonMarkKind;
  text: string;
  assetId?: string;
  articleId?: string;
  page?: number;
}

export interface ListLessonMarksFilter {
  lessonId?: string;
  spaceId?: string;
  resolved?: boolean;
}

export async function listLessons(spaceId?: string): Promise<Lesson[]> {
  return (await import('./lessons-store')).listLessons(spaceId);
}

export async function getLesson(id: string): Promise<Lesson | undefined> {
  return (await import('./lessons-store')).getLesson(id);
}

export async function createLesson(input: CreateLessonInput): Promise<Lesson> {
  return (await import('./lessons-store')).createLesson(input);
}

export async function updateLesson(id: string, patch: UpdateLessonPatch): Promise<Lesson | undefined> {
  return (await import('./lessons-store')).updateLesson(id, patch);
}

export async function deleteLesson(id: string): Promise<void> {
  return (await import('./lessons-store')).deleteLesson(id);
}

export async function getCurrentLesson(spaceId: string): Promise<Lesson | undefined> {
  return (await import('./lessons-store')).getCurrentLesson(spaceId);
}

export async function addLessonAssets(lessonId: string, files: File[]): Promise<AddLessonAssetsResult> {
  return (await import('./lessons-store')).addLessonAssets(lessonId, files);
}

export async function listLessonAssets(lessonId: string): Promise<LessonAsset[]> {
  return (await import('./lessons-store')).listLessonAssets(lessonId);
}

export async function getLessonAssetBlob(assetId: string): Promise<Blob | undefined> {
  return (await import('./lessons-store')).getLessonAssetBlob(assetId);
}

export async function updateLessonAsset(id: string, patch: UpdateLessonAssetPatch): Promise<LessonAsset | undefined> {
  return (await import('./lessons-store')).updateLessonAsset(id, patch);
}

export async function deleteLessonAsset(id: string): Promise<void> {
  return (await import('./lessons-store')).deleteLessonAsset(id);
}

export async function processLessonAsset(assetId: string, signal?: AbortSignal): Promise<LessonAsset> {
  return (await import('./lessons-store')).processLessonAsset(assetId, signal);
}

export async function organizeLesson(lessonId: string, opts: OrganizeLessonOptions = {}): Promise<string> {
  return (await import('./lessons-store')).organizeLesson(lessonId, opts);
}

export async function confirmLessonNotes(lessonId: string, markdown: string): Promise<Lesson> {
  return (await import('./lessons-store')).confirmLessonNotes(lessonId, markdown);
}

export async function createLessonMark(input: CreateLessonMarkInput): Promise<LessonMark> {
  return (await import('./lessons-store')).createLessonMark(input);
}

export async function listLessonMarks(filter: ListLessonMarksFilter = {}): Promise<LessonMark[]> {
  return (await import('./lessons-store')).listLessonMarks(filter);
}

export async function updateLessonMark(
  id: string,
  patch: Partial<Pick<LessonMark, 'text' | 'kind' | 'resolved'>>
): Promise<LessonMark | undefined> {
  return (await import('./lessons-store')).updateLessonMark(id, patch);
}

export async function deleteLessonMark(id: string): Promise<void> {
  return (await import('./lessons-store')).deleteLessonMark(id);
}
