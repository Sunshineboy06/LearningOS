import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';

type Row = {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
};

const api = vi.hoisted(() => {
  class AiError extends Error {
    code: string;
    status?: number;
    constructor(code: string, message: string, status?: number) {
      super(message);
      this.code = code;
      this.status = status;
      this.name = 'AiError';
    }
  }
  return {
    AiError,
    aiConfigured: vi.fn(() => false),
    answerFlags: vi.fn(async (ids: string[]) =>
      Object.fromEntries(ids.map((id) => [id, { notUnderstood: false }]))
    ),
    addRecallToReview: vi.fn(async () => ({ card: { id: 'card-1' }, created: true, item: { id: 'item-1' } })),
    buildRecallOutline: vi.fn(() => []),
    buildRecallPractice: vi.fn(() => []),
    chatMessageToFlashcard: vi.fn(async () => ({})),
    checkRecallAnswer: vi.fn(() => ({ ok: false, missing: [], hint: '' })),
    deriveRecallClue: vi.fn(() => '线索'),
    findRecallSuggestion: vi.fn(async () => undefined),
    getRecallItemForSource: vi.fn(async () => undefined),
    listRecallItems: vi.fn(async () => []),
    onRecallChanged: vi.fn(() => () => {}),
    recallCandidatesFromMessages: vi.fn(() => []),
    recallClueOptions: vi.fn(() => ['线索']),
    recallSourceFromItem: vi.fn(() => ({ kind: 'answer', content: '' })),
    recallTransferPrompt: vi.fn(() => '换个条件'),
    removeRecallItem: vi.fn(async () => {}),
    saveRecallItem: vi.fn(async () => ({ id: 'item-1', clue: '线索', question: '问题' })),
    updateRecallItem: vi.fn(async () => undefined),
    createChatSession: vi.fn(async (_input: Record<string, unknown>): Promise<Record<string, unknown>> => ({
      id: 's1',
      spaceId: 'sp1',
      lessonId: 'l1',
      title: '会话',
      sourceMode: 'chat',
      createdAt: 1,
      updatedAt: 1
    })),
    getArticle: vi.fn(async (_id: string): Promise<Record<string, unknown> | undefined> => undefined),
    getExamPlan: vi.fn(async (_id: string): Promise<Record<string, unknown> | undefined> => undefined),
    getLesson: vi.fn(async (_id: string): Promise<Record<string, unknown> | undefined> => undefined),
    isProviderUsable: vi.fn(() => true),
    listAiProviders: vi.fn(() => [
      { id: 'local', label: '本地假 AI', model: 'fake', enabled: true, apiKey: 'test', baseUrl: 'http://127.0.0.1:9/v1' }
    ]),
    listChatMessages: vi.fn(async (_sessionId: string): Promise<Row[]> => []),
    listChatSessions: vi.fn(
      async (_filter?: Record<string, unknown>): Promise<Record<string, unknown>[]> => []
    ),
    listInquiries: vi.fn(async () => []),
    listMemories: vi.fn(async () => []),
    onChatChanged: vi.fn(() => () => {}),
    onInquiriesChanged: vi.fn(() => () => {}),
    onMemoryChanged: vi.fn(() => () => {}),
    saveAnswerToNotes: vi.fn(async (id: string) => ({
      note: { id: 'note-1', title: 'q', markdown: 'a', layer: 'raw', sources: [], links: [], path: 'p', userEdited: false, createdAt: 1, updatedAt: 1 },
      created: true,
      answerId: id
    })),
    setAnswerNotUnderstood: vi.fn(async () => undefined),
    withdrawChatMessage: vi.fn(async (messageId: string) => ({
      removedMessageIds: [messageId],
      removedSessionIds: [],
      removedInquiryIds: []
    })),
    sendChatMessageStream: vi.fn(
      async (_params: { content: string; lessonId?: string; [key: string]: unknown }): Promise<void> => {}
    )
  };
});

vi.mock('../lib', () => ({
  ...api,
  classifyMaterial: () => 'course-material',
  parseMarkdown: () => [],
  repairGarbledText: (text: string) => ({
    garbled: false,
    text,
    repaired: false,
    remaining: false,
    reasons: []
  })
}));

import CompanionPanel from './CompanionPanel.svelte';

