import { db } from './db';
import { capturesChanged, timelineChanged } from './events';
import { createFlashcard, updateFlashcard } from './flashcards';
import type { ReadingCapture } from './types';

const DEFAULT_CAPTURE_CARD_DELAY_MS = 24 * 60 * 60 * 1000;

export const onCapturesChanged = capturesChanged.subscribe;

export interface CreateCaptureInput {
  articleId: string;
  articleTitle: string;
  spaceId?: string;
  page?: number;
  blockIndex?: number;
  text: string;
  note?: string;
  knowledgePointId?: string;
  /** Defaults to true: automatically creates a linked FSRS flashcard. */
  createFlashcard?: boolean;
  /** Initial delay (ms) before the generated flashcard is due; defaults to 24 hours. Pass 0 for immediate review. */
  flashcardInitialDelayMs?: number;
}

export interface ListCapturesFilter {
  articleId?: string;
  spaceId?: string;
  knowledgePointId?: string;
}

function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

function defaultCardBack(articleTitle: string, page?: number): string {
  return page !== undefined
    ? `摘自《${articleTitle}》第 ${page} 页`
    : `摘自《${articleTitle}》`;
}

export async function createCapture(input: CreateCaptureInput): Promise<ReadingCapture> {
  const text = input.text.replace(/\s+/g, ' ').trim();
  if (!text) {
    throw new Error('摘录原文不能为空');
  }
  const note = (input.note ?? '').trim();
  const normalized = normalizeText(text);
  const now = Date.now();

  // Deduplicate by articleId + normalized source text.
  const existingForArticle = await db.captures.where('articleId').equals(input.articleId).toArray();
  const duplicate = existingForArticle.find((item) => normalizeText(item.text) === normalized);
  if (duplicate) {
    const nextNote = note || duplicate.note;
    const nextKp = input.knowledgePointId ?? duplicate.knowledgePointId;
    if (nextNote !== duplicate.note || nextKp !== duplicate.knowledgePointId) {
      const merged: ReadingCapture = {
        ...duplicate,
        note: nextNote,
        ...(nextKp ? { knowledgePointId: nextKp } : {}),
        updatedAt: now
      };
      await db.captures.put(merged);
      if (merged.flashcardId) {
        await updateFlashcard(merged.flashcardId, {
          back: nextNote || defaultCardBack(merged.articleTitle, merged.page),
          knowledgePointId: nextKp
        });
      }
      capturesChanged.emit();
      return merged;
    }
    return duplicate;
  }

  const captureId = crypto.randomUUID();
  let flashcardId: string | undefined;

  if (input.createFlashcard !== false) {
    const card = await createFlashcard({
      front: text,
      back: note || defaultCardBack(input.articleTitle, input.page),
      spaceId: input.spaceId,
      articleId: input.articleId,
      articleTitle: input.articleTitle,
      page: input.page,
      sourceType: 'capture',
      sourceId: captureId,
      knowledgePointId: input.knowledgePointId,
      initialDelayMs: input.flashcardInitialDelayMs ?? DEFAULT_CAPTURE_CARD_DELAY_MS,
      now
    });
    flashcardId = card.id;
  }

  const capture: ReadingCapture = {
    id: captureId,
    articleId: input.articleId,
    articleTitle: input.articleTitle,
    ...(input.spaceId ? { spaceId: input.spaceId } : {}),
    ...(input.page !== undefined ? { page: input.page } : {}),
    ...(input.blockIndex !== undefined ? { blockIndex: input.blockIndex } : {}),
    text,
    note,
    ...(input.knowledgePointId ? { knowledgePointId: input.knowledgePointId } : {}),
    ...(flashcardId ? { flashcardId } : {}),
    createdAt: now,
    updatedAt: now
  };

  await db.transaction('rw', db.captures, db.timelineEvents, async () => {
    await db.captures.add(capture);
    await db.timelineEvents.add({
      id: crypto.randomUUID(),
      type: 'capture_created',
      title: `摘录笔记：${text.slice(0, 48)}`,
      ...(note ? { detail: note.slice(0, 120) } : {}),
      ...(capture.spaceId ? { spaceId: capture.spaceId } : {}),
      articleId: capture.articleId,
      entityId: capture.id,
      ...(capture.page !== undefined ? { meta: { page: capture.page } } : {}),
      createdAt: now
    });
  });

  capturesChanged.emit();
  timelineChanged.emit();
  return capture;
}

export async function listCaptures(filter: ListCapturesFilter = {}): Promise<ReadingCapture[]> {
  let items: ReadingCapture[];
  if (filter.articleId) {
    items = await db.captures.where('articleId').equals(filter.articleId).toArray();
  } else if (filter.spaceId) {
    items = await db.captures.where('spaceId').equals(filter.spaceId).toArray();
  } else if (filter.knowledgePointId) {
    items = await db.captures.where('knowledgePointId').equals(filter.knowledgePointId).toArray();
  } else {
    items = await db.captures.toArray();
  }

  return items
    .filter((item) => {
      if (filter.articleId && item.articleId !== filter.articleId) return false;
      if (filter.spaceId && item.spaceId !== filter.spaceId) return false;
      if (filter.knowledgePointId && item.knowledgePointId !== filter.knowledgePointId) return false;
      return true;
    })
    .sort((a, b) => b.createdAt - a.createdAt);
}

export async function updateCapture(
  id: string,
  patch: Partial<Pick<ReadingCapture, 'note' | 'knowledgePointId'>>
): Promise<ReadingCapture | undefined> {
  const existing = await db.captures.get(id);
  if (!existing) return undefined;
  const next: ReadingCapture = {
    ...existing,
    ...(patch.note !== undefined ? { note: patch.note.trim() } : {}),
    ...(patch.knowledgePointId !== undefined ? { knowledgePointId: patch.knowledgePointId || undefined } : {}),
    updatedAt: Date.now()
  };
  await db.captures.put(next);
  if (next.flashcardId && (patch.note !== undefined || patch.knowledgePointId !== undefined)) {
    await updateFlashcard(next.flashcardId, {
      ...(patch.note !== undefined ? { back: next.note || defaultCardBack(next.articleTitle, next.page) } : {}),
      ...(patch.knowledgePointId !== undefined ? { knowledgePointId: next.knowledgePointId } : {})
    });
  }
  capturesChanged.emit();
  return next;
}

export async function deleteCapture(id: string): Promise<void> {
  const count = await db.captures.where('id').equals(id).delete();
  if (count > 0) capturesChanged.emit();
}
