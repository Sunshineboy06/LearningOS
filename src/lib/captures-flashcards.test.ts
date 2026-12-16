import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from './db';
import {
  createCapture,
  deleteCapture,
  listCaptures,
  onCapturesChanged,
  updateCapture
} from './captures';
import {
  createFlashcard,
  deleteFlashcard,
  dueFlashcardCount,
  dueFlashcards,
  getFlashcard,
  listFlashcards,
  onFlashcardsChanged,
  previewFlashcardIntervals,
  reviewFlashcard,
  updateFlashcard
} from './flashcards';
import { knowledgeChanged, reviewCompleted, timelineChanged, trashChanged } from './events';
import { computeKnowledgeMastery, recalculateSpaceMastery } from './knowledge';

beforeEach(async () => {
  await db.open();
});

afterEach(async () => {
  await Promise.all([
    db.captures.clear(),
    db.flashcards.clear(),
    db.knowledgePoints.clear(),
    db.timelineEvents.clear(),
    db.trashItems.clear()
  ]);
});

describe('captures (R6)', () => {
  it('creates a capture, auto-generates a linked FSRS flashcard, records timeline, and deduplicates by normalized text', async () => {
    const captureListener = vi.fn();
    const cardListener = vi.fn();
    const timelineListener = vi.fn();
    const u1 = onCapturesChanged(captureListener);
    const u2 = onFlashcardsChanged(cardListener);
    const u3 = timelineChanged.subscribe(timelineListener);

    try {
      const first = await createCapture({
        articleId: 'art-1',
        articleTitle: 'Memory Systems',
        spaceId: 'space-bio',
        page: 3,
        blockIndex: 5,
        text: '  Retrieval   practice improves long-term retention.  ',
        note: '提取练习强化长期记忆'
      });

      expect(first.text).toBe('Retrieval practice improves long-term retention.');
      expect(first.flashcardId).toBeTruthy();
      expect(captureListener).toHaveBeenCalledTimes(1);
      expect(cardListener).toHaveBeenCalledTimes(1);
      expect(timelineListener).toHaveBeenCalled();

      const linkedCard = await getFlashcard(first.flashcardId!);
      expect(linkedCard).toBeDefined();
      expect(linkedCard?.front).toBe(first.text);
      expect(linkedCard?.back).toBe('提取练习强化长期记忆');
      expect(linkedCard?.sourceType).toBe('capture');
      expect(linkedCard?.sourceId).toBe(first.id);
      // Default capture card becomes due after 24h
      expect(linkedCard!.srs.due).toBeGreaterThanOrEqual(first.createdAt + 24 * 60 * 60 * 1000 - 1000);

      // Deduplication: same articleId + normalized text returns existing id and updates note
      const dup = await createCapture({
        articleId: 'art-1',
        articleTitle: 'Memory Systems',
        text: 'retrieval practice   improves LONG-TERM retention.',
        note: '补充：主动回想效果优于重读'
      });
      expect(dup.id).toBe(first.id);
      expect(dup.note).toBe('补充：主动回想效果优于重读');
      expect(await listCaptures({ articleId: 'art-1' })).toHaveLength(1);
      expect((await getFlashcard(first.flashcardId!))?.back).toBe('补充：主动回想效果优于重读');

      // Same text in a different article is NOT deduplicated
      const otherArt = await createCapture({
        articleId: 'art-2',
        articleTitle: 'Another Paper',
        text: 'Retrieval practice improves long-term retention.',
        createFlashcard: false
      });
      expect(otherArt.id).not.toBe(first.id);
      expect(otherArt.flashcardId).toBeUndefined();
      expect(await listCaptures()).toHaveLength(2);

      // Update & delete
      const edited = await updateCapture(first.id, { note: '最终笔记' });
      expect(edited?.note).toBe('最终笔记');
      expect((await getFlashcard(first.flashcardId!))?.back).toBe('最终笔记');

      await deleteCapture(otherArt.id);
      expect(await listCaptures()).toHaveLength(1);

      const events = await db.timelineEvents.where('type').equals('capture_created').toArray();
      expect(events).toHaveLength(2);
    } finally {
      u1();
      u2();
      u3();
    }
  });
});

