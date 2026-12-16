import { DEFAULT_TRASH_RETENTION_DAYS } from './trash';
import { emitArticlesChanged } from './articles';
import { lessonsChanged } from './events';
import { changeTrash, courseLessons, isStudyKind, lessonTables } from './study-trash';
import { db } from './db';
import {
  capturesChanged,
  examsChanged,
  exercisesChanged,
  flashcardsChanged,
  knowledgeChanged,
  memoryChanged,
  plannerChanged,
  spacesChanged,
  trashChanged
} from './events';
import type {
  Article,
  ArticleSummary,
  Block,
  MaterialPage,
  StudySpace,
  TrashEntityType,
  TrashItem
} from './types';

const DAY_MS = 24 * 60 * 60 * 1000;

const EXPIRING_SOON_DAYS = 3;

export interface MoveToTrashInput {
  id?: string;
  entityType: TrashEntityType;
  entityId: string;
  title?: string;
  spaceId?: string;
  snapshot?: unknown;
  deletedAt?: number;
  retentionDays?: number;
}

export interface TrashStats {
  total: number;
  expiringSoon: number;
  byType: Partial<Record<TrashEntityType, number>>;
}

interface ArticleTrashSnapshot {
  summary: ArticleSummary;
  blocks: Block[];
  pages?: MaterialPage[];
}

