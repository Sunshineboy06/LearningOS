import type { ExamPlan, StudySpace } from '../../lib';
import { parseHash } from '../navigation';

export interface ExamKindOption {
  id: ExamPlan['kind'];
  label: string;
  title: string;
}

export interface QuickExamPatch {
  title: string;
  date: string;
  kind: ExamPlan['kind'];
  spaceIds: string[];
}

export const EXAM_KIND_OPTIONS: ExamKindOption[] = [
  { id: 'quiz', label: '小测', title: '小测' },
  { id: 'midterm', label: '期中', title: '期中考试' },
  { id: 'final', label: '期末', title: '期末考试' },
  { id: 'other', label: '其他', title: '考试' }
];

export function examKindTitle(kind: ExamPlan['kind']): string {
  return EXAM_KIND_OPTIONS.find((o) => o.id === kind)?.title ?? '考试';
}

export function suggestExamTitle(base: string, kind: ExamPlan['kind']): string {
  const cleanBase = base.trim();
  if (!cleanBase) return '';
  return `${cleanBase} · ${examKindTitle(kind)}`;
}

/** Local calendar date as YYYY-MM-DD (never UTC, so evenings in UTC+8 stay on today). */
export function localIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function dateWithOffset(days: number, base: Date = new Date()): string {
  const shifted = new Date(base.getFullYear(), base.getMonth(), base.getDate() + days, 12, 0, 0, 0);
  return localIsoDate(shifted);
}

export function isValidLocalDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, m - 1, d, 12, 0, 0, 0);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

export function courseBaseName(
  selectedIds: string[],
  singleId: string | undefined,
  singleName: string | undefined,
  list: StudySpace[] | undefined
): string {
  if (singleId) return (singleName ?? '').trim();
  const names = (list ?? [])
    .filter((c) => selectedIds.includes(c.id))
    .map((c) => c.name.trim())
    .filter(Boolean);
  if (names.length === 0) return '';
  if (names.length === 1) return names[0];
  return `${names[0]}等 ${names.length} 门`;
}

/** Course id carried by a previous UI route (a course page or a course-scoped review page). */
export function courseIdFromSourceHash(hash: string | null | undefined): string {
  if (!hash) return '';
  try {
    const route = parseHash(hash.startsWith('#') ? hash : `#${hash}`);
    if (route.name === 'space-detail') return route.id;
    if (route.name === 'review' && route.spaceId) return route.spaceId;
  } catch {
    // Malformed hashes fall back to the single-course default.
  }
  return '';
}

export interface InitialSpaceOptions {
  explicit?: string[];
  singleSpaceId?: string;
  currentSpaceId?: string;
  sourceHash?: string | null;
  courses?: StudySpace[];
}

/** Default to the current course (explicit context, previous route, then the only course). */
export function pickInitialSpaceIds(options: InitialSpaceOptions): string[] {
  const known = new Set((options.courses ?? []).map((c) => c.id));
  const explicit = options.explicit ?? [];
  if (explicit.length > 0) return [...explicit];
  if (options.singleSpaceId) return [options.singleSpaceId];

  const candidates = [options.currentSpaceId, courseIdFromSourceHash(options.sourceHash)];
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (!known.size || known.has(candidate)) return [candidate];
  }
  if (options.courses && options.courses.length === 1) return [options.courses[0].id];
  return [];
}
