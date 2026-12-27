import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { db } from '../../../lib/db';
import {
  createChatSession,
  listChatMessages,
  setAiSettings,
  setIcePageContext,
  withdrawChatMessage,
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
  setIcePageContext({ page: 'ice', route: '#/ice', title: 'Ice' });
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
    const approval = await waitFor(async () => lastSnapshot()?.pendingApproval);
    expect(approval).toMatchObject({ capability: 'document.format', sessionId: session.id, turnId: 'turn-1' });
    mocks.handler?.({
      type: 'resolve_approval',
      approvalId: approval.approvalId,
      requestId: approval.requestId,
      sessionId: approval.sessionId,
      ...(approval.turnId ? { turnId: approval.turnId } : {}),
      decision: { approved: true, scope: 'once', choice: 'html' }
    });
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
    expect(String(requestMessages?.[0]?.content)).toContain('输出格式：受控 HTML（.html）');
    expect(await db.metadata.get(`lo:v2:ice-resume:${session.id}`)).toBeUndefined();
    expect(lastSnapshot()?.activeTurn).toMatchObject({
      turnId: 'turn-1',
      phase: 'done',
      assistantText: '继续把讲义写完了。'
    });
  });
});

async function seedContextEntities() {
  await db.spaces.put({
    id: 'space-1',
    name: '高等数学',
    category: 'math',
    description: '',
    status: 'active',
    isFavorite: false,
    createdAt: 1,
    updatedAt: 1
  });
  await db.lessons.put({
    id: 'lesson-1',
    spaceId: 'space-1',
    title: '第一讲',
    index: 1,
    date: '2026-12-26',
    status: 'organized',
    articleIds: [],
    createdAt: 1,
    updatedAt: 1
  });
  await db.examPlans.put({
    id: 'plan-1',
    title: '期末',
    date: '2027-01-10',
    kind: 'final',
    spaceIds: ['space-1'],
    scopeText: '全部',
    lessonIds: [],
    knowledgePointIds: [],
    referenceArticleIds: [],
    stage: 'diagnose',
    createdAt: 1,
    updatedAt: 1
  });
  await db.articleSummaries.put({
    id: 'article-1',
    title: '第一章讲义',
    kind: 'text',
    wordCount: 100,
    createdAt: 1,
    updatedAt: 1,
    progress: 0,
    spaceId: 'space-1'
  });
}

