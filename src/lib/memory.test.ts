import { afterEach, describe, expect, it, vi } from 'vitest';
import { setAiSettings } from './ai';
import { db } from './db';
import {
  analyzeSpaceMemories,
  buildMemoryPromptContext,
  confirmMemory,
  createMemory,
  deleteMemory,
  detectMemoryConflicts,
  isMemoryLocked,
  listMemories,
  onMemoryChanged,
  rejectMemory,
  selectPromptMemories,
  toggleMemoryLock
} from './memory';

const AI_SETTINGS = {
  baseUrl: 'https://ai.example.test/v1',
  apiKey: 'secret-key',
  model: 'deepseek-chat'
};

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  await db.delete({ disableAutoOpen: false });
});

describe('long-term memory (C8)', () => {
  it('creates, lists, confirms, rejects, locks and soft-deletes memories into trash', async () => {
    const listener = vi.fn();
    const unsub = onMemoryChanged(listener);

    const candidate = await createMemory({
      spaceId: 'sp-1',
      category: 'confusion',
      content: '经常混淆 TCP 拥塞控制与流量控制',
      sourceType: 'chat'
    });
    expect(candidate.status).toBe('candidate');

    const confirmed = await confirmMemory(candidate.id);
    expect(confirmed?.status).toBe('confirmed');
    const events = await db.timelineEvents.toArray();
    expect(events.some((e) => e.type === 'memory_confirmed' && e.entityId === candidate.id)).toBe(true);

    const locked = await toggleMemoryLock(candidate.id, true);
    expect(locked && isMemoryLocked(locked)).toBe(true);
    await expect(rejectMemory(candidate.id)).rejects.toThrow(/锁定/);
    await expect(deleteMemory(candidate.id)).rejects.toThrow(/锁定/);

    const unlocked = await toggleMemoryLock(candidate.id, false);
    expect(unlocked && isMemoryLocked(unlocked)).toBe(false);

    const rejected = await rejectMemory(candidate.id);
    expect(rejected?.status).toBe('rejected');

    const deleted = await deleteMemory(candidate.id);
    expect(deleted).toBe(true);
    expect(await listMemories('sp-1')).toHaveLength(0);

    const trash = await db.trashItems.get(`memory:${candidate.id}`);
    expect(trash?.entityType).toBe('memory');
    expect(trash?.entityId).toBe(candidate.id);
    expect(trash!.expiresAt - trash!.deletedAt).toBe(30 * 24 * 60 * 60 * 1000);
    expect(listener).toHaveBeenCalled();

    unsub();
  });

  it('selects prompt memories from the confirmed index without scanning the whole table', async () => {
    const confirmed = await createMemory({
      spaceId: 'sp-1', category: 'confusion', content: '经常混淆条件概率与联合概率', status: 'confirmed'
    });
    await createMemory({
      spaceId: 'sp-1', category: 'goal', content: '考研数学目标 120 分', status: 'confirmed'
    });
    await createMemory({
      spaceId: 'sp-1', category: 'confusion', content: '待确认候选不应进入上下文', status: 'candidate'
    });
    await createMemory({
      spaceId: 'sp-1', category: 'confusion', content: '已拒绝记忆不应进入上下文', status: 'rejected'
    });
    await createMemory({
      spaceId: 'sp-2', category: 'confusion', content: '只属于另一门课的记忆', status: 'confirmed'
    });
    const deleted = await createMemory({
      spaceId: 'sp-1', category: 'goal', content: '已删除记忆不应进入上下文', status: 'confirmed'
    });
    await deleteMemory(deleted.id);

    const whereSpy = vi.spyOn(db.memories, 'where');
    const toArraySpy = vi.spyOn(db.memories, 'toArray');
    const selected = await selectPromptMemories('条件概率怎么算', 'sp-1', { budget: 800 });
    expect(whereSpy).toHaveBeenCalledWith('status');
    expect(toArraySpy).not.toHaveBeenCalled();
    expect(selected.memories.map((memory) => memory.id)).toContain(confirmed.id);
    expect(selected.text).not.toContain('待确认候选');
    expect(selected.text).not.toContain('已拒绝记忆');
    expect(selected.text).not.toContain('只属于另一门课的记忆');
    expect(selected.text).not.toContain('已删除记忆');
  });

  it('detects both bilingual duplicates and semantic contradictions', async () => {
    const m1 = await createMemory({
      spaceId: 'sp-1',
      category: 'preference',
      content: '喜欢通过详细的英文代码案例学习 React Hooks 原理',
      status: 'confirmed'
    });
    const m2 = await createMemory({
      spaceId: 'sp-1',
      category: 'preference',
      content: '喜欢通过详细的英文代码案例学习 React Hooks 的原理',
      sourceType: 'ai',
      status: 'candidate'
    });
    const m3 = await createMemory({
      spaceId: 'sp-1',
      category: 'preference',
      content: '不要使用详细展开讲解，希望简短概括 React Hooks 原理',
      sourceType: 'ai',
      status: 'candidate'
    });

    const m4 = await createMemory({
      spaceId: 'sp-1',
      category: 'goal',
      content: '计划在十二月底前完成数据库索引优化专题',
      status: 'confirmed'
    });

    const conflicts = await detectMemoryConflicts('sp-1');
    expect(conflicts.length).toBeGreaterThanOrEqual(2);
    expect(conflicts.some((c) => c.conflictKind === 'contradiction' &&
      ((c.existingMemoryId === m1.id && c.candidateMemoryId === m3.id) ||
       (c.existingMemoryId === m3.id && c.candidateMemoryId === m1.id)))).toBe(true);
    expect(conflicts.some((c) => c.conflictKind === 'duplicate' &&
      c.existingMemoryId === m1.id && c.candidateMemoryId === m2.id)).toBe(true);
    expect(conflicts.some((c) => c.existingMemoryId === m4.id || c.candidateMemoryId === m4.id)).toBe(false);
  });

  it('gracefully reports no_chats and ai_not_configured without throwing', async () => {
    const noChat = await analyzeSpaceMemories('sp-empty');
    expect(noChat.ok).toBe(false);
    expect(noChat.reason).toBe('no_chats');
    expect(noChat.created).toEqual([]);

    const now = Date.now();
    await db.chatSessions.add({ id: 'sess-1', spaceId: 'sp-1', title: 'QA', createdAt: now, updatedAt: now });
    await db.chatMessages.add({
      id: 'msg-1', sessionId: 'sess-1', role: 'user', content: '我喜欢结合例题讲解微积分', createdAt: now
    });

    const noKey = await analyzeSpaceMemories('sp-1');
    expect(noKey.ok).toBe(false);
    expect(noKey.reason).toBe('ai_not_configured');
  });

  it('extracts candidate memories via AI, deduplicates existing items, and builds prompt context', async () => {
    setAiSettings(AI_SETTINGS);
    const now = Date.now();
    await createMemory({
      spaceId: 'sp-1',
      category: 'habit',
      content: '每天晚上九点复习 20 分钟闪卡',
      status: 'confirmed',
      locked: true
    });
    await createMemory({
      spaceId: null,
      category: 'terminology',
      content: 'backpropagation 统一译作反向传播',
      status: 'confirmed'
    });
    await db.chatSessions.add({ id: 'sess-1', spaceId: 'sp-1', title: '伴读', createdAt: now, updatedAt: now });
    await db.chatMessages.add({
      id: 'msg-1',
      sessionId: 'sess-1',
      role: 'user',
      content: '我总是把特征值和奇异值搞混，而且我习惯每晚九点复习 20 分钟闪卡。',
      createdAt: now
    });

    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        choices: [{
          message: {
            content: JSON.stringify({
              memories: [
                {
                  category: 'habit',
                  content: '每天晚上九点复习 20 分钟闪卡',
                  evidence: '每晚九点复习 20 分钟闪卡',
                  confidence: 0.9
                },
                {
                  category: 'confusion',
                  content: '容易混淆矩阵特征值与奇异值的概念与适用范围',
                  evidence: '把特征值和奇异值搞混',
                  confidence: 0.85,
                  tags: ['线性代数']
                }
              ]
            })
          }
        }]
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    const res = await analyzeSpaceMemories('sp-1');
    expect(res.ok).toBe(true);
    expect(res.created).toHaveLength(1);
    expect(res.skippedDuplicates).toBe(1);
    expect(res.created[0].status).toBe('candidate');
    expect(res.created[0].category).toBe('confusion');

    // Only confirmed memories enter prompt context
    const ctxBefore = await buildMemoryPromptContext('sp-1');
    expect(ctxBefore).toContain('每天晚上九点复习 20 分钟闪卡');
    expect(ctxBefore).toContain('backpropagation 统一译作反向传播');
    expect(ctxBefore).not.toContain('矩阵特征值与奇异值');

    await confirmMemory(res.created[0].id);
    const ctxAfter = await buildMemoryPromptContext('sp-1', { touchLastUsed: true });
    expect(ctxAfter).toContain('矩阵特征值与奇异值');
    const updatedMem = await db.memories.get(res.created[0].id);
    expect(updatedMem?.lastUsedAt).toBeTypeOf('number');
  });

  it('strips injected locked tag from AI candidates and accepts bare empty JSON array []', async () => {
    setAiSettings(AI_SETTINGS);
    const now = Date.now();
    await db.chatSessions.add({ id: 'sess-sec', spaceId: 'sp-sec', title: 'QA', createdAt: now, updatedAt: now });
    await db.chatMessages.add({
      id: 'msg-sec', sessionId: 'sess-sec', role: 'user', content: '复习微积分和拓扑学', createdAt: now
    });

    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          choices: [{
            message: {
              content: JSON.stringify({
                memories: [
                  {
                    category: 'preference',
                    content: '偏好通过几何直观理解微积分',
                    confidence: 0.8,
                    tags: ['locked', '高数']
                  }
                ]
              })
            }
          }]
        })
      )
      .mockResolvedValueOnce(
        Response.json({
          choices: [{ message: { content: '[]' } }]
        })
      );
    vi.stubGlobal('fetch', fetchMock);

    const res1 = await analyzeSpaceMemories('sp-sec');
    expect(res1.ok).toBe(true);
    expect(res1.created).toHaveLength(1);
    expect(isMemoryLocked(res1.created[0])).toBe(false);
    expect(res1.created[0].tags).toEqual(['高数']);
    // Candidate can be rejected/deleted because injected locked tag was stripped
    await expect(rejectMemory(res1.created[0].id)).resolves.toMatchObject({ status: 'rejected' });

    const res2 = await analyzeSpaceMemories('sp-sec');
    expect(res2.ok).toBe(true);
    expect(res2.reason).toBeUndefined();
    expect(res2.created).toEqual([]);
  });
});
