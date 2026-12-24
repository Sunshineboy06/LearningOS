import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { db } from '../../../lib/db';
import {
  createChatSession,
  listChatMessages,
  setAiSettings,
  type IceDeskIntent,
  type IceDeskPatch,
  type IceDeskSnapshot
} from '../../../lib';
import { rememberDeskSession } from './iceDeskRecovery';

const mocks = vi.hoisted(() => ({
  patches: [] as IceDeskPatch[],
  handler: null as ((intent: IceDeskIntent) => void) | null
}));

vi.mock('./deskTauri', () => ({
  isDeskTauriWindow: () => true,
  listenDeskIntent: async (handler: (intent: IceDeskIntent) => void) => {
    mocks.handler = handler;
    return () => {};
  },
  publishDeskPatch: async (patch: IceDeskPatch) => {
    mocks.patches.push(patch);
  }
}));

import IceDeskBridge from './IceDeskBridge.svelte';

let app: ReturnType<typeof mount> | null = null;

async function settle(ms = 60) {
  await new Promise((resolve) => setTimeout(resolve, ms));
  flushSync();
}

async function waitFor<T>(probe: () => Promise<T | undefined>, timeout = 3000): Promise<T> {
  const started = Date.now();
  for (;;) {
    const value = await probe();
    if (value) return value;
    if (Date.now() - started > timeout) throw new Error('等待测试条件超时');
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
}

function lastSnapshot(): IceDeskSnapshot | undefined {
  for (let i = mocks.patches.length - 1; i >= 0; i -= 1) {
    const patch = mocks.patches[i];
    if (patch.kind === 'snapshot') return patch.snapshot;
  }
  return undefined;
}

const settings = { baseUrl: 'https://example.test/v1', apiKey: 'test-key', model: 'mock' };
const context = { page: 'ice', route: '#/ice', title: 'Ice' };

async function seedInterruptedSession() {
  const session = await createChatSession({
    origin: 'ice',
    originContext: { route: '#/ice', title: 'Ice' },
    title: '中断恢复'
  });
  const now = Date.now() - 2000;
  await db.chatMessages.add({
    id: 'old-u',
    sessionId: session.id,
    role: 'user',
    content: '上一问',
    turnId: 'turn-0',
    createdAt: now - 20
  });
  await db.chatMessages.add({
    id: 'old-a',
    sessionId: session.id,
    role: 'assistant',
    content: '上一答',
    turnId: 'turn-0',
    status: 'complete',
    createdAt: now - 19
  });
  const user = {
    id: 'u1',
    sessionId: session.id,
    role: 'user' as const,
    content: '帮我生成讲义',
    turnId: 'turn-1',
    sourceMode: 'chat' as const,
    thinkingMode: 'deep' as const,
    createdAt: now
  };
  const assistant = {
    id: 'a1',
    sessionId: session.id,
    role: 'assistant' as const,
    content: '讲义前半部分…',
    turnId: 'turn-1',
    status: 'failed' as const,
    sourceMode: 'chat' as const,
    thinkingMode: 'deep' as const,
    turnMetrics: {
      totalMs: 2400,
      modelCalls: 2,
      toolCalls: 3,
      succeededTools: 2,
      failedTools: 0,
      cancelledTools: 0,
      contextTokens: 12_000,
      contextWindow: 128_000,
      usage: { known: false as const }
    },
    createdAt: now + 1
  };
  await db.chatMessages.add(user);
  await db.chatMessages.add(assistant);
  await db.chatSessions.update(session.id, { updatedAt: now + 1 });
  return { session, user, assistant };
}

beforeEach(async () => {
  localStorage.clear();
  await db.open();
  await Promise.all(db.tables.map((table) => table.clear()));
  mocks.patches = [];
  mocks.handler = null;
  setAiSettings(settings);
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('IceDeskBridge reload recovery', () => {
  it('automatically restores the interrupted quick-panel answer after a full reload', async () => {
    const { session } = await seedInterruptedSession();
    rememberDeskSession(session.id);
    app = mount(IceDeskBridge, { target: document.body });
    await settle(90);

    const snapshot = lastSnapshot();
    expect(snapshot?.sessionId).toBe(session.id);
    expect(snapshot?.sessionTitle).toBe('中断恢复');
    expect(snapshot?.activeTurn).toMatchObject({
      sessionId: session.id,
      turnId: 'turn-1',
      userText: '帮我生成讲义',
      assistantText: '讲义前半部分…',
      phase: 'error',
      statusText: '已中断，保留已生成的部分',
      contextTokens: 12_000,
      contextWindow: 128_000,
      turnMetrics: { toolCalls: 3, succeededTools: 2 }
    });
    expect(snapshot?.messages?.map((message) => message.id)).toEqual(['old-u', 'old-a']);
    expect(snapshot?.usage).toMatchObject({
      turns: 1,
      contextTokens: 12_000,
      contextWindow: 128_000
    });
  });

  it('restores the interrupted turn when the session is reopened from history', async () => {
    const { session } = await seedInterruptedSession();
    app = mount(IceDeskBridge, { target: document.body });
    await settle(90);
    expect(lastSnapshot()?.activeTurn).toBeUndefined();
    expect(lastSnapshot()?.sessionId).toBeUndefined();

    mocks.handler?.({ type: 'select_session', sessionId: session.id });
    await settle(90);
    expect(lastSnapshot()).toMatchObject({
      sessionId: session.id,
      activeTurn: {
        turnId: 'turn-1',
        assistantText: '讲义前半部分…',
        phase: 'error',
        statusText: '已中断，保留已生成的部分'
      }
    });
    expect(lastSnapshot()?.messages?.map((message) => message.id)).toEqual(['old-u', 'old-a']);
  });

  it('retries a restored turn with resume context and keeps a single assistant row', async () => {
    const { session, assistant } = await seedInterruptedSession();
    await db.metadata.put({
      key: `lo:v2:ice-resume:${session.id}`,
      value: JSON.stringify({
        v: 1,
        sessionId: session.id,
        turnId: 'turn-1',
        task: '帮我生成讲义',
        createdAt: Date.now(),
        rounds: [{
          key: 'library.read_article|{"articleId":"a1"}',
          name: 'library.read_article',
          title: '读取资料',
          args: { articleId: 'a1' },
          resultText: JSON.stringify({ ok: true, data: { id: 'a1', title: '课程讲义' }, summary: '读取课程讲义' })
        }],
        notes: [],
        draft: { text: '讲义前半部分…', status: 'failed', updatedAt: Date.now() }
      })
    });
    rememberDeskSession(session.id);
    const requests: Array<Record<string, any>> = [];
    vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
      requests.push(JSON.parse(String(init?.body ?? '{}')));
      return Response.json({
        choices: [{ message: { content: '继续把讲义写完了。' } }],
        usage: { prompt_tokens: 5, completion_tokens: 3 }
      });
    }));
    app = mount(IceDeskBridge, { target: document.body });
    await settle(90);
    expect(lastSnapshot()?.activeTurn?.phase).toBe('error');

    mocks.handler?.({ type: 'retry', sessionId: session.id, turnId: 'turn-1' });
    const finished = await waitFor(async () => {
      const rows = await listChatMessages(session.id);
      const row = rows.find((message) => message.role === 'assistant' && message.turnId === 'turn-1');
      return row?.status === 'complete' ? row : undefined;
    });
    await settle(80);
    expect(finished).toMatchObject({
      id: assistant.id,
      turnId: 'turn-1',
      status: 'complete',
      content: '继续把讲义写完了。'
    });
    const rows = await listChatMessages(session.id);
    expect(rows.filter((message) => message.turnId === 'turn-1' && message.role === 'assistant')).toHaveLength(1);
    expect(rows.filter((message) => message.role === 'user')).toHaveLength(2);
    const requestMessages = requests[0]?.messages;
    expect(JSON.stringify(requestMessages)).toContain('ice_resume_0');
    expect(JSON.stringify(requestMessages)).toContain('上一轮被中断前');
    expect(JSON.stringify(requestMessages)).toContain('已经生成了一部分回答');
    expect(await db.metadata.get(`lo:v2:ice-resume:${session.id}`)).toBeUndefined();
    expect(lastSnapshot()?.activeTurn).toMatchObject({
      turnId: 'turn-1',
      phase: 'done',
      assistantText: '继续把讲义写完了。'
    });
  });
});