interface SpaceTrashSnapshot {
  space: StudySpace;
  detachedArticleIds?: string[];
  lessonIds?: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function stripDeletedAt<T extends Record<string, unknown>>(obj: T, now: number): T {
  const copy: Record<string, unknown> = { ...obj, updatedAt: now };
  delete copy.deletedAt;
  return copy as T;
}

function emitEntitySignal(entityType: TrashEntityType): void {
  switch (entityType) {
    case 'space':
      spacesChanged.emit();
      lessonsChanged.emit();
      break;
    case 'flashcard':
      flashcardsChanged.emit();
      break;
    case 'knowledge_point':
      knowledgeChanged.emit();
      break;
    case 'study_task':
      plannerChanged.emit();
      break;
    case 'question':
    case 'wrong_question':
    case 'exam':
      examsChanged.emit();
      break;
    case 'memory':
      memoryChanged.emit();
      break;
    case 'article':
      emitArticlesChanged();
      exercisesChanged.emit();
      capturesChanged.emit();
      break;
  }
}

function extractArticleSnapshot(snapshot: unknown): ArticleTrashSnapshot | null {
  if (!isRecord(snapshot)) return null;
  if (isRecord(snapshot.summary) && typeof snapshot.summary.id === 'string') {
    const summary = snapshot.summary as unknown as ArticleSummary;
    const blocks = Array.isArray(snapshot.blocks) ? (snapshot.blocks as Block[]) : [];
    const pages = Array.isArray(snapshot.pages) ? (snapshot.pages as MaterialPage[]) : undefined;
    return { summary, blocks, pages };
  }
  // Also support a flat Article object snapshot.
  if (typeof snapshot.id === 'string' && typeof snapshot.title === 'string') {
    const full = snapshot as unknown as Article;
    const { blocks = [], ...summary } = full;
    return { summary, blocks };
  }
  return null;
}

function extractSpaceSnapshot(snapshot: unknown): SpaceTrashSnapshot | null {
  if (!isRecord(snapshot)) return null;
  if (isRecord(snapshot.space) && typeof snapshot.space.id === 'string') {
    const detachedArticleIds = Array.isArray(snapshot.detachedArticleIds)
      ? snapshot.detachedArticleIds.filter((id): id is string => typeof id === 'string' && Boolean(id))
      : undefined;
    return {
      lessonIds: Array.isArray(snapshot.lessonIds) ? snapshot.lessonIds.filter(id => typeof id === 'string') : [],
      space: snapshot.space as unknown as StudySpace,
      ...(detachedArticleIds && detachedArticleIds.length > 0 ? { detachedArticleIds } : {})
    };
  }
  if (typeof snapshot.id === 'string' && typeof snapshot.name === 'string') {
    return { space: snapshot as unknown as StudySpace };
  }
  return null;
}

function isMemoryRecordLocked(record: unknown): boolean {
  if (!isRecord(record)) return false;
  return Array.isArray(record.tags) && record.tags.includes('locked');
}

async function readExistingSnapshotAndSoftDelete(
  entityType: TrashEntityType,
  entityId: string,
  deletedAt: number,
  providedSnapshot: unknown
): Promise<{ snapshot: unknown; title?: string; spaceId?: string }> {
  if (entityType === 'article') {
    const [summary, content, pages] = await Promise.all([
      db.articleSummaries.get(entityId),
      db.articles.get(entityId),
      db.materialPages.where('articleId').equals(entityId).toArray()
    ]);
    const snapshot = providedSnapshot ?? (summary
      ? {
          summary,
          blocks: content?.blocks ?? [],
          ...(pages.length > 0 ? { pages } : {})
        }
      : undefined);

    // Follow coordinator contract (#15): remove active rows while preserving materialBlobs until permanent purge.
    if (summary || content || pages.length > 0) {
      await db.transaction('rw', [db.articleSummaries, db.articles, db.materialPages], async () => {
        await db.articleSummaries.delete(entityId);
        await db.articles.delete(entityId);
        await db.materialPages.where('articleId').equals(entityId).delete();
      });
    }
    return { snapshot, title: summary?.title, spaceId: summary?.spaceId };
  }

  const tableMap = {
    space: db.spaces,
    flashcard: db.flashcards,
    knowledge_point: db.knowledgePoints,
    study_task: db.studyTasks,
    question: db.questionBank,
    wrong_question: db.wrongQuestions,
    exam: db.exams,
    memory: db.memories
  } as const;

  // Study kinds (lesson/note/exam_plan) are dispatched to study-trash.ts before this point.
  const table = tableMap[entityType as keyof typeof tableMap];
  const existing = await table.get(entityId);
  if (entityType === 'memory' && (isMemoryRecordLocked(existing) || isMemoryRecordLocked(providedSnapshot))) {
    throw new Error('该长期记忆已锁定，请先解锁后再移入回收站');
  }
  if (existing) {
    await table.update(entityId, { deletedAt, updatedAt: deletedAt } as never);
    const rec = existing as unknown as Record<string, unknown>;
    const inferredTitle =
      (typeof rec.name === 'string' && rec.name) ||
      (typeof rec.title === 'string' && rec.title) ||
      (typeof rec.front === 'string' && rec.front) ||
      (typeof rec.prompt === 'string' && rec.prompt.slice(0, 60)) ||
      (typeof rec.content === 'string' && rec.content.slice(0, 60)) ||
      undefined;
    const inferredSpaceId = typeof rec.spaceId === 'string' ? rec.spaceId : undefined;
    return {
      snapshot: providedSnapshot ?? existing,
      title: inferredTitle,
      spaceId: inferredSpaceId
    };
  }

  return { snapshot: providedSnapshot };
}

export async function moveToTrash(input: MoveToTrashInput): Promise<TrashItem> {
  const deletedAt = input.deletedAt !== undefined && Number.isFinite(input.deletedAt)
    ? input.deletedAt
    : Date.now();
  const retentionDays = Math.max(1, Math.floor(input.retentionDays ?? DEFAULT_TRASH_RETENTION_DAYS));

  const kind: string = input.entityType;
  if (isStudyKind(kind)) {
    const result = await changeTrash(kind, input.entityId, 'hide', undefined, retentionDays);
    if (!result) throw new Error('记录不存在或已移入回收站');
    return result;
  }
  const auto = await readExistingSnapshotAndSoftDelete(
    input.entityType,
    input.entityId,
    deletedAt,
    input.snapshot
  );

  // Deduplicate if an active trash item for the same (entityType, entityId) already exists.
  const existingTrash = (await db.trashItems.where('entityId').equals(input.entityId).toArray())
    .find((t) => t.entityType === input.entityType);

  const item: TrashItem = {
    id: input.id?.trim() || existingTrash?.id || crypto.randomUUID(),
    entityType: input.entityType,
    entityId: input.entityId,
    title: input.title?.trim() || auto.title || `${input.entityType}:${input.entityId}`,
    ...(input.spaceId ?? auto.spaceId ? { spaceId: input.spaceId ?? auto.spaceId } : {}),
    ...(auto.snapshot !== undefined ? { snapshot: auto.snapshot } : {}),
    deletedAt,
    expiresAt: deletedAt + retentionDays * DAY_MS
  };

  if (input.entityType === 'space') {
    const parsed = extractSpaceSnapshot(item.snapshot);
    if (parsed) {
      const lessonIds = await db.transaction('rw', lessonTables, () => courseLessons(input.entityId, 'hide', deletedAt));
      item.snapshot = { ...parsed, lessonIds };
      lessonsChanged.emit();
    }
  }
  await db.trashItems.put(item);
  trashChanged.emit();
  emitEntitySignal(input.entityType);
  return item;
}

export async function listTrashItems(entityType?: TrashEntityType): Promise<TrashItem[]> {
  const rows = entityType
    ? await db.trashItems.where('entityType').equals(entityType).toArray()
    : await db.trashItems.orderBy('deletedAt').reverse().toArray();
  return rows.sort((a, b) => b.deletedAt - a.deletedAt || b.id.localeCompare(a.id));
}

export async function getTrashStats(now = Date.now()): Promise<TrashStats> {
  const items = await db.trashItems.toArray();
  const byType: Partial<Record<TrashEntityType, number>> = {};
  let expiringSoon = 0;
  const soonCutoff = now + EXPIRING_SOON_DAYS * DAY_MS;

  for (const item of items) {
    byType[item.entityType] = (byType[item.entityType] ?? 0) + 1;
    if (item.expiresAt <= soonCutoff) expiringSoon++;
  }

  return {
    total: items.length,
    expiringSoon,
    byType
  };
}

export async function restoreTrashItem(id: string): Promise<boolean> {
  const item = await db.trashItems.get(id);
  if (!item) return false;

  const now = Date.now();

  const kind: string = item.entityType;
  if (isStudyKind(kind)) return Boolean(await changeTrash(kind, item.entityId, 'restore', item));
  if (item.entityType === 'article') {
    const existingSummary = await db.articleSummaries.get(item.entityId);
    const parsedSnap = extractArticleSnapshot(item.snapshot);

    await db.transaction('rw', [db.articleSummaries, db.articles, db.materialPages, db.trashItems], async () => {
      if (existingSummary) {
        const clean = stripDeletedAt(existingSummary as unknown as Record<string, unknown>, now);
        await db.articleSummaries.put(clean as unknown as ArticleSummary);
      } else if (parsedSnap) {
        const cleanSummary = stripDeletedAt(parsedSnap.summary as unknown as Record<string, unknown>, now);
        await db.articleSummaries.put(cleanSummary as unknown as ArticleSummary);
        await db.articles.put({ id: parsedSnap.summary.id, blocks: parsedSnap.blocks });
        if (parsedSnap.pages && parsedSnap.pages.length > 0) {
          await db.materialPages.bulkPut(parsedSnap.pages);
        }
      }
      await db.trashItems.delete(id);
    });
  } else if (item.entityType === 'space') {
    const parsedSpaceSnap = extractSpaceSnapshot(item.snapshot);
    let reattachedArticles = false;

    await db.transaction('rw', [db.spaces, db.articleSummaries, db.trashItems, ...lessonTables], async () => {
      await courseLessons(item.entityId, 'restore', item.deletedAt, parsedSpaceSnap?.lessonIds);
      const existing = await db.spaces.get(item.entityId);
      const baseSpace = existing ?? parsedSpaceSnap?.space;
      if (baseSpace) {
        const clean = stripDeletedAt(
          { ...(baseSpace as unknown as Record<string, unknown>), status: 'active' },
          now
        );
        await db.spaces.put(clean as unknown as StudySpace);
      }

      const detachedIds = parsedSpaceSnap?.detachedArticleIds ?? [];
      if (detachedIds.length > 0) {
        const summaries = await db.articleSummaries.bulkGet(detachedIds);
        const toReattach = summaries
          .filter((a): a is ArticleSummary => Boolean(a && a.deletedAt === undefined && !a.spaceId))
          .map((a) => ({ ...a, spaceId: item.entityId, updatedAt: now }));
        if (toReattach.length > 0) {
          await db.articleSummaries.bulkPut(toReattach);
          reattachedArticles = true;
        }
      }

      await db.trashItems.delete(id);
    });

    if (reattachedArticles) emitArticlesChanged();
  } else {
    const tableMap = {
      flashcard: db.flashcards,
      knowledge_point: db.knowledgePoints,
      study_task: db.studyTasks,
      question: db.questionBank,
      wrong_question: db.wrongQuestions,
      exam: db.exams,
      memory: db.memories
    } as const;

    const table = tableMap[item.entityType as keyof typeof tableMap];
    await db.transaction('rw', [table, db.trashItems], async () => {
      const existing = await table.get(item.entityId);
      if (existing) {
        const clean = stripDeletedAt(existing as unknown as Record<string, unknown>, now);
        await table.put(clean as never);
      } else if (isRecord(item.snapshot)) {
        const clean = stripDeletedAt(item.snapshot, now);
        await table.put(clean as never);
      }
      await db.trashItems.delete(id);
    });
  }

  trashChanged.emit();
  emitEntitySignal(item.entityType);
  return true;
}

async function purgeEntityData(item: TrashItem): Promise<void> {
  const { entityType, entityId } = item;
  const kind: string = entityType;
  if (isStudyKind(kind)) {
    await changeTrash(kind, entityId, 'purge', item);
    return;
  }

  if (entityType === 'article') {
    await db.transaction(
      'rw',
      [
        db.articleSummaries,
        db.articles,
        db.materialBlobs,
        db.materialPages,
        db.bilingualTranslations,
        db.translationParagraphs,
        db.captures,
        db.exerciseSets,
        db.exerciseAttempts,
        db.trashItems
      ],
      async () => {
        const sets = db.exerciseSets.where('articleId').equals(entityId);
        const setIds = await sets.primaryKeys();
        if (setIds.length > 0) {
          await db.exerciseAttempts.where('setId').anyOf(setIds).delete();
          await sets.delete();
        }
        await db.articleSummaries.delete(entityId);
        await db.articles.delete(entityId);
        await db.materialBlobs.delete(entityId);
        await db.materialPages.where('articleId').equals(entityId).delete();
        await db.bilingualTranslations.where('articleId').equals(entityId).delete();
        await db.translationParagraphs.where('articleId').equals(entityId).delete();
        await db.captures.where('articleId').equals(entityId).delete();
        await db.trashItems.delete(item.id);
      }
    );
    return;
  }

  if (entityType === 'space') {
    await db.transaction(
      'rw',
      [
        db.spaces, ...lessonTables,
        db.knowledgePoints,
        db.studyTasks,
        db.questionBank,
        db.wrongQuestions,
        db.exams,
        db.memories,
        db.flashcards,
        db.trashItems
      ],
      async () => {
        await courseLessons(entityId, 'purge', item.deletedAt, extractSpaceSnapshot(item.snapshot)?.lessonIds);
        await db.spaces.delete(entityId);
        // Clean up soft-deleted children that belonged to the purged space.
        await db.knowledgePoints.where('spaceId').equals(entityId).filter((r) => Boolean(r.deletedAt)).delete();
        await db.studyTasks.where('spaceId').equals(entityId).filter((r) => Boolean(r.deletedAt)).delete();
        await db.questionBank.where('spaceId').equals(entityId).filter((r) => Boolean(r.deletedAt)).delete();
        await db.wrongQuestions.where('spaceId').equals(entityId).filter((r) => Boolean(r.deletedAt)).delete();
        await db.exams.where('spaceId').equals(entityId).filter((r) => Boolean(r.deletedAt)).delete();
        await db.memories.where('spaceId').equals(entityId).filter((r) => Boolean(r.deletedAt)).delete();
        await db.flashcards.where('spaceId').equals(entityId).filter((r) => Boolean(r.deletedAt)).delete();
        await db.trashItems.delete(item.id);
      }
    );
    return;
  }

  const tableMap = {
    flashcard: db.flashcards,
    knowledge_point: db.knowledgePoints,
    study_task: db.studyTasks,
    question: db.questionBank,
    wrong_question: db.wrongQuestions,
    exam: db.exams,
    memory: db.memories
  } as const;

  const table = tableMap[entityType as keyof typeof tableMap];
  await db.transaction('rw', [table, db.trashItems], async () => {
    await table.delete(entityId);
    await db.trashItems.delete(item.id);
  });
}

export async function purgeTrashItem(id: string): Promise<boolean> {
  const item = await db.trashItems.get(id);
  if (!item) return false;
  await purgeEntityData(item);
  trashChanged.emit();
  emitEntitySignal(item.entityType);
  return true;
}

export async function emptyTrash(entityType?: TrashEntityType): Promise<number> {
  const items = await listTrashItems(entityType);
  if (items.length === 0) return 0;

  const affectedTypes = new Set<TrashEntityType>();
  for (const item of items) {
    await purgeEntityData(item);
    affectedTypes.add(item.entityType);
  }
  trashChanged.emit();
  for (const type of affectedTypes) emitEntitySignal(type);
  return items.length;
}

export async function purgeExpiredTrash(now = Date.now()): Promise<number> {
  const expired = await db.trashItems.where('expiresAt').belowOrEqual(now).toArray();
  if (expired.length === 0) return 0;

  const affectedTypes = new Set<TrashEntityType>();
  for (const item of expired) {
    await purgeEntityData(item);
    affectedTypes.add(item.entityType);
  }
  trashChanged.emit();
  for (const type of affectedTypes) emitEntitySignal(type);
  return expired.length;
}
