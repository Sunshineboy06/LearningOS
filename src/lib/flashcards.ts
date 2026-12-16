import { createEmptyCard, fsrs } from 'ts-fsrs';
import { db } from './db';
import {
  flashcardsChanged,
  knowledgeChanged,
  reviewCompleted,
  timelineChanged,
  trashChanged
} from './events';
import { computeKnowledgeMastery } from './knowledge';
import type { Flashcard, FlashcardSourceType, Rating } from './types';
import { cardFromSrs, srsFromCard } from './words';

const scheduler = fsrs({ enable_fuzz: true });

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const MONTH = 30 * DAY;
const YEAR = 365 * DAY;
const TRASH_TTL_MS = 30 * DAY;

export const onFlashcardsChanged = flashcardsChanged.subscribe;

export interface CreateFlashcardInput {
  front: string;
  back: string;
  spaceId?: string;
  articleId?: string;
  articleTitle?: string;
  page?: number;
  sourceType?: FlashcardSourceType;
  sourceId?: string;
  knowledgePointId?: string;
  tags?: string[];
  /** Optional delay (ms) before the card first becomes due; defaults to 0 (due immediately). */
  initialDelayMs?: number;
  now?: number;
}

export interface ListFlashcardsFilter {
  spaceId?: string;
  articleId?: string;
  sourceType?: FlashcardSourceType;
  knowledgePointId?: string;
  includeDeleted?: boolean;
}

export interface DueFlashcardsFilter {
  spaceId?: string;
  articleId?: string;
}

function formatInterval(milliseconds: number): string {
  if (milliseconds < HOUR) return `${Math.max(1, Math.round(milliseconds / MINUTE))} 分钟`;
  if (milliseconds < DAY) return `${Math.round(milliseconds / HOUR)} 小时`;
  if (milliseconds < WEEK) return `${Math.round(milliseconds / DAY)} 天`;
  if (milliseconds < MONTH) return `${Math.round(milliseconds / WEEK)} 周`;
  if (milliseconds < YEAR) return `${Math.round(milliseconds / MONTH)} 个月`;
  return `${Math.round((milliseconds / YEAR) * 10) / 10} 年`;
}

function sanitizeTags(tags?: readonly string[]): string[] | undefined {
  if (!tags || tags.length === 0) return undefined;
  const cleaned = [...new Set(tags.map((t) => t.trim()).filter(Boolean))];
  return cleaned.length > 0 ? cleaned : undefined;
}

export async function createFlashcard(input: CreateFlashcardInput): Promise<Flashcard> {
  const front = input.front.trim();
  const back = input.back.trim();
  if (!front || !back) {
    throw new Error('闪卡正面和背面内容不能为空');
  }

  const now = input.now ?? Date.now();
  const delay = Math.max(0, input.initialDelayMs ?? 0);
  const dueAt = now + delay;
  const card: Flashcard = {
    id: crypto.randomUUID(),
    front,
    back,
    ...(input.spaceId ? { spaceId: input.spaceId } : {}),
    ...(input.articleId ? { articleId: input.articleId } : {}),
    ...(input.articleTitle ? { articleTitle: input.articleTitle } : {}),
    ...(input.page !== undefined ? { page: input.page } : {}),
    sourceType: input.sourceType ?? 'manual',
    ...(input.sourceId ? { sourceId: input.sourceId } : {}),
    ...(input.knowledgePointId ? { knowledgePointId: input.knowledgePointId } : {}),
    ...(sanitizeTags(input.tags) ? { tags: sanitizeTags(input.tags) } : {}),
    createdAt: now,
    updatedAt: now,
    srs: createEmptyCard(dueAt, srsFromCard)
  };

  await db.transaction('rw', db.flashcards, db.timelineEvents, async () => {
    await db.flashcards.add(card);
    await db.timelineEvents.add({
      id: crypto.randomUUID(),
      type: 'flashcard_created',
      title: `创建闪卡：${front.slice(0, 48)}`,
      ...(card.spaceId ? { spaceId: card.spaceId } : {}),
      ...(card.articleId ? { articleId: card.articleId } : {}),
      entityId: card.id,
      meta: { sourceType: card.sourceType },
      createdAt: now
    });
  });

  flashcardsChanged.emit();
  timelineChanged.emit();
  return card;
}

export async function getFlashcard(id: string): Promise<Flashcard | undefined> {
  const card = await db.flashcards.get(id);
  return card && card.deletedAt === undefined ? card : undefined;
}

export async function updateFlashcard(
  id: string,
  patch: Partial<Pick<Flashcard, 'front' | 'back' | 'spaceId' | 'knowledgePointId' | 'tags'>>
): Promise<Flashcard | undefined> {
  const updated = await db.transaction('rw', db.flashcards, async () => {
    const existing = await db.flashcards.get(id);
    if (!existing || existing.deletedAt !== undefined) return undefined;
    const next: Flashcard = {
      ...existing,
      ...(patch.front !== undefined ? { front: patch.front.trim() || existing.front } : {}),
      ...(patch.back !== undefined ? { back: patch.back.trim() || existing.back } : {}),
      ...(patch.spaceId !== undefined ? { spaceId: patch.spaceId || undefined } : {}),
      ...(patch.knowledgePointId !== undefined ? { knowledgePointId: patch.knowledgePointId || undefined } : {}),
      ...(patch.tags !== undefined ? { tags: sanitizeTags(patch.tags) } : {}),
      updatedAt: Date.now()
    };
    await db.flashcards.put(next);
    return next;
  });
  if (updated) flashcardsChanged.emit();
  return updated;
}

