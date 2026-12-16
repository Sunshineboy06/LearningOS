import { beforeEach, describe, expect, it, vi } from 'vitest';
import { onArticlesChanged } from './articles';
import { db } from './db';
import {
  emptyTrash,
  getTrashStats,
  listTrashItems,
  moveToTrash,
  onTrashChanged,
  purgeExpiredTrash,
  purgeTrashItem,
  restoreTrashItem
} from './trash';

beforeEach(async () => {
  await Promise.all([
    db.trashItems.clear(),
    db.articleSummaries.clear(),
    db.articles.clear(),
    db.materialBlobs.clear(),
    db.materialPages.clear(),
    db.bilingualTranslations.clear(),
    db.captures.clear(),
    db.spaces.clear(),
    db.flashcards.clear(),
    db.knowledgePoints.clear(),
    db.memories.clear()
  ]);
});

describe('trash bin (G3)', () => {
  it('moves an article snapshot to trash preserving its blob, restores full pages/blocks, and purges blob on permanent delete', async () => {
    const spy = vi.fn();
    const unsub = onTrashChanged(spy);
    const now = Date.now();

    await db.articleSummaries.put({
      id: 'art-1',
      title: 'Attention Is All You Need',
      kind: 'pdf',
      wordCount: 300,
      progress: 0.2,
      pageCount: 2,
      hasBlob: true,
      createdAt: now,
      updatedAt: now
    });
    await db.articles.put({
      id: 'art-1',
      blocks: [{ type: 'p', text: 'Self-attention mechanism.' }]
    });
    await db.materialPages.bulkPut([
      { articleId: 'art-1', page: 1, text: 'Page 1 abstract' },
      { articleId: 'art-1', page: 2, text: 'Page 2 architecture' }
    ]);
    await db.materialBlobs.put({
      articleId: 'art-1',
      mimeType: 'application/pdf',
      data: new Uint8Array([1, 2, 3, 4]).buffer,
      size: 4,
      updatedAt: now
    });
    await db.captures.put({
      id: 'cap-1',
      articleId: 'art-1',
      articleTitle: 'Attention Is All You Need',
      text: 'Self-attention',
      note: '核心机制',
      createdAt: now
    });

    const trashed = await moveToTrash({ entityType: 'article', entityId: 'art-1' });
    expect(trashed.title).toBe('Attention Is All You Need');
    expect(await db.articleSummaries.get('art-1')).toBeUndefined();
    expect(await db.articles.get('art-1')).toBeUndefined();
    expect(await db.materialPages.where('articleId').equals('art-1').count()).toBe(0);
    // Blob stays intact while in trash!
    expect(await db.materialBlobs.get('art-1')).toBeDefined();

    // Restore from snapshot puts summary, blocks and pages back.
    expect(await restoreTrashItem(trashed.id)).toBe(true);
    expect((await db.articleSummaries.get('art-1'))?.title).toBe('Attention Is All You Need');
    expect((await db.articles.get('art-1'))?.blocks).toHaveLength(1);
    expect(await db.materialPages.where('articleId').equals('art-1').count()).toBe(2);
    expect(await listTrashItems()).toHaveLength(0);

    // Move to trash again, then permanently purge -> blob and captures are deleted.
    const trashedAgain = await moveToTrash({ entityType: 'article', entityId: 'art-1' });
    expect(await purgeTrashItem(trashedAgain.id)).toBe(true);
    expect(await db.materialBlobs.get('art-1')).toBeUndefined();
    expect(await db.captures.get('cap-1')).toBeUndefined();
    expect(spy).toHaveBeenCalled();
    unsub();
  });

  it('soft-deletes and restores space/flashcard entities, tracks stats, purges expired items and empties trash', async () => {
    const dayMs = 24 * 60 * 60 * 1000;
    const now = new Date(2026, 4, 20, 12, 0, 0).getTime();

    await db.spaces.put({
      id: 'sp-1',
      name: '高等数学',
      category: 'math',
      description: '',
      status: 'active',
      isFavorite: false,
      createdAt: now,
      updatedAt: now
    });
    await db.flashcards.put({
      id: 'fc-1',
      front: '导数定义',
      back: '极限商',
      spaceId: 'sp-1',
      sourceType: 'manual',
      createdAt: now,
      updatedAt: now,
      srs: { due: now, stability: 1, difficulty: 5, elapsedDays: 0, scheduledDays: 1, reps: 0, lapses: 0, state: 0 }
    });
    await db.knowledgePoints.put({
      id: 'kp-old',
      spaceId: 'sp-1',
      name: '旧知识点',
      description: '',
      level: 1,
      masteryScore: 50,
      attemptCount: 0,
      correctCount: 0,
      createdAt: now - 40 * dayMs,
      updatedAt: now - 40 * dayMs
    });

    const tSpace = await moveToTrash({ entityType: 'space', entityId: 'sp-1', deletedAt: now });
    await moveToTrash({ entityType: 'flashcard', entityId: 'fc-1', deletedAt: now });
    // Deleted 31 days ago with 30d retention -> already expired at `now`.
    await moveToTrash({ entityType: 'knowledge_point', entityId: 'kp-old', deletedAt: now - 31 * dayMs, retentionDays: 30 });

    expect((await db.spaces.get('sp-1'))?.deletedAt).toBe(now);
    const stats = await getTrashStats(now);
    expect(stats.total).toBe(3);
    expect(stats.expiringSoon).toBe(1);
    expect(stats.byType).toEqual({ space: 1, flashcard: 1, knowledge_point: 1 });

    // Restore space clears deletedAt.
    expect(await restoreTrashItem(tSpace.id)).toBe(true);
    expect((await db.spaces.get('sp-1'))?.deletedAt).toBeUndefined();

    // Purge expired deletes kp-old permanently.
    const expiredCount = await purgeExpiredTrash(now);
    expect(expiredCount).toBe(1);
    expect(await db.knowledgePoints.get('kp-old')).toBeUndefined();

    // Empty remaining trash deletes fc-1 permanently.
    const emptied = await emptyTrash();
    expect(emptied).toBe(1);
    expect(await db.flashcards.get('fc-1')).toBeUndefined();
    expect(await listTrashItems()).toHaveLength(0);
  });

  it('restores spaces.ts wrapped snapshot with detachedArticleIds, emits articlesChanged and blocks locked memories', async () => {
    const now = Date.now();
    const articleSignal = vi.fn();
    const unsubArticles = onArticlesChanged(articleSignal);

    // Article detached when space was soft-deleted by spaces.ts
    await db.articleSummaries.put({
      id: 'art-detached',
      title: '被解绑的讲义',
      kind: 'pdf',
      wordCount: 400,
      progress: 0.3,
      createdAt: now,
      updatedAt: now
    });

    // Simulate spaces.ts trash item even after spaces row was removed
    await db.trashItems.put({
      id: 'space:sp-wrapped',
      entityType: 'space',
      entityId: 'sp-wrapped',
      title: '离散数学',
      spaceId: 'sp-wrapped',
      snapshot: {
        space: {
          id: 'sp-wrapped',
          name: '离散数学',
          category: 'math',
          description: '图论与逻辑',
          status: 'active',
          isFavorite: false,
          createdAt: now - 1000,
          updatedAt: now - 1000
        },
        detachedArticleIds: ['art-detached']
      },
      deletedAt: now,
      expiresAt: now + 30 * 24 * 60 * 60 * 1000
    });

    expect(await restoreTrashItem('space:sp-wrapped')).toBe(true);
    const restoredSpace = await db.spaces.get('sp-wrapped');
    expect(restoredSpace?.name).toBe('离散数学');
    expect(restoredSpace?.status).toBe('active');
    expect(restoredSpace?.deletedAt).toBeUndefined();
    expect((await db.articleSummaries.get('art-detached'))?.spaceId).toBe('sp-wrapped');
    expect(articleSignal).toHaveBeenCalled();

    // Locked memory must be rejected by moveToTrash
    await db.memories.put({
      id: 'mem-locked',
      spaceId: 'sp-wrapped',
      category: 'preference',
      content: '优先给出证明直觉',
      sourceType: 'manual',
      confidence: 1,
      status: 'confirmed',
      tags: ['locked'],
      createdAt: now,
      updatedAt: now
    });
    await expect(moveToTrash({ entityType: 'memory', entityId: 'mem-locked' })).rejects.toThrow('已锁定');
    expect((await db.memories.get('mem-locked'))?.deletedAt).toBeUndefined();

    unsubArticles();
  });
});
