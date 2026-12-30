import { lessonsChanged } from './events';
import { db } from './db';
import { spacesChanged, timelineChanged, trashChanged } from './events';
import type {
  SpaceCategory,
  SpaceStatus,
  StudySpace,
  TimelineEvent,
  TrashItem
} from './types';

const TRASH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const WEAK_THRESHOLD = 75;

const VALID_CATEGORIES: ReadonlySet<SpaceCategory> = new Set([
  'general',
  'math',
  'science',
  'language',
  'programming',
  'custom'
]);

export const onSpacesChanged = spacesChanged.subscribe;

export interface CreateSpaceInput {
  name: string;
  category?: SpaceCategory;
  description?: string;
  notes?: string;
  targetScore?: number | null;
  examDate?: string | null;
  isFavorite?: boolean;
}

export interface UpdateSpacePatch {
  name?: string;
  category?: SpaceCategory;
  description?: string;
  notes?: string;
  targetScore?: number | null;
  examDate?: string | null;
  status?: SpaceStatus;
  isFavorite?: boolean;
}

export interface SpaceStats {
  spaceId: string;
  materialsTotal: number;
  materialsCompleted: number;
  materialsInProgress: number;
  knowledgeCount: number;
  averageMastery: number;
  weakKnowledgeCount: number;
  pendingTasksCount: number;
  completedTasksCount: number;
  flashcardsTotal: number;
  dueFlashcardsCount: number;
  openWrongQuestionsCount: number;
}

interface SpaceTrashSnapshot {
  space: StudySpace;
  detachedArticleIds?: string[];
  lessonIds?: string[];
}

function normalizeExamDate(value?: string | null): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) {
    throw new Error('考试日期格式需为 YYYY-MM-DD');
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(year, month - 1, day);
  if (
    Number.isNaN(parsed.getTime()) ||
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day
  ) {
    throw new Error(`无效的考试日期：${trimmed}`);
  }
  return trimmed;
}

function normalizeTargetScore(value?: number | null): number | null {
  if (value == null) return null;
  if (!Number.isFinite(value) || value < 0) {
    throw new Error('目标分数必须为非负数字');
  }
  return Math.round(value * 10) / 10;
}

export async function listSpaces(opts: { includeArchived?: boolean } = {}): Promise<StudySpace[]> {
  const rows = await db.spaces.toArray();
  return rows
    .filter((space) => {
      if (space.deletedAt !== undefined) return false;
      if (!opts.includeArchived && space.status === 'archived') return false;
      return true;
    })
    .sort((a, b) => {
      const favDiff = Number(b.isFavorite) - Number(a.isFavorite);
      if (favDiff !== 0) return favDiff;
      return b.updatedAt - a.updatedAt;
    });
}

export async function getSpace(
  id: string,
  opts: { includeDeleted?: boolean } = {}
): Promise<StudySpace | undefined> {
  const space = await db.spaces.get(id);
  if (!space) return undefined;
  if (!opts.includeDeleted && space.deletedAt !== undefined) return undefined;
  return space;
}

export async function createSpace(input: CreateSpaceInput): Promise<StudySpace> {
  const name = input.name.trim();
  if (!name) throw new Error('课程名称不能为空');
  const category = input.category ?? 'general';
  if (!VALID_CATEGORIES.has(category)) {
    throw new Error(`不支持的课程分类：${String(category)}`);
  }

  const now = Date.now();
  const space: StudySpace = {
    id: crypto.randomUUID(),
    name,
    category,
    description: input.description?.trim() ?? '',
    ...(input.notes?.trim() ? { notes: input.notes.trim() } : {}),
    targetScore: normalizeTargetScore(input.targetScore),
    examDate: normalizeExamDate(input.examDate),
    status: 'active',
    isFavorite: Boolean(input.isFavorite),
    createdAt: now,
    updatedAt: now
  };

  const event: TimelineEvent = {
    id: crypto.randomUUID(),
    type: 'space_created',
    title: `创建课程：${space.name}`,
    detail: space.description || undefined,
    spaceId: space.id,
    entityId: space.id,
    meta: { category: space.category },
    createdAt: now
  };

  await db.transaction('rw', db.spaces, db.timelineEvents, async () => {
    await db.spaces.add(space);
    await db.timelineEvents.add(event);
  });

  spacesChanged.emit();
  timelineChanged.emit();
  return space;
}

const AUTO_ARCHIVE_SUPPRESSED_KEY = 'lo.spaces.autoArchiveSuppressed.v1';

function readAutoArchiveSuppressed(): Record<string, string> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(AUTO_ARCHIVE_SUPPRESSED_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

function writeAutoArchiveSuppressed(map: Record<string, string>): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(AUTO_ARCHIVE_SUPPRESSED_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota / private mode failures.
  }
}

