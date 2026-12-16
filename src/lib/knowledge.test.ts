import { afterEach, describe, expect, it, vi } from 'vitest';
import { db } from './db';
import {
  computeKnowledgeMastery,
  createKnowledgePoint,
  deleteKnowledgePoint,
  getSpaceWeakPoints,
  listKnowledgePoints,
  onKnowledgeChanged,
  recalculateSpaceMastery,
  recordKnowledgeAttempt,
  updateKnowledgePoint
} from './knowledge';
import type { Flashcard } from './types';

function makeFlashcard(overrides: Partial<Flashcard> = {}): Flashcard {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    front: '什么是贝叶斯定理？',
    back: 'P(A|B) = P(B|A)P(A)/P(B)',
    spaceId: 'sp-math',
    sourceType: 'manual',
    createdAt: now,
    updatedAt: now,
    srs: {
      due: now,
      stability: 20,
      difficulty: 4,
      elapsedDays: 5,
      scheduledDays: 14,
      reps: 6,
      lapses: 0,
      state: 2
    },
    ...overrides
  };
}

afterEach(async () => {
  vi.restoreAllMocks();
  await db.delete({ disableAutoOpen: false });
});

describe('knowledge graph & mastery (C3)', () => {
  it('supports hierarchical knowledge points CRUD and soft-delete to trash', async () => {
    const listener = vi.fn();
    const unsub = onKnowledgeChanged(listener);

    const root = await createKnowledgePoint({
      spaceId: 'sp-1',
      name: '概率论基础',
      description: '随机变量与分布'
    });
    expect(root.level).toBe(1);
    expect(root.masteryScore).toBe(0);

    const child = await createKnowledgePoint({
      spaceId: 'sp-1',
      parentId: root.id,
      name: '条件概率与贝叶斯定理'
    });
    expect(child.level).toBe(2);
    expect(child.parentId).toBe(root.id);

    await expect(updateKnowledgePoint(child.id, { parentId: child.id })).rejects.toThrow(/自身/);

    const updated = await updateKnowledgePoint(child.id, { description: '核心考点', masteryScore: 40 });
    expect(updated?.masteryScore).toBe(40);

    expect(await listKnowledgePoints('sp-1')).toHaveLength(2);
    expect(await deleteKnowledgePoint(child.id)).toBe(true);
    expect(await listKnowledgePoints('sp-1')).toHaveLength(1);

    const trash = await db.trashItems.get(`knowledge_point:${child.id}`);
    expect(trash?.entityType).toBe('knowledge_point');
    expect(trash?.spaceId).toBe('sp-1');
    expect(listener).toHaveBeenCalled();

    unsub();
  });

  it('smooths mastery with sample confidence so 1 correct answer never reaches 100', async () => {
    const kp = await createKnowledgePoint({ spaceId: 'sp-1', name: '特征值分解' });

    const afterOne = await recordKnowledgeAttempt(kp.id, true);
    expect(afterOne!.masteryScore).toBeGreaterThan(40);
    expect(afterOne!.masteryScore).toBeLessThan(70);

    // Multiple consecutive correct answers steadily push mastery upward toward 90+
    let latest = afterOne!;
    for (let i = 0; i < 12; i++) {
      latest = (await recordKnowledgeAttempt(kp.id, true))!;
    }
    expect(latest.masteryScore).toBeGreaterThanOrEqual(85);
    expect(latest.masteryScore).toBeLessThanOrEqual(100);

    // Wrong answer reduces mastery
    const afterMiss = (await recordKnowledgeAttempt(kp.id, false, 2))!;
    expect(afterMiss.masteryScore).toBeLessThan(latest.masteryScore);

    const events = await db.timelineEvents.toArray();
    expect(events.some((e) => e.type === 'knowledge_updated' && e.meta?.kind === 'mastery_change')).toBe(true);
  });

  it('incorporates linked FSRS flashcard stability & reps into recalculateSpaceMastery and ranks weak points', async () => {
    const kpStrong = await createKnowledgePoint({ spaceId: 'sp-math', name: '矩阵乘法' });
    const kpWeak = await createKnowledgePoint({ spaceId: 'sp-math', name: '奇异值分解' });
    const kpFlashOnly = await createKnowledgePoint({ spaceId: 'sp-math', name: '贝叶斯公式' });

    for (let i = 0; i < 10; i++) await recordKnowledgeAttempt(kpStrong.id, true);
    await recordKnowledgeAttempt(kpWeak.id, false);
    await recordKnowledgeAttempt(kpWeak.id, false);

    // Strong FSRS card boosts kpFlashOnly mastery even without quiz attempts
    await db.flashcards.add(makeFlashcard({ knowledgePointId: kpFlashOnly.id }));

    const summary = await recalculateSpaceMastery('sp-math');
    expect(summary.totalCount).toBe(3);
    expect(summary.overallMastery).toBeGreaterThan(0);
    expect(summary.overallMastery).toBeLessThanOrEqual(100);

    const flashDetail = summary.points.find((p) => p.id === kpFlashOnly.id)!;
    expect(flashDetail.flashcardCount).toBe(1);
    expect(flashDetail.masteryScore).toBeGreaterThanOrEqual(60);

    const weak = await getSpaceWeakPoints('sp-math', 2);
    expect(weak[0].id).toBe(kpWeak.id);
    expect(weak.some((w) => w.id === kpStrong.id)).toBe(false);

    // Pure function sanity check: high stability card beats brand-new card
    const newCard = makeFlashcard({ srs: { due: Date.now(), stability: 0, difficulty: 0, elapsedDays: 0, scheduledDays: 0, reps: 0, lapses: 0, state: 0 } });
    const matureCard = makeFlashcard();
    expect(computeKnowledgeMastery(0, 0, [matureCard])).toBeGreaterThan(
      computeKnowledgeMastery(0, 0, [newCard])
    );
  });

  it('prevents multi-hop parent cycles and preserves counts under concurrent recordKnowledgeAttempt calls', async () => {
    const a = await createKnowledgePoint({ spaceId: 'sp-cycle', name: '节点 A' });
    const b = await createKnowledgePoint({ spaceId: 'sp-cycle', parentId: a.id, name: '节点 B' });
    const c = await createKnowledgePoint({ spaceId: 'sp-cycle', parentId: b.id, name: '节点 C' });

    await expect(updateKnowledgePoint(a.id, { parentId: b.id })).rejects.toThrow(/循环/);
    await expect(updateKnowledgePoint(a.id, { parentId: c.id })).rejects.toThrow(/循环/);

    // Concurrent attempts on the same knowledge point must not lose any updates
    await Promise.all([
      recordKnowledgeAttempt(a.id, true, 1),
      recordKnowledgeAttempt(a.id, false, 1),
      recordKnowledgeAttempt(a.id, true, 1),
      recordKnowledgeAttempt(a.id, true, 1),
      recordKnowledgeAttempt(a.id, false, 1)
    ]);

    const finalA = await db.knowledgePoints.get(a.id);
    expect(finalA?.attemptCount).toBe(5);
    expect(finalA?.correctCount).toBe(3);
  });
});