describe('flashcards (R6 FSRS)', () => {
  it('supports CRUD, Chinese interval preview, FSRS review progression, knowledge mastery sync, and soft delete into trash', async () => {
    const now = 1_700_000_000_000;
    await db.knowledgePoints.add({
      id: 'kp-1',
      spaceId: 'space-math',
      name: 'Bayes Theorem',
      description: 'Conditional probability update rule',
      level: 1,
      masteryScore: 0,
      attemptCount: 0,
      correctCount: 0,
      createdAt: now,
      updatedAt: now
    });

    const kpListener = vi.fn();
    const reviewListener = vi.fn();
    const trashListener = vi.fn();
    const u1 = knowledgeChanged.subscribe(kpListener);
    const u2 = reviewCompleted.subscribe(reviewListener);
    const u3 = trashChanged.subscribe(trashListener);

    try {
      const card = await createFlashcard({
        front: 'State Bayes theorem',
        back: 'P(A|B) = P(B|A)P(A) / P(B)',
        spaceId: 'space-math',
        knowledgePointId: 'kp-1',
        sourceType: 'manual',
        tags: ['probability', 'probability', 'core'],
        now
      });

      expect(card.tags).toEqual(['probability', 'core']);
      expect(await dueFlashcardCount(now, { spaceId: 'space-math' })).toBe(1);
      expect((await dueFlashcards(now)).map((c) => c.id)).toEqual([card.id]);

      const intervals = previewFlashcardIntervals(card, now);
      expect(intervals).toMatchObject({
        1: '1 分钟',
        2: '6 分钟',
        3: '10 分钟',
        4: expect.stringMatching(/^\d+ (天|周)$/)
      });

      // Review with Good (3)
      const reviewed = await reviewFlashcard(card.id, 3, now);
      expect(reviewed.srs.reps).toBe(1);
      expect(reviewed.srs.due).toBeGreaterThan(now);
      expect(await dueFlashcardCount(now)).toBe(0);
      expect(await dueFlashcardCount(reviewed.srs.due)).toBe(1);
      expect(reviewListener).toHaveBeenCalledTimes(1);
      expect(kpListener).toHaveBeenCalledTimes(1);

      const kpAfter = await db.knowledgePoints.get('kp-1');
      expect(kpAfter?.attemptCount).toBe(1);
      expect(kpAfter?.correctCount).toBe(1);
      expect(kpAfter!.masteryScore).toBe(computeKnowledgeMastery(1, 1, [reviewed], 0));
      expect(kpAfter!.masteryScore).toBeGreaterThan(0);
      expect(kpAfter!.masteryScore).toBeLessThan(100);

      // Re-calculating space mastery via knowledge.ts must stay 100% consistent (no sudden drop).
      const summary = await recalculateSpaceMastery('space-math');
      expect(summary.points[0].masteryScore).toBe(kpAfter!.masteryScore);

      // Update flashcard content
      const patched = await updateFlashcard(card.id, { front: 'What is Bayes rule?' });
      expect(patched?.front).toBe('What is Bayes rule?');

      // Soft delete moves to trashItems and hides from active lists
      await deleteFlashcard(card.id);
      expect(await getFlashcard(card.id)).toBeUndefined();
      expect(await listFlashcards()).toEqual([]);
      expect(await listFlashcards({ includeDeleted: true })).toHaveLength(1);
      expect(trashListener).toHaveBeenCalledTimes(1);

      const trashEntry = await db.trashItems.get(`flashcard:${card.id}`);
      expect(trashEntry).toMatchObject({
        entityType: 'flashcard',
        entityId: card.id,
        spaceId: 'space-math'
      });
      expect(trashEntry!.expiresAt).toBeGreaterThan(trashEntry!.deletedAt);
    } finally {
      u1();
      u2();
      u3();
    }
  });
});