export async function listFlashcards(filter: ListFlashcardsFilter = {}): Promise<Flashcard[]> {
  let cards: Flashcard[];
  if (filter.spaceId) {
    cards = await db.flashcards.where('spaceId').equals(filter.spaceId).toArray();
  } else if (filter.articleId) {
    cards = await db.flashcards.where('articleId').equals(filter.articleId).toArray();
  } else if (filter.knowledgePointId) {
    cards = await db.flashcards.where('knowledgePointId').equals(filter.knowledgePointId).toArray();
  } else {
    cards = await db.flashcards.toArray();
  }

  return cards
    .filter((card) => {
      if (!filter.includeDeleted && card.deletedAt !== undefined) return false;
      if (filter.spaceId && card.spaceId !== filter.spaceId) return false;
      if (filter.articleId && card.articleId !== filter.articleId) return false;
      if (filter.sourceType && card.sourceType !== filter.sourceType) return false;
      if (filter.knowledgePointId && card.knowledgePointId !== filter.knowledgePointId) return false;
      return true;
    })
    .sort((a, b) => b.createdAt - a.createdAt);
}

export async function dueFlashcards(
  now = Date.now(),
  filter: DueFlashcardsFilter = {}
): Promise<Flashcard[]> {
  const due = await db.flashcards.where('srs.due').belowOrEqual(now).toArray();
  return due
    .filter((card) => {
      if (card.deletedAt !== undefined) return false;
      if (filter.spaceId && card.spaceId !== filter.spaceId) return false;
      if (filter.articleId && card.articleId !== filter.articleId) return false;
      return true;
    })
    .sort((a, b) => a.srs.due - b.srs.due);
}

export async function dueFlashcardCount(
  now = Date.now(),
  filter: DueFlashcardsFilter = {}
): Promise<number> {
  return (await dueFlashcards(now, filter)).length;
}

export function previewFlashcardIntervals(card: Flashcard, now = Date.now()): Record<Rating, string> {
  const preview = scheduler.repeat(cardFromSrs(card.srs), now);
  const interval = (rating: Rating) => formatInterval(preview[rating].card.due.getTime() - now);
  return { 1: interval(1), 2: interval(2), 3: interval(3), 4: interval(4) };
}

export async function reviewFlashcard(
  id: string,
  rating: Rating,
  now = Date.now()
): Promise<Flashcard> {
  let knowledgeUpdated = false;

  const updated = await db.transaction(
    'rw',
    [db.flashcards, db.knowledgePoints, db.timelineEvents],
    async () => {
      const existing = await db.flashcards.get(id);
      if (!existing || existing.deletedAt !== undefined) {
        throw new Error(`找不到闪卡 “${id}”`);
      }

      const nextSrs = srsFromCard(scheduler.next(cardFromSrs(existing.srs), now, rating).card);
      const nextCard: Flashcard = {
        ...existing,
        srs: nextSrs,
        updatedAt: now
      };
      await db.flashcards.put(nextCard);

      if (existing.knowledgePointId) {
        const kp = await db.knowledgePoints.get(existing.knowledgePointId);
        if (kp && kp.deletedAt === undefined) {
          const attemptCount = kp.attemptCount + 1;
          const correctCount = kp.correctCount + (rating >= 3 ? 1 : 0);
          const linkedCards = (
            await db.flashcards.where('knowledgePointId').equals(existing.knowledgePointId).toArray()
          ).filter((c) => c.deletedAt === undefined);
          const masteryScore = computeKnowledgeMastery(
            attemptCount,
            correctCount,
            linkedCards,
            kp.masteryScore
          );
          await db.knowledgePoints.put({
            ...kp,
            attemptCount,
            correctCount,
            masteryScore,
            updatedAt: now
          });
          knowledgeUpdated = true;
        }
      }

      await db.timelineEvents.add({
        id: crypto.randomUUID(),
        type: 'flashcard_reviewed',
        title: `复习闪卡：${existing.front.slice(0, 48)}`,
        ...(existing.spaceId ? { spaceId: existing.spaceId } : {}),
        ...(existing.articleId ? { articleId: existing.articleId } : {}),
        entityId: existing.id,
        meta: { rating, reps: nextSrs.reps },
        createdAt: now
      });

      return nextCard;
    }
  );

  flashcardsChanged.emit();
  timelineChanged.emit();
  reviewCompleted.emit();
  if (knowledgeUpdated) knowledgeChanged.emit();
  return updated;
}

export async function deleteFlashcard(id: string): Promise<void> {
  const now = Date.now();
  const removed = await db.transaction('rw', db.flashcards, db.trashItems, async () => {
    const existing = await db.flashcards.get(id);
    if (!existing || existing.deletedAt !== undefined) return false;
    await db.flashcards.update(id, { deletedAt: now, updatedAt: now });
    await db.trashItems.put({
      id: `flashcard:${id}`,
      entityType: 'flashcard',
      entityId: id,
      title: existing.front.slice(0, 80),
      ...(existing.spaceId ? { spaceId: existing.spaceId } : {}),
      snapshot: existing,
      deletedAt: now,
      expiresAt: now + TRASH_TTL_MS
    });
    return true;
  });

  if (removed) {
    flashcardsChanged.emit();
    trashChanged.emit();
  }
}