/** True when this course was already auto-archived or manually restored for the given final exam date. */
export function isCourseAutoArchiveSuppressed(spaceId: string, finalDate: string): boolean {
  const recorded = readAutoArchiveSuppressed()[spaceId];
  return Boolean(recorded && recorded >= finalDate);
}

/** Suppress repeated auto-archiving for this course up to `finalDate`. */
export function markCourseAutoArchiveSuppressed(spaceId: string, finalDate: string): void {
  if (!spaceId || !/^\d{4}-\d{2}-\d{2}$/.test(finalDate)) return;
  const map = readAutoArchiveSuppressed();
  if (map[spaceId] && map[spaceId] >= finalDate) return;
  map[spaceId] = finalDate;
  writeAutoArchiveSuppressed(map);
}

export async function updateSpace(
  id: string,
  patch: UpdateSpacePatch
): Promise<StudySpace | undefined> {
  const existing = await db.spaces.get(id);
  if (!existing || existing.deletedAt !== undefined) return undefined;

  const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
  if (!nextName) throw new Error('课程名称不能为空');

  const nextCategory = patch.category ?? existing.category;
  if (!VALID_CATEGORIES.has(nextCategory)) {
    throw new Error(`不支持的课程分类：${String(nextCategory)}`);
  }

  const updated: StudySpace = {
    ...existing,
    name: nextName,
    category: nextCategory,
    description: patch.description !== undefined ? patch.description.trim() : existing.description,
    ...(patch.notes !== undefined
      ? patch.notes.trim()
        ? { notes: patch.notes.trim() }
        : { notes: undefined }
      : {}),
    targetScore: patch.targetScore !== undefined ? normalizeTargetScore(patch.targetScore) : existing.targetScore,
    examDate: patch.examDate !== undefined ? normalizeExamDate(patch.examDate) : existing.examDate,
    status: patch.status ?? existing.status,
    isFavorite: patch.isFavorite ?? existing.isFavorite,
    updatedAt: Date.now()
  };

  await db.spaces.put(updated);
  if (existing.status === 'archived' && updated.status === 'active') {
    try {
      const { schedule } = await import('./course-exams');
      const { forCourse } = await schedule();
      const finals = forCourse(updated).filter((p) => p.kind === 'final').map((p) => p.date).sort();
      const latestFinal = finals.at(-1);
      if (latestFinal) markCourseAutoArchiveSuppressed(updated.id, latestFinal);
    } catch {
      // Best-effort suppression record; never block restoring a course.
    }
  }
  spacesChanged.emit();
  return updated;
}

export async function toggleSpaceFavorite(id: string): Promise<StudySpace | undefined> {
  const existing = await db.spaces.get(id);
  if (!existing || existing.deletedAt !== undefined) return undefined;
  const updated: StudySpace = {
    ...existing,
    isFavorite: !existing.isFavorite,
    updatedAt: Date.now()
  };
  await db.spaces.put(updated);
  if (existing.status === 'archived' && updated.status === 'active') {
    try {
      const { schedule } = await import('./course-exams');
      const { forCourse } = await schedule();
      const finals = forCourse(updated).filter((p) => p.kind === 'final').map((p) => p.date).sort();
      const latestFinal = finals.at(-1);
      if (latestFinal) markCourseAutoArchiveSuppressed(updated.id, latestFinal);
    } catch {
      // Best-effort suppression record; never block restoring a course.
    }
  }
  spacesChanged.emit();
  return updated;
}

export async function archiveSpace(id: string): Promise<StudySpace | undefined> {
  return updateSpace(id, { status: 'archived' });
}

export async function restoreSpace(id: string): Promise<StudySpace | undefined> {
  const existing = await db.spaces.get(id);
  if (!existing) return undefined;

  const now = Date.now();
  const trashKey = `space:${id}`;
  let removedTrash = false;

  const { lessonTables, courseLessons } = await import('./study-trash');
  const restored = await db.transaction('rw', [db.spaces, db.trashItems, db.articleSummaries, ...lessonTables], async () => {
    const trash = await db.trashItems.get(trashKey);
    const snapshot = trash?.snapshot as SpaceTrashSnapshot | undefined;
    const detachedIds = snapshot?.detachedArticleIds ?? [];

    const next: StudySpace = {
      ...existing,
      status: 'active',
      updatedAt: now
    };
    delete next.deletedAt;

    await db.spaces.put(next);

    if (detachedIds.length > 0) {
      const summaries = await db.articleSummaries.bulkGet(detachedIds);
      const toReattach = summaries
        .filter((a): a is NonNullable<typeof a> => Boolean(a && a.deletedAt === undefined && !a.spaceId))
        .map((a) => ({ ...a, spaceId: id, updatedAt: now }));
      if (toReattach.length > 0) {
        await db.articleSummaries.bulkPut(toReattach);
      }
    }

    if (trash) {
      await courseLessons(id, 'restore', trash.deletedAt, snapshot?.lessonIds);
      await db.trashItems.delete(trashKey);
      removedTrash = true;
    }
    return next;
  });

  spacesChanged.emit();
  if (removedTrash) {
    lessonsChanged.emit();
    trashChanged.emit();
  }
  return restored;
}