let app: ReturnType<typeof mount> | null = null;
let rows: Row[] = [];

const settle = async () => {
  for (let i = 0; i < 4; i++) await Promise.resolve();
  flushSync();
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  rows = [];
  api.listChatMessages.mockImplementation(async () => rows);
  api.listChatSessions.mockResolvedValue([]);
  api.getLesson.mockResolvedValue(undefined);
  api.getExamPlan.mockResolvedValue(undefined);
  api.createChatSession.mockResolvedValue({
    id: 's1',
    spaceId: 'sp1',
    lessonId: 'l1',
    title: '会话',
    sourceMode: 'chat',
    createdAt: 1,
    updatedAt: 1
  });
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  localStorage.clear();
});

describe('CompanionPanel retry and withdraw-edit', () => {
  const findButton = (label: string, root: ParentNode = document) =>
    Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(
      (item) => item.textContent?.replace(/\s+/g, ' ').trim() === label
    );
  const session = {
    id: 's1',
    spaceId: 'sp1',
    lessonId: 'l1',
    title: '会话',
    sourceMode: 'chat',
    createdAt: 1,
    updatedAt: 2
  };

  function mountCompanion() {
    app = mount(CompanionPanel, {
      target: document.body,
      props: {
        title: 'AI 伴学',
        spaceId: 'sp1',
        lessonId: 'l1',
        sessionTitle: '高等数学 · 第 3 讲 极限',
        emptyHint: '旧提示'
      }
    });
  }

  function mockWithdraw() {
    api.withdrawChatMessage.mockImplementation(async (messageId: string) => {
      const index = rows.findIndex((row) => row.id === messageId);
      const removed = index >= 0 ? rows.slice(index) : [];
      rows = index >= 0 ? rows.slice(0, index) : rows;
      return {
        removedMessageIds: removed.map((row) => row.id),
        removedSessionIds: [],
        removedInquiryIds: []
      };
    });
  }

  it('shows 重新发送 under a failed sent message and retries in place', async () => {
    api.listChatSessions.mockResolvedValue([session]);
    mockWithdraw();
    let attempts = 0;
    api.sendChatMessageStream.mockImplementation(async (params: { content: string; sessionId?: string }) => {
      attempts++;
      if (attempts === 1) {
        rows = [{ id: 'u1', sessionId: 's1', role: 'user', content: params.content, createdAt: 10 }];
        throw new api.AiError('network', 'AI 服务暂时不可用，请稍后再试');
      }
      rows = [
        { id: 'u2', sessionId: 's1', role: 'user', content: params.content, createdAt: 20 },
        { id: 'a2', sessionId: 's1', role: 'assistant', content: '重新发送后的伴学回答。', createdAt: 21 }
      ];
    });
    mountCompanion();
    await vi.waitFor(() => expect(document.querySelector('.composer-input')).not.toBeNull());
    const textarea = document.querySelector<HTMLTextAreaElement>('.composer-input')!;
    textarea.value = '讲讲抛体运动';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    findButton('发送')!.click();

    await vi.waitFor(() => expect(document.querySelector('.user-message-actions.is-failed')).not.toBeNull());
    const retry = findButton('重新发送', document.querySelector('.user-message-actions.is-failed')!);
    expect(retry).toBeTruthy();
    retry!.click();
    await vi.waitFor(() => expect(api.sendChatMessageStream).toHaveBeenCalledTimes(2));
    expect(api.withdrawChatMessage).toHaveBeenCalledWith('u1');
    await vi.waitFor(() => expect(document.querySelector('.assistant-content')).not.toBeNull());
    expect(document.querySelectorAll('.assistant-content')).toHaveLength(1);
    expect(document.querySelector('.user-message-actions.is-failed')).toBeNull();
  });

  it('withdraws a question for editing, removes the old answer, and shows the edited replacement', async () => {
    api.listChatSessions.mockResolvedValue([session]);
    rows = [
      { id: 'u1', sessionId: 's1', role: 'user', content: '旧问题', createdAt: 1 },
      { id: 'a1', sessionId: 's1', role: 'assistant', content: '旧伴学回答', createdAt: 2 }
    ];
    mockWithdraw();
    api.sendChatMessageStream.mockImplementation(async (params: { content: string; sessionId?: string }) => {
      rows = [
        ...rows,
        { id: 'u-new', sessionId: 's1', role: 'user', content: params.content, createdAt: 50 },
        { id: 'a-new', sessionId: 's1', role: 'assistant', content: '修改后的伴学新回答。', createdAt: 51 }
      ];
    });
    mountCompanion();
    await vi.waitFor(() => expect(document.querySelector('.assistant-content')).not.toBeNull());
    const edit = findButton('撤回修改', document.querySelector('.user-message-actions')!);
    expect(edit).toBeTruthy();
    edit!.click();
    await vi.waitFor(() => expect(api.withdrawChatMessage).toHaveBeenCalledWith('u1'));
    await vi.waitFor(() =>
      expect(document.querySelector<HTMLTextAreaElement>('.composer-input')!.value).toBe('旧问题')
    );
    expect(document.querySelector('.assistant-content')).toBeNull();

    const textarea = document.querySelector<HTMLTextAreaElement>('.composer-input')!;
    textarea.value = '修改后的新问题';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    findButton('发送')!.click();
    await vi.waitFor(() => expect(api.sendChatMessageStream).toHaveBeenCalledTimes(1));
    expect(api.sendChatMessageStream.mock.calls[0][0].content).toBe('修改后的新问题');
    await vi.waitFor(() => expect(document.querySelector('.assistant-content')).not.toBeNull());
    expect(document.querySelectorAll('.assistant-content')).toHaveLength(1);
    expect(document.querySelector('.user-text')?.textContent).toBe('修改后的新问题');
  });
});