describe('IceDeskBridge quick-panel parity', () => {
  it('passes the fresh page entity ids and selection into the turn and session', async () => {
    await seedContextEntities();
    setIcePageContext({
      page: 'today',
      route: '#/',
      title: '今天',
      spaceId: 'stale-space',
      lessonId: 'stale-lesson',
      articleId: 'stale-article',
      examPlanId: 'stale-plan'
    });
    const refresh = () =>
      setIcePageContext({
        page: 'reader',
        route: '#/read/article-1?page=2',
        title: '第一章讲义',
        articleTitle: '第一章讲义',
        spaceId: 'space-1',
        lessonId: 'lesson-1',
        articleId: 'article-1',
        examPlanId: 'plan-1',
        pageNumber: 2,
        selection: '重要定义'
      });
    window.addEventListener('ice-request-fresh-context', refresh);
    const requests: Array<Record<string, any>> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url, init) => {
        requests.push(JSON.parse(String(init?.body ?? '{}')));
        return Response.json({
          choices: [{ message: { content: '收到。' } }],
          usage: { prompt_tokens: 5, completion_tokens: 2 }
        });
      })
    );
    try {
      app = mount(IceDeskBridge, { target: document.body });
      await settle(90);
      mocks.handler?.({ type: 'send', text: '这段是什么意思？', clientRequestId: 'req-ctx' });
      const user = await waitFor(async () => {
        const sessions = await db.chatSessions.toArray();
        const desk = sessions.find((row) => row.origin === 'ice');
        if (!desk) return undefined;
        const rows = await listChatMessages(desk.id);
        const candidate = rows.find((row) => row.role === 'user');
        if (!candidate) return undefined;
        const assistant = rows.find((row) => row.role === 'assistant' && row.status === 'complete');
        return assistant ? { desk, user: candidate } : undefined;
      });
      expect(user.desk).toMatchObject({
        spaceId: 'space-1',
        lessonId: 'lesson-1',
        articleId: 'article-1',
        examPlanId: 'plan-1'
      });
      expect(user.user.contextSnapshot).toMatchObject({
        spaceId: 'space-1',
        lessonId: 'lesson-1',
        articleId: 'article-1',
        examPlanId: 'plan-1',
        page: 2,
        selection: '重要定义'
      });
      const inquiries = await db.inquiries.toArray();
      expect(inquiries.at(-1)).toMatchObject({
        spaceId: 'space-1',
        lessonId: 'lesson-1',
        articleId: 'article-1',
        examPlanId: 'plan-1',
        excerpt: '重要定义'
      });
      expect(requests.length).toBeGreaterThan(0);
    } finally {
      window.removeEventListener('ice-request-fresh-context', refresh);
    }
  });

  it('accepts image attachments from the quick panel and ignores invalid data URLs', async () => {
    const requests: Array<Record<string, any>> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url, init) => {
        requests.push(JSON.parse(String(init?.body ?? '{}')));
        return Response.json({
          choices: [{ message: { content: '看到图片了。' } }],
          usage: { prompt_tokens: 5, completion_tokens: 2 }
        });
      })
    );
    app = mount(IceDeskBridge, { target: document.body });
    await settle(90);
    mocks.handler?.({
      type: 'send',
      text: '看看这张图',
      clientRequestId: 'req-img',
      attachments: [
        { kind: 'image', mime: 'image/png', dataUrl: 'data:image/png;base64,YWJj', name: '板书.png' },
        { kind: 'image', mime: 'image/svg+xml', dataUrl: 'javascript:alert(1)', name: '坏图.svg' }
      ]
    });
    const assistant = await waitFor(async () => {
      const rows = await listChatMessages(
        (await db.chatSessions.toArray()).find((row) => row.origin === 'ice')?.id ?? ''
      );
      const row = rows.find((item) => item.role === 'assistant' && item.status === 'complete');
      return row?.content ? row : undefined;
    });
    expect(assistant.content).toContain('看到图片了');
    const joined = JSON.stringify(requests);
    expect(joined).toContain('data:image/png;base64,YWJj');
    expect(joined).not.toContain('javascript:');
  });

  it('syncs main-window withdrawals into the quick-panel snapshot through onChatChanged', async () => {
    const session = await createChatSession({ origin: 'ice', title: '同步对话' });
    const now = Date.now();
    await db.chatMessages.bulkAdd([
      {
        id: 'sync-u1',
        sessionId: session.id,
        role: 'user',
        content: '会被撤回的问题',
        turnId: 'sync-t1',
        sourceMode: 'chat',
        thinkingMode: 'deep',
        createdAt: now
      },
      {
        id: 'sync-a1',
        sessionId: session.id,
        role: 'assistant',
        content: '会被撤回的回答',
        turnId: 'sync-t1',
        status: 'complete',
        sourceMode: 'chat',
        thinkingMode: 'deep',
        createdAt: now + 1
      }
    ]);
    app = mount(IceDeskBridge, { target: document.body });
    await settle(90);
    mocks.handler?.({ type: 'select_session', sessionId: session.id });
    await settle(90);
    expect(lastSnapshot()?.messages?.map((message) => message.id)).toEqual(['sync-u1', 'sync-a1']);

    await withdrawChatMessage('sync-u1');
    await waitFor(async () => (lastSnapshot()?.messages === undefined ? ({} as any) : undefined));
    expect(lastSnapshot()?.messages ?? []).toEqual([]);
  });

  it('keeps long conversation history intact in the quick-panel snapshot', async () => {
    const session = await createChatSession({ origin: 'ice', title: '长对话' });
    const rows = Array.from({ length: 45 }, (_, index) => ({
      id: `hist-${index}`,
      sessionId: session.id,
      role: index % 2 === 0 ? ('user' as const) : ('assistant' as const),
      content: index === 44 ? '长'.repeat(6000) : `消息 ${index}`,
      ...(index % 2 === 1 ? { status: 'complete' as const } : {}),
      sourceMode: 'chat' as const,
      thinkingMode: 'deep' as const,
      createdAt: index + 1
    }));
    await db.chatMessages.bulkAdd(rows);
    app = mount(IceDeskBridge, { target: document.body });
    await settle(90);
    mocks.handler?.({ type: 'select_session', sessionId: session.id });
    await waitFor(async () => (lastSnapshot()?.messages?.length === 45 ? ({} as any) : undefined));
    expect(lastSnapshot()?.messages?.length).toBe(45);
    expect(lastSnapshot()?.messages?.at(-1)?.content).toHaveLength(6000);
  });

  it('preserves failed status and avoids slicing mid-formula on very long messages', async () => {
    const session = await createChatSession({ origin: 'ice', title: '长公式对话' });
    const longBody = '解析正文段落。\n\n'.repeat(2800) + '$$\n\\iint_D (3x+2y)d\\sigma = \\frac{20}{3}\n$$';
    await db.chatMessages.bulkAdd([
      {
        id: 'm-u1',
        sessionId: session.id,
        role: 'user',
        content: '写详细解析',
        sourceMode: 'chat',
        thinkingMode: 'deep',
        createdAt: 1
      },
      {
        id: 'm-a1',
        sessionId: session.id,
        role: 'assistant',
        content: longBody,
        status: 'complete',
        sourceMode: 'chat',
        thinkingMode: 'deep',
        createdAt: 2
      },
      {
        id: 'm-u2',
        sessionId: session.id,
        role: 'user',
        content: '导出 PDF',
        sourceMode: 'chat',
        thinkingMode: 'deep',
        createdAt: 3
      },
      {
        id: 'm-a2',
        sessionId: session.id,
        role: 'assistant',
        content: 'PDF 生成失败',
        status: 'failed',
        sourceMode: 'chat',
        thinkingMode: 'deep',
        createdAt: 4
      },
      {
        id: 'm-u3',
        sessionId: session.id,
        role: 'user',
        content: '换 HTML 吧',
        sourceMode: 'chat',
        thinkingMode: 'deep',
        createdAt: 5
      },
      {
        id: 'm-a3',
        sessionId: session.id,
        role: 'assistant',
        content: '已改用 HTML 生成完成。',
        status: 'complete',
        sourceMode: 'chat',
        thinkingMode: 'deep',
        createdAt: 6
      }
    ]);
    app = mount(IceDeskBridge, { target: document.body });
    await settle(90);
    mocks.handler?.({ type: 'select_session', sessionId: session.id });
    await waitFor(async () => (lastSnapshot()?.messages?.length === 6 ? ({} as any) : undefined));
    const msgs = lastSnapshot()?.messages ?? [];
    const clipped = msgs[1].content;
    expect((clipped.match(/\$\$/g) ?? []).length % 2).toBe(0);
    expect(msgs[3].status).toBe('failed');
    expect(msgs[5].status).toBe('complete');
  });
});