export async function deleteSpace(
  id: string,
  opts: { detachMaterials?: boolean } = {}
): Promise<boolean> {
  const existing = await db.spaces.get(id);
  if (!existing || existing.deletedAt !== undefined) return false;

  const now = Date.now();
  const detachMaterials = Boolean(opts.detachMaterials);

  const { courseLessons, lessonTables } = await import('./study-trash');
  await db.transaction('rw', [db.spaces, db.trashItems, db.articleSummaries, ...lessonTables], async () => {
    const lessonIds = await courseLessons(id, 'hide', now);
    const detachedArticleIds: string[] = [];
    if (detachMaterials) {
      const linked = await db.articleSummaries.where('spaceId').equals(id).toArray();
      const updatedArticles = linked
        .filter((a) => a.deletedAt === undefined)
        .map((a) => {
          detachedArticleIds.push(a.id);
          const next = { ...a, updatedAt: now };
          delete next.spaceId;
          return next;
        });
      if (updatedArticles.length > 0) {
        await db.articleSummaries.bulkPut(updatedArticles);
      }
    }

    const softDeleted: StudySpace = {
      ...existing,
      deletedAt: now,
      updatedAt: now
    };
    const snapshot: SpaceTrashSnapshot = {
      space: existing,
      detachedArticleIds: detachedArticleIds.length > 0 ? detachedArticleIds : undefined
    };
    const trashItem: TrashItem = {
      id: `space:${existing.id}`,
      entityType: 'space',
      entityId: existing.id,
      title: existing.name,
      spaceId: existing.id,
      snapshot: { ...snapshot, lessonIds },
      deletedAt: now,
      expiresAt: now + TRASH_TTL_MS
    };

    await db.spaces.put(softDeleted);
    await db.trashItems.put(trashItem);
  });

  spacesChanged.emit();
  lessonsChanged.emit();
  trashChanged.emit();
  return true;
}

export async function getSpaceStats(spaceId: string, now = Date.now()): Promise<SpaceStats> {
  const [articles, knowledgePoints, tasks, flashcards, wrongQuestions] = await Promise.all([
    db.articleSummaries.where('spaceId').equals(spaceId).toArray(),
    db.knowledgePoints.where('spaceId').equals(spaceId).toArray(),
    db.studyTasks.where('spaceId').equals(spaceId).toArray(),
    db.flashcards.where('spaceId').equals(spaceId).toArray(),
    db.wrongQuestions.where('spaceId').equals(spaceId).toArray()
  ]);

  const activeArticles = articles.filter((a) => a.deletedAt === undefined);
  let materialsCompleted = 0;
  let materialsInProgress = 0;
  for (const a of activeArticles) {
    // Reading position is independent of the manual status in the materials tab.
    if (a.studyStatus === 'completed') {
      materialsCompleted++;
    } else if (a.studyStatus === 'in_progress') {
      materialsInProgress++;
    }
  }

  const activeKps = knowledgePoints.filter((kp) => kp.deletedAt === undefined);
  const averageMastery = activeKps.length > 0
    ? Math.round(activeKps.reduce((sum, kp) => sum + kp.masteryScore, 0) / activeKps.length)
    : 0;
  const weakKnowledgeCount = activeKps.filter((kp) => kp.masteryScore < WEAK_THRESHOLD).length;

  const activeTasks = tasks.filter((t) => t.deletedAt === undefined);
  const pendingTasksCount = activeTasks.filter((t) => t.status === 'todo' || t.status === 'doing').length;
  const completedTasksCount = activeTasks.filter((t) => t.status === 'done').length;

  const activeCards = flashcards.filter((c) => c.deletedAt === undefined);
  const dueFlashcardsCount = activeCards.filter((c) => c.srs.due <= now).length;

  const activeWrongs = wrongQuestions.filter((w) => w.deletedAt === undefined);
  const openWrongQuestionsCount = activeWrongs.filter((w) => w.status !== 'mastered').length;

  return {
    spaceId,
    materialsTotal: activeArticles.length,
    materialsCompleted,
    materialsInProgress,
    knowledgeCount: activeKps.length,
    averageMastery,
    weakKnowledgeCount,
    pendingTasksCount,
    completedTasksCount,
    flashcardsTotal: activeCards.length,
    dueFlashcardsCount,
    openWrongQuestionsCount
  };
}