describe('CompanionPanel welcome', () => {
  it('mentions the lesson name, shows lesson chips, and sends a clicked chip', async () => {
    localStorage.setItem('lo.nickname', '小田');
    api.getLesson.mockResolvedValue({
      id: 'l1',
      spaceId: 'sp1',
      title: '第 3 讲 极限',
      index: 3,
      date: '2026-12-01',
      status: 'organized',
      articleIds: [],
      createdAt: 1,
      updatedAt: 1
    });
    api.sendChatMessageStream.mockImplementation(async (params) => {
      rows = [...rows, { id: 'm1', sessionId: 's1', role: 'user', content: params.content, createdAt: 2 }];
    });
    app = mount(CompanionPanel, {
      target: document.body,
      props: {
        title: 'AI 伴学',
        spaceId: 'sp1',
        lessonId: 'l1',
        sessionTitle: '高等数学 · 第 3 讲 极限',
        emptyHint: '旧提示'
      }
    });

    await vi.waitFor(() => expect(document.body.textContent).toContain('小田，'));
    expect(document.querySelector('.welcome-bubble')?.getAttribute('aria-label')).toContain('《第 3 讲 极限》');
    const chips = Array.from(document.querySelectorAll<HTMLButtonElement>('.welcome-chip')).map(
      (b) => b.textContent?.trim()
    );
    expect(chips).toEqual(['这页讲了什么', '帮我出两道题']);
    expect(api.createChatSession).not.toHaveBeenCalled();

    document.querySelectorAll<HTMLButtonElement>('.welcome-chip')[0].click();
    await vi.waitFor(() => expect(api.sendChatMessageStream).toHaveBeenCalledTimes(1));
    expect(api.createChatSession).toHaveBeenCalledTimes(1);
    const sent = api.sendChatMessageStream.mock.calls[0][0];
    expect(sent.content).toBe('这页讲了什么');
    expect(sent.lessonId).toBe('l1');

    // The opening line stays at the top after the first message.
    await vi.waitFor(() => expect(document.body.textContent).toContain('这页讲了什么'));
    expect(document.querySelector('.welcome-bubble')?.getAttribute('aria-label')).toContain('小田，');
    expect(document.querySelectorAll('.welcome-chip').length).toBe(2);
  });

  it('mentions the exam name and offers exam quick questions', async () => {
    api.getExamPlan.mockResolvedValue({
      id: 'e1',
      title: '高数期末',
      date: '2026-12-30',
      kind: 'final',
      spaceIds: ['sp1'],
      scopeText: '',
      lessonIds: [],
      knowledgePointIds: [],
      referenceArticleIds: [],
      stage: 'outline',
      createdAt: 1,
      updatedAt: 1
    });
    app = mount(CompanionPanel, {
      target: document.body,
      props: {
        title: '备考问答',
        spaceId: 'sp1',
        examPlanId: 'e1',
        sessionTitle: '高数期末 · 备考',
        emptyHint: '旧提示'
      }
    });
    await vi.waitFor(() => expect(document.body.textContent).toContain('「高数期末」'));
    const greeting = document.querySelector('.welcome-bubble')?.getAttribute('aria-label') ?? '';
    expect(greeting).not.toContain('同学');
    expect(
      Array.from(document.querySelectorAll('.welcome-chip')).map((b) => b.textContent?.trim())
    ).toEqual(['带我做第一题', '这页考什么', '先讲讲考点']);
    expect(api.sendChatMessageStream).not.toHaveBeenCalled();
  });

  it('does not show the welcome line when the conversation already has messages', async () => {
    api.getExamPlan.mockResolvedValue({
      id: 'e1',
      title: '高数期末',
      date: '2026-12-30',
      kind: 'final',
      spaceIds: ['sp1'],
      scopeText: '',
      lessonIds: [],
      knowledgePointIds: [],
      referenceArticleIds: [],
      stage: 'outline',
      createdAt: 1,
      updatedAt: 1
    });
    const session = {
      id: 's-old',
      spaceId: 'sp1',
      examPlanId: 'e1',
      title: '会话',
      sourceMode: 'chat',
      createdAt: 1,
      updatedAt: 2
    };
    api.listChatSessions.mockResolvedValue([session]);
    rows = [{ id: 'm0', sessionId: 's-old', role: 'user', content: '之前问过的问题', createdAt: 1 }];
    app = mount(CompanionPanel, {
      target: document.body,
      props: {
        title: '备考问答',
        spaceId: 'sp1',
        examPlanId: 'e1',
        sessionTitle: '高数期末 · 备考',
        emptyHint: '旧提示'
      }
    });
    await vi.waitFor(() => expect(document.body.textContent).toContain('之前问过的问题'));
    expect(document.querySelector('.welcome-bubble')).toBeNull();
    await settle();
    expect(document.body.textContent).not.toContain('「高数期末」');
  });

  it('collapses the answer for 考考我, supports 回忆选中 and keeps normal chat after closing', async () => {
    rows = [
      { id: 'u1', sessionId: 's1', role: 'user', content: '熵为什么增加？', createdAt: 1 },
      { id: 'a1', sessionId: 's1', role: 'assistant', content: '孤立系统中熵总是增加。', createdAt: 2 }
    ];
    api.listChatSessions.mockResolvedValue([
      { id: 's1', spaceId: 'sp1', lessonId: 'l1', title: '会话', sourceMode: 'chat', createdAt: 1, updatedAt: 2 }
    ]);
    app = mount(CompanionPanel, {
      target: document.body,
      props: {
        title: 'AI 伴学',
        spaceId: 'sp1',
        lessonId: 'l1',
        selection: '函数在区间上一致连续的定义说明',
        sessionTitle: '高等数学 · 第 3 讲 极限',
        emptyHint: '旧提示'
      }
    });
    await vi.waitFor(() => expect(document.querySelector('.assistant-content')).not.toBeNull());
    const quiz = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
      (item) => item.textContent?.trim() === '考考我'
    );
    expect(quiz).toBeTruthy();
    quiz!.click();
    await vi.waitFor(() => expect(document.querySelector('.recall-panel')).not.toBeNull());
    expect(document.querySelector('.assistant-content')).toBeNull();
    expect(document.body.textContent).toContain('不看上面的解释');
    expect(api.sendChatMessageStream).not.toHaveBeenCalled();

    const close = document.querySelector<HTMLButtonElement>('.recall-panel button[aria-label="关闭回忆面板"]');
    expect(close).toBeTruthy();
    close!.click();
    await vi.waitFor(() => expect(document.querySelector('.recall-panel')).toBeNull());
    expect(document.querySelector('.assistant-content')).not.toBeNull();

    const recallSelection = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
      (item) => item.textContent?.trim() === '回忆选中'
    );
    expect(recallSelection).toBeTruthy();
    recallSelection!.click();
    await vi.waitFor(() => expect(document.querySelector('.recall-panel')).not.toBeNull());
    expect(document.body.textContent).toContain('试着回忆');
    expect(api.sendChatMessageStream).not.toHaveBeenCalled();
  });
});
