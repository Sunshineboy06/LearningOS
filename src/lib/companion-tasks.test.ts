import { describe, expect, it, vi } from 'vitest';
import { runCompanionTask, startCompanionTaskRunner } from './companion-tasks';
import type { CompanionTask, CompanionTaskUpdatePatch } from './types';

function makeTask(overrides: Partial<CompanionTask> = {}): CompanionTask {
  return {
    id: 'task-12345678',
    deviceId: 'phone-1',
    prompt: '帮我生成一份复习讲义并导出 PDF',
    kind: 'text',
    status: 'running',
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides
  };
}

describe('runCompanionTask', () => {
  it('creates a mobile-attributed session, streams Ice progress and reports the final answer', async () => {
    const patches: CompanionTaskUpdatePatch[] = [];
    const created: unknown[] = [];
    let sent: any;
    const update = vi.fn(async (_id: string, patch: CompanionTaskUpdatePatch) => {
      patches.push(patch);
      return makeTask({ status: patch.status ?? 'running' });
    });
    await runCompanionTask(makeTask(), {
      createSession: async (input) => {
        created.push(input);
        return { id: 'sess-1' };
      },
      sendTurn: async (params) => {
        sent = params;
        params.ice?.onEvent?.({
          type: 'step',
          step: { id: 'st1', name: 'files.read', title: '读取课程资料', status: 'running' }
        });
        params.ice?.onEvent?.({ type: 'delta', delta: '讲义正文' });
        params.onDelta?.('讲义正文', '讲义正文');
        return { content: '讲义正文（完整版）' };
      },
      update
    });

    expect(created).toEqual([{ title: '帮我生成一份复习讲义并导出 PDF', origin: 'ice', client: 'mobile' }]);
    expect(sent).toMatchObject({
      sessionId: 'sess-1',
      content: '帮我生成一份复习讲义并导出 PDF',
      sourceMode: 'chat'
    });
    expect(patches[0]).toMatchObject({ status: 'running', sessionId: 'sess-1' });
    const final = patches[patches.length - 1];
    expect(final).toMatchObject({
      status: 'done',
      sessionId: 'sess-1',
      content: '讲义正文（完整版）',
      progress: '已完成'
    });
  });

  it('passes article context through so desktop Ice can read the current reading material', async () => {
    let sent: any;
    await runCompanionTask(
      makeTask({
        prompt: '帮我概括一下这篇文章',
        kind: 'text',
        context: {
          label: '正在阅读《高等数学》',
          articleId: 'art-9',
          articleTitle: '高等数学',
          detail: '极限描述变量趋近某一确定值的过程。'
        }
      }),
      {
        createSession: async () => ({ id: 'sess-read' }),
        sendTurn: async (params) => {
          sent = params;
          return { content: '已概括' };
        },
        update: async (_id, patch) => makeTask({ status: patch.status ?? 'running' })
      }
    );
    expect(sent.ice.context).toMatchObject({
      page: 'reader',
      articleId: 'art-9',
      articleTitle: '高等数学'
    });
    expect(sent.ice.context.route).toContain('#/read/art-9');
  });

  it('reports a Chinese error when the desktop AI is not configured', async () => {
    const patches: CompanionTaskUpdatePatch[] = [];
    await runCompanionTask(makeTask({ kind: 'local' }), {
      createSession: async () => ({ id: 'sess-2' }),
      sendTurn: async () => {
        throw new Error('还没有设置 AI 服务商或 API Key，无法发起伴读对话');
      },
      update: async (_id, patch) => {
        patches.push(patch);
        return makeTask({ status: patch.status ?? 'running' });
      }
    });
    const final = patches[patches.length - 1];
    expect(final).toMatchObject({
      status: 'error',
      sessionId: 'sess-2',
      error: '还没有设置 AI 服务商或 API Key，无法发起伴读对话'
    });
  });

  it('stops without overwriting a task cancelled from the phone', async () => {
    const patches: CompanionTaskUpdatePatch[] = [];
    const sendTurn = vi.fn(async (params: { signal?: AbortSignal }) => {
      expect(params.signal?.aborted).toBe(true);
      const error = new Error('aborted');
      error.name = 'AbortError';
      throw error;
    });
    await runCompanionTask(makeTask(), {
      createSession: async () => ({ id: 'sess-3' }),
      sendTurn: sendTurn as never,
      update: async (_id, patch) => {
        patches.push(patch);
        return makeTask({ status: 'cancelled' });
      }
    });
    expect(sendTurn).toHaveBeenCalled();
    expect(patches.some((patch) => patch.status === 'done' || patch.status === 'error')).toBe(false);
  });
});

describe('startCompanionTaskRunner', () => {
  it('claims each pending task once and executes sequentially', async () => {
    const executed: string[] = [];
    const claim = vi.fn(async (id: string) => makeTask({ id, status: 'running' }));
    const stop = startCompanionTaskRunner({
      pollMs: 250,
      listPending: async () => [makeTask({ id: 'task-aaaaaaaa', status: 'pending' }), makeTask({ id: 'task-bbbbbbbb', status: 'pending' })],
      claim,
      execute: async (task) => {
        executed.push(task.id);
      }
    });
    await vi.waitFor(() => expect(executed).toEqual(['task-aaaaaaaa', 'task-bbbbbbbb']));
    expect(claim).toHaveBeenCalledTimes(2);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(executed).toEqual(['task-aaaaaaaa', 'task-bbbbbbbb']);
    stop();
  });

  it('keeps polling after temporary claim failures', async () => {
    const executed: string[] = [];
    let failFirst = true;
    const stop = startCompanionTaskRunner({
      pollMs: 250,
      listPending: async () => [makeTask({ id: 'task-cccccccc', status: 'pending' })],
      claim: async (id) => {
        if (failFirst) {
          failFirst = false;
          throw new Error('already claimed');
        }
        return makeTask({ id, status: 'running' });
      },
      execute: async (task) => {
        executed.push(task.id);
      }
    });
    await vi.waitFor(() => expect(executed).toEqual(['task-cccccccc']), { timeout: 1500 });
    stop();
  });
});
