import { afterEach, describe, expect, it, vi } from 'vitest';
import { db } from './db';
import { createKnowledgePoint } from './knowledge';
import {
  archiveSpace,
  createSpace,
  deleteSpace,
  getSpace,
  getSpaceStats,
  listSpaces,
  onSpacesChanged,
  restoreSpace,
  toggleSpaceFavorite,
  updateSpace
} from './spaces';

afterEach(async () => {
  vi.restoreAllMocks();
  await db.delete({ disableAutoOpen: false });
});

describe('study spaces (R8)', () => {
  it('creates, updates, favorites, archives, soft-deletes, and restores spaces', async () => {
    const listener = vi.fn();
    const unsub = onSpacesChanged(listener);

    const s1 = await createSpace({
      name: '线性代数',
      category: 'math',
      description: '考研数学一',
      targetScore: 135,
      examDate: '2026-12-20'
    });
    const s2 = await createSpace({ name: '操作系统', category: 'programming' });

    const events = await db.timelineEvents.toArray();
    expect(events.some((e) => e.type === 'space_created' && e.spaceId === s1.id)).toBe(true);

    await toggleSpaceFavorite(s1.id);
    const ordered = await listSpaces();
    expect(ordered[0].id).toBe(s1.id);
    expect(ordered[0].isFavorite).toBe(true);

    await updateSpace(s2.id, { description: '进程与内存管理', targetScore: 95 });
    expect((await getSpace(s2.id))?.targetScore).toBe(95);

    // Course notes (teacher instructions) round-trip and can be cleared.
    const noted = await createSpace({ name: '编译原理', notes: '  周三交实验报告  ' });
    expect(noted.notes).toBe('周三交实验报告');
    const updatedNotes = await updateSpace(noted.id, { notes: '期末不考第 7 章' });
    expect(updatedNotes?.notes).toBe('期末不考第 7 章');
    const clearedNotes = await updateSpace(noted.id, { notes: '   ' });
    expect(clearedNotes?.notes).toBeUndefined();

    await archiveSpace(s2.id);
    expect((await listSpaces()).map((s) => s.id)).toContain(s1.id);
    expect((await listSpaces()).map((s) => s.id)).not.toContain(s2.id);
    expect((await listSpaces({ includeArchived: true })).map((s) => s.id)).toContain(s2.id);

    await restoreSpace(s2.id);
    expect((await listSpaces()).map((s) => s.id)).toContain(s2.id);

    // Attach material, delete with detachMaterials=true, then restore and verify re-attachment
    const now = Date.now();
    await db.articleSummaries.add({
      id: 'art-1',
      title: '特征值讲义',
      kind: 'pdf',
      wordCount: 500,
      createdAt: now,
      updatedAt: now,
      progress: 0.4,
      spaceId: s1.id,
      studyStatus: 'in_progress'
    });

    expect(await deleteSpace(s1.id, { detachMaterials: true })).toBe(true);
    expect(await getSpace(s1.id)).toBeUndefined();
    expect((await db.articleSummaries.get('art-1'))?.spaceId).toBeUndefined();

    const trash = await db.trashItems.get(`space:${s1.id}`);
    expect(trash?.entityType).toBe('space');

    const restored = await restoreSpace(s1.id);
    expect(restored?.status).toBe('active');
    expect(restored?.deletedAt).toBeUndefined();
    expect((await db.articleSummaries.get('art-1'))?.spaceId).toBe(s1.id);
    expect(await db.trashItems.get(`space:${s1.id}`)).toBeUndefined();
    expect(listener).toHaveBeenCalled();

    unsub();
  });

  it('keeps the last reading position separate from manual course status', async () => {
    const space = await createSpace({ name: '课程状态' });
    await db.articleSummaries.add({
      id: 'last-page', title: '一页讲义', kind: 'text', wordCount: 20, createdAt: 1, updatedAt: 1,
      progress: 1, spaceId: space.id
    });
    expect(await getSpaceStats(space.id)).toMatchObject({
      materialsTotal: 1, materialsCompleted: 0, materialsInProgress: 0
    });
    await db.articleSummaries.update('last-page', { studyStatus: 'completed' });
    expect((await getSpaceStats(space.id)).materialsCompleted).toBe(1);
  });

  it('aggregates space stats accurately while ignoring soft-deleted items', async () => {
    const space = await createSpace({ name: '数据结构', category: 'programming' });
    const now = Date.now();

    await db.articleSummaries.bulkAdd([
      {
        id: 'm1', title: '数组与链表', kind: 'markdown', wordCount: 300, createdAt: now, updatedAt: now,
        progress: 1, spaceId: space.id, studyStatus: 'completed'
      },
      {
        id: 'm2', title: '二叉树遍历', kind: 'pdf', wordCount: 600, createdAt: now, updatedAt: now,
        progress: 0.5, spaceId: space.id, studyStatus: 'in_progress'
      },
      {
        id: 'm3', title: '已删除讲义', kind: 'text', wordCount: 100, createdAt: now, updatedAt: now,
        progress: 0, spaceId: space.id, deletedAt: now
      }
    ]);

    await createKnowledgePoint({ spaceId: space.id, name: '链表', masteryScore: 90 });
    await createKnowledgePoint({ spaceId: space.id, name: '红黑树', masteryScore: 50 });

    await db.studyTasks.bulkAdd([
      {
        id: 't1', spaceId: space.id, title: '刷树题', priority: 1, estimatedMinutes: 30,
        status: 'todo', sourceType: 'manual', createdAt: now, updatedAt: now
      },
      {
        id: 't2', spaceId: space.id, title: '复习链表', priority: 2, estimatedMinutes: 20,
        status: 'done', sourceType: 'manual', createdAt: now, updatedAt: now
      }
    ]);

    await db.flashcards.bulkAdd([
      {
        id: 'f1', spaceId: space.id, front: 'Q1', back: 'A1', sourceType: 'manual', createdAt: now, updatedAt: now,
        srs: { due: now - 1000, stability: 1, difficulty: 5, elapsedDays: 1, scheduledDays: 1, reps: 1, lapses: 0, state: 2 }
      },
      {
        id: 'f2', spaceId: space.id, front: 'Q2', back: 'A2', sourceType: 'manual', createdAt: now, updatedAt: now,
        srs: { due: now + 86_400_000, stability: 5, difficulty: 4, elapsedDays: 1, scheduledDays: 5, reps: 2, lapses: 0, state: 2 }
      }
    ]);

    await db.wrongQuestions.bulkAdd([
      {
        id: 'w1', spaceId: space.id, questionId: 'q1', lastWrongAnswer: 'A', wrongCount: 2,
        consecutiveCorrect: 0, status: 'open', lastAttemptAt: now, createdAt: now, updatedAt: now
      },
      {
        id: 'w2', spaceId: space.id, questionId: 'q2', lastWrongAnswer: 'B', wrongCount: 1,
        consecutiveCorrect: 2, status: 'mastered', lastAttemptAt: now, createdAt: now, updatedAt: now
      }
    ]);

    const stats = await getSpaceStats(space.id, now);
    expect(stats).toEqual({
      spaceId: space.id,
      materialsTotal: 2,
      materialsCompleted: 1,
      materialsInProgress: 1,
      knowledgeCount: 2,
      averageMastery: 70,
      weakKnowledgeCount: 1,
      pendingTasksCount: 1,
      completedTasksCount: 1,
      flashcardsTotal: 2,
      dueFlashcardsCount: 1,
      openWrongQuestionsCount: 1
    });
  });

  it('rejects impossible calendar exam dates like 2026-02-31', async () => {
    await expect(
      createSpace({ name: '日期校验', examDate: '2026-02-31' })
    ).rejects.toThrow(/无效的考试日期/);

    const valid = await createSpace({ name: '日期合法', examDate: '2026-02-28' });
    expect(valid.examDate).toBe('2026-02-28');
    await expect(
      updateSpace(valid.id, { examDate: '2026-13-01' })
    ).rejects.toThrow(/无效的考试日期/);
  });
});
