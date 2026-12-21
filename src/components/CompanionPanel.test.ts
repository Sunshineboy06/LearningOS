import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';

type Row = {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  examSheetId?: string;
  studyResults?: import('./agent/contract').StudyResult[];
  citations?: unknown[];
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
    openBookBrowser: vi.fn(async () => {}),
    listStudyTasks: vi.fn(async () => []),
    createStudyTask: vi.fn(async () => ({})),
    formatLocalDate: vi.fn(() => '2099-01-01'),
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
    getChatSession: vi.fn(async (_id: string): Promise<Record<string, unknown> | undefined> => undefined),
    getExamPlan: vi.fn(async (_id: string): Promise<Record<string, unknown> | undefined> => undefined),
    getFlashcard: vi.fn(async (_id: string): Promise<Record<string, unknown> | undefined> => undefined),
    getLesson: vi.fn(async (_id: string): Promise<Record<string, unknown> | undefined> => undefined),
    getNote: vi.fn(async (_id: string): Promise<Record<string, unknown> | undefined> => undefined),
    listExamSheets: vi.fn(async (_planId: string): Promise<Record<string, unknown>[]> => []),
    listQuestions: vi.fn(async (_spaceId: string): Promise<Record<string, unknown>[]> => []),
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
      async (_params: {
        content: string;
        lessonId?: string;
        signal?: AbortSignal;
        onToolEvent?: (event: unknown) => void;
        [key: string]: unknown;
      }): Promise<void> => {}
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
import CompanionSwitchHarness from './agent/CompanionSwitchHarness.svelte';

let app: ReturnType<typeof mount> | null = null;
let rows: Row[] = [];

const findButton = (label: string, root: ParentNode = document) =>
  Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(
    (item) => item.textContent?.replace(/\s+/g, ' ').trim() === label
  );

const settle = async () => {
  for (let i = 0; i < 4; i++) await Promise.resolve();
  flushSync();
};

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  if (typeof location !== 'undefined') location.hash = '';
  rows = [];
  api.listChatMessages.mockImplementation(async () => rows);
  api.listChatSessions.mockResolvedValue([]);
  api.getChatSession.mockResolvedValue(undefined);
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

  it('waits for approval before opening books and writing a suggested task', async () => {
    api.listChatSessions.mockResolvedValue([session]);
    rows = [
      { id: 'u', sessionId: 's1', role: 'user', content: '找书并安排学习', createdAt: 1 },
      { id: 'a', sessionId: 's1', role: 'assistant', content: '建议书名：《数学分析》\n今日任务：复习极限', createdAt: 2 }
    ];
    mountCompanion();
    await vi.waitFor(() => expect(findButton('加入今日计划 · 复习极限')).toBeTruthy());
    expect(api.openBookBrowser).not.toHaveBeenCalled();
    expect(api.createStudyTask).not.toHaveBeenCalled();
    findButton('在 Z-Library 搜索《数学分析》 ↗')!.click();
    expect(api.openBookBrowser).toHaveBeenCalledWith('数学分析');
    findButton('加入今日计划 · 复习极限')!.click();
    await vi.waitFor(() => expect(api.createStudyTask).toHaveBeenCalledWith({
      title: '复习极限', dueDate: '2099-01-01', spaceId: 'sp1', sourceType: 'ai'
    }));
  });

  it('accepts natural requests without inserting task templates', async () => {
    mountCompanion();
    flushSync();
    const input = document.querySelector<HTMLTextAreaElement>('[data-companion-input]')!;
    input.value = '我不理解这一行，先给点提示';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect(input.value).toBe('我不理解这一行，先给点提示');
    expect(findButton('转为多步任务')).toBeUndefined();
    expect(findButton('梳理本讲')).toBeUndefined();
    expect(api.sendChatMessageStream).not.toHaveBeenCalled();
  });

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

describe('CompanionPanel study tool progress and results', () => {
  const session = {
    id: 's1',
    spaceId: 'sp1',
    lessonId: 'l1',
    title: '会话',
    sourceMode: 'chat',
    createdAt: 1,
    updatedAt: 2
  };

  function mountCompanion(extra: Record<string, unknown> = {}) {
    app = mount(CompanionPanel, {
      target: document.body,
      props: {
        title: 'AI 伴学',
        spaceId: 'sp1',
        lessonId: 'l1',
        sessionTitle: '高等数学 · 第 3 讲',
        emptyHint: '旧提示',
        ...extra
      }
    });
  }

  it('merges live tool events by callId, shows plain progress, and replaces them with persisted results', async () => {
    api.listChatSessions.mockResolvedValue([session]);
    let captured: Record<string, unknown> | null = null;
    let resolveSend: (() => void) | null = null;
    api.sendChatMessageStream.mockImplementation(
      (params: Record<string, unknown>) =>
        new Promise<void>((resolve) => {
          captured = params;
          resolveSend = resolve;
        })
    );
    mountCompanion();
    await vi.waitFor(() => expect(document.querySelector('.composer-input')).not.toBeNull());
    const textarea = document.querySelector<HTMLTextAreaElement>('.composer-input')!;
    textarea.value = '先查资料，再把刚才那段存成笔记';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    findButton('发送')!.click();
    await vi.waitFor(() => expect(captured).not.toBeNull());
    const emit = (event: Record<string, unknown>) => (captured!.onToolEvent as (e: unknown) => void)(event);

    emit({ callId: 'call-1', tool: 'search', state: 'running' });
    emit({ callId: 'call-2', tool: 'save_note', state: 'running' });
    await settle();
    expect(document.querySelectorAll('.tool-row')).toHaveLength(2);
    expect(document.body.textContent).toContain('检索');
    expect(document.body.textContent).toContain('正在保存笔记…');
    expect(findButton('停止')).toBeTruthy();
    expect(document.querySelector<HTMLTextAreaElement>('.composer-input')).not.toBeNull();

    emit({ callId: 'call-1', tool: 'search', state: 'done', result: { kind: 'evidence', count: 2, label: '查到 2 处相关资料' } });
    emit({ callId: 'call-2', tool: 'save_note', state: 'done', result: { kind: 'note', id: 'note-1', label: '极限定义与推导' } });
    await settle();
    expect(document.querySelectorAll('.tool-row')).toHaveLength(2);
    expect(document.body.textContent).toContain('查到 2 处相关资料');
    expect(document.body.textContent).toContain('极限定义与推导');

    rows = [
      { id: 'u1', sessionId: 's1', role: 'user', content: '先查资料，再把刚才那段存成笔记', createdAt: 10 },
      {
        id: 'a1',
        sessionId: 's1',
        role: 'assistant',
        content: '已经查好并保存成笔记。',
        studyResults: [{ kind: 'note', id: 'note-1', label: '极限定义与推导' }],
        createdAt: 11
      }
    ];
    resolveSend!();
    await vi.waitFor(() => expect(document.querySelector('.assistant-content')).not.toBeNull());
    await settle();
    expect(document.querySelector('.tool-trail')).toBeNull();
    expect(findButton('打开笔记')).toBeTruthy();
    expect(document.body.textContent).toContain('极限定义与推导');
  });

  it('shows failed tool reasons and keeps successful partial results openable after a failed turn', async () => {
    api.listChatSessions.mockResolvedValue([session]);
    rows = [];
    api.sendChatMessageStream.mockImplementation(async (params: { content: string; onToolEvent?: (e: unknown) => void }) => {
      rows = [{ id: 'u1', sessionId: 's1', role: 'user', content: params.content, createdAt: 10 }];
      params.onToolEvent?.({ callId: 'c1', tool: 'search', state: 'running' });
      params.onToolEvent?.({ callId: 'c1', tool: 'search', state: 'done', result: { kind: 'evidence', count: 2, label: '查到 2 处' } });
      params.onToolEvent?.({ callId: 'c2', tool: 'save_note', state: 'running' });
      params.onToolEvent?.({ callId: 'c2', tool: 'save_note', state: 'done', result: { kind: 'note', id: 'note-1', label: '极限定义与推导' } });
      params.onToolEvent?.({ callId: 'c3', tool: 'make_card', state: 'running' });
      params.onToolEvent?.({ callId: 'c3', tool: 'make_card', state: 'failed', message: '<img src=x onerror=alert(1)>卡片正面不能为空' });
      throw new api.AiError('network', 'AI 服务暂时不可用，请稍后再试');
    });
    mountCompanion();
    await vi.waitFor(() => expect(document.querySelector('.composer-input')).not.toBeNull());
    const textarea = document.querySelector<HTMLTextAreaElement>('.composer-input')!;
    textarea.value = '存笔记并做卡';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    findButton('发送')!.click();

    await vi.waitFor(() => expect(document.querySelector('.user-message-actions.is-failed')).not.toBeNull());
    expect(document.querySelector('.tool-trail')?.textContent).toContain('卡片正面不能为空');
    expect(document.querySelector('.tool-trail img')).toBeNull();
    expect(document.querySelector('.tool-row.is-failed .tool-state')?.textContent).toBe('未完成');
    expect(document.body.textContent).toContain('上面已完成的学习动作已经真实保存');
    expect(findButton('打开笔记')).toBeTruthy();
    expect(findButton('重新发送')).toBeTruthy();
    expect(findButton('撤回修改')).toBeTruthy();
  });

  it('keeps a host refusal notice after a completed turn and never shows a success card for it', async () => {
    api.listChatSessions.mockResolvedValue([session]);
    rows = [];
    api.sendChatMessageStream.mockImplementation(async (params: { content: string; onToolEvent?: (e: unknown) => void }) => {
      params.onToolEvent?.({ callId: 'r1', tool: 'make_card', state: 'running' });
      params.onToolEvent?.({
        callId: 'r1',
        tool: 'make_card',
        state: 'failed',
        message: '用户已明确要求不制作闪卡，宿主已拦截写入并保留原状。'
      });
      rows = [
        { id: 'u-refuse', sessionId: 's1', role: 'user', content: params.content, createdAt: 10 },
        { id: 'a-refuse', sessionId: 's1', role: 'assistant', content: '按你的要求，我只解释导数，没有制作闪卡。', createdAt: 11 }
      ];
    });
    mountCompanion();
    await vi.waitFor(() => expect(document.querySelector('.composer-input')).not.toBeNull());
    const textarea = document.querySelector<HTMLTextAreaElement>('.composer-input')!;
    textarea.value = '只解释导数，绝对不要做卡片。';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    findButton('发送')!.click();
    await vi.waitFor(() => expect(document.querySelector('.assistant-content')).not.toBeNull());
    await settle();
    expect(document.querySelector('.tool-row.is-tone-rejected .tool-state')?.textContent).toBe('未执行');
    expect(document.querySelector('.tool-trail')?.textContent).toContain('已按你的要求不制作闪卡，本次没有写入。');
    expect(document.querySelector('.tool-trail')?.textContent).not.toContain('宿主已拦截');
    expect(document.querySelector('.study-card')).toBeNull();
    expect(findButton('打开闪卡')).toBeFalsy();
  });

  it('keeps a persisted success card and the failed step notice in a partial multi-action turn', async () => {
    api.listChatSessions.mockResolvedValue([session]);
    rows = [];
    api.sendChatMessageStream.mockImplementation(async (params: { content: string; onToolEvent?: (e: unknown) => void }) => {
      params.onToolEvent?.({ callId: 'p1', tool: 'save_note', state: 'running' });
      params.onToolEvent?.({ callId: 'p1', tool: 'save_note', state: 'done', result: { kind: 'note', id: 'note-1', label: '差商极限的定义' } });
      params.onToolEvent?.({ callId: 'p2', tool: 'make_card', state: 'running' });
      params.onToolEvent?.({
        callId: 'p2',
        tool: 'make_card',
        state: 'failed',
        message: '工具参数包含未允许的字段，未执行该操作。'
      });
      rows = [
        { id: 'u-part', sessionId: 's1', role: 'user', content: params.content, createdAt: 10 },
        {
          id: 'a-part', sessionId: 's1', role: 'assistant', content: '笔记已保存；闪卡这一步没有完成。',
          studyResults: [{ kind: 'note', id: 'note-1', label: '差商极限的定义' }],
          createdAt: 11
        }
      ];
    });
    mountCompanion();
    await vi.waitFor(() => expect(document.querySelector('.composer-input')).not.toBeNull());
    const textarea = document.querySelector<HTMLTextAreaElement>('.composer-input')!;
    textarea.value = '把刚才那段存成笔记，再做一张卡。';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    findButton('发送')!.click();
    await vi.waitFor(() => expect(document.querySelector('.assistant-content')).not.toBeNull());
    await settle();
    expect(document.body.textContent).toContain('把刚才那段存成笔记，再做一张卡。');
    expect(document.querySelectorAll('.study-card')).toHaveLength(1);
    expect(findButton('打开笔记')).toBeTruthy();
    expect(findButton('打开闪卡')).toBeFalsy();
    expect(document.querySelector('.tool-row.is-failed .tool-state')?.textContent).toBe('未完成');
    expect(document.querySelector('.tool-trail')?.textContent).toContain('工具参数包含未允许的字段');
    expect(document.querySelector('.tool-trail')?.textContent).not.toContain('差商极限的定义');
  });

  it('keeps the original question and a newly typed draft when a clarification request completes', async () => {
    api.listChatSessions.mockResolvedValue([session]);
    let captured: Record<string, unknown> | null = null;
    let resolveSend: (() => void) | null = null;
    api.sendChatMessageStream.mockImplementation((params: Record<string, unknown>) => {
      captured = params;
      return new Promise<void>((resolve) => { resolveSend = resolve; });
    });
    mountCompanion({ examPlanId: 'plan-multi' });
    await vi.waitFor(() => expect(document.querySelector('.composer-input')).not.toBeNull());
    const textarea = document.querySelector<HTMLTextAreaElement>('.composer-input')!;
    textarea.value = '把刚才那段存成笔记';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    findButton('发送')!.click();
    await vi.waitFor(() => expect(captured).not.toBeNull());
    const emit = captured!.onToolEvent as (e: unknown) => void;
    emit({ callId: 'cl1', tool: 'save_note', state: 'running' });
    emit({
      callId: 'cl1',
      tool: 'save_note',
      state: 'failed',
      message: '当前考试涵盖多门课程（「高等数学」、「数学分析」），目标课程不明确。请先询问学生要保存到哪一门课，不要擅自写入。'
    });
    await settle();

    textarea.value = '我还在想别的问题';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    rows = [
      { id: 'u-clar', sessionId: 's1', role: 'user', content: '把刚才那段存成笔记', createdAt: 10 },
      { id: 'a-clar', sessionId: 's1', role: 'assistant', content: '请告诉我保存到「高等数学」还是「数学分析」？', createdAt: 11 }
    ];
    resolveSend!();
    await vi.waitFor(() => expect(document.querySelector('.assistant-content')).not.toBeNull());
    await settle();
    expect(document.querySelectorAll('.assistant-content')).toHaveLength(1);
    expect(document.body.textContent).toContain('把刚才那段存成笔记');
    expect(textarea.value).toBe('我还在想别的问题');
    expect(document.querySelector('.tool-row.is-tone-clarify .tool-state')?.textContent).toBe('需要确认');
    expect(document.querySelector('.tool-trail')?.textContent).toContain('当前考试涵盖多门课程（「高等数学」、「数学分析」），目标课程不明确。');
    expect(document.querySelector('.tool-trail')?.textContent).not.toContain('请先询问学生');
    expect(document.querySelector('.study-card')).toBeNull();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('keeps a newly typed draft when restoring a failed question for editing', async () => {
    api.listChatSessions.mockResolvedValue([session]);
    api.sendChatMessageStream.mockImplementation(async (params: { content: string }) => {
      rows = [{ id: 'u1', sessionId: 's1', role: 'user', content: params.content, createdAt: 10 }];
      throw new api.AiError('network', 'AI 服务暂时不可用，请稍后再试');
    });
    mountCompanion();
    await vi.waitFor(() => expect(document.querySelector('.composer-input')).not.toBeNull());
    const textarea = document.querySelector<HTMLTextAreaElement>('.composer-input')!;
    textarea.value = '原来的问题';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    findButton('发送')!.click();
    await vi.waitFor(() => expect(document.querySelector('.user-message-actions.is-failed')).not.toBeNull());

    textarea.value = '我正在输入的新草稿';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    findButton('撤回修改', document.querySelector('.user-message-actions.is-failed')!)!.click();
    await vi.waitFor(() => expect(textarea.value).toBe('原来的问题'));
    expect(document.querySelector('.draft-stash')?.textContent).toContain('已保留你刚才输入的新草稿');
    findButton('换回草稿')!.click();
    await vi.waitFor(() => expect(textarea.value).toBe('我正在输入的新草稿'));
    expect(document.querySelector('.draft-stash')?.textContent).toContain('已保留');
  });

  it('ignores late tool events and results after switching lessons and aborts the old turn', async () => {
    const sessionL1 = { ...session, id: 's-l1', lessonId: 'l1' };
    const sessionL2 = { ...session, id: 's-l2', lessonId: 'l2', title: '第二讲会话' };
    api.listChatSessions.mockResolvedValue([sessionL1, sessionL2]);
    api.listChatMessages.mockImplementation(async (sessionId: string) =>
      sessionId === 's-l2'
        ? [{ id: 'l2-u', sessionId: 's-l2', role: 'user', content: '第二讲已有的问题', createdAt: 5 }]
        : rows
    );
    let captured: Record<string, unknown> | null = null;
    let resolveSend: (() => void) | null = null;
    api.sendChatMessageStream.mockImplementation(
      (params: Record<string, unknown>) =>
        new Promise<void>((resolve) => {
          captured = params;
          resolveSend = resolve;
        })
    );
    app = mount(CompanionSwitchHarness, { target: document.body, props: { initialLesson: 'l1' } });
    await vi.waitFor(() => expect(document.querySelector('.composer-input')).not.toBeNull());
    const textarea = document.querySelector<HTMLTextAreaElement>('.composer-input')!;
    textarea.value = '第一讲的问题';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    findButton('发送')!.click();
    await vi.waitFor(() => expect(captured).not.toBeNull());
    const oldEmit = captured!.onToolEvent as (e: unknown) => void;
    oldEmit({ callId: 'old-1', tool: 'save_note', state: 'running' });
    await settle();

    const instance = app as unknown as { switchTo?: (id: string) => void };
    expect(typeof instance.switchTo).toBe('function');
    instance.switchTo!('l2');
    await vi.waitFor(() => expect(document.body.textContent).toContain('第二讲已有的问题'));
    expect((captured!.signal as AbortSignal).aborted).toBe(true);

    oldEmit({ callId: 'old-1', tool: 'save_note', state: 'done', result: { kind: 'note', id: 'note-old', label: '旧讲的笔记' } });
    rows = [
      { id: 'old-u', sessionId: 's-l1', role: 'user', content: '第一讲的问题', createdAt: 10 },
      {
        id: 'old-a',
        sessionId: 's-l1',
        role: 'assistant',
        content: '旧讲回答',
        studyResults: [{ kind: 'note', id: 'note-old', label: '旧讲的笔记' }],
        createdAt: 11
      }
    ];
    resolveSend!();
    await settle();
    await new Promise((r) => setTimeout(r, 20));
    await settle();
    expect(document.body.textContent).not.toContain('旧讲的笔记');
    expect(document.body.textContent).not.toContain('旧讲回答');
    expect(document.body.textContent).toContain('第二讲已有的问题');
    expect(document.querySelector('.tool-trail')).toBeNull();
  });

  it('stops an in-flight turn, settles running actions as cancelled, and allows editing the original question', async () => {
    api.listChatSessions.mockResolvedValue([session]);
    rows = [];
    let captured: Record<string, unknown> | null = null;
    api.sendChatMessageStream.mockImplementation((params: {
      content: string;
      signal?: AbortSignal;
      onToolEvent?: (e: unknown) => void;
      [key: string]: unknown;
    }) => {
      captured = params;
      rows = [{ id: 'u-stop', sessionId: 's1', role: 'user', content: String(params.content), createdAt: 10 }];
      params.onToolEvent?.({ callId: 'c1', tool: 'make_card', state: 'running' });
      return new Promise<void>((_resolve, reject) => {
        params.signal?.addEventListener('abort', () => {
          reject(new api.AiError('aborted', '已停止'));
        });
      });
    });
    mountCompanion();
    await vi.waitFor(() => expect(document.querySelector('.composer-input')).not.toBeNull());
    const textarea = document.querySelector<HTMLTextAreaElement>('.composer-input')!;
    textarea.value = '把刚才那段做成闪卡';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    findButton('发送')!.click();
    await vi.waitFor(() => expect(document.querySelector('.tool-trail')?.textContent).toContain('正在制作闪卡'));
    findButton('停止')!.click();
    await vi.waitFor(() => expect((captured!.signal as AbortSignal).aborted).toBe(true));
    await vi.waitFor(() => expect(document.querySelector('.tool-trail')?.textContent ?? '').toContain('已停止，未完成的操作不会保存'));
    expect(document.body.textContent).toContain('未收到回复');
    expect(findButton('重新发送')).toBeTruthy();
    findButton('撤回修改')!.click();
    await vi.waitFor(() => expect(textarea.value).toBe('把刚才那段做成闪卡'));
    expect(document.querySelector('.tool-trail')).toBeNull();
  });

  it('aborts an in-flight request when the companion closes so late results cannot land elsewhere', async () => {
    api.listChatSessions.mockResolvedValue([session]);
    let captured: Record<string, unknown> | null = null;
    api.sendChatMessageStream.mockImplementation((params: Record<string, unknown>) => {
      captured = params;
      return new Promise(() => {});
    });
    mountCompanion();
    await vi.waitFor(() => expect(document.querySelector('.composer-input')).not.toBeNull());
    const textarea = document.querySelector<HTMLTextAreaElement>('.composer-input')!;
    textarea.value = '继续讲';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    findButton('发送')!.click();
    await vi.waitFor(() => expect(captured).not.toBeNull());
    unmount(app!);
    app = null;
    expect((captured!.signal as AbortSignal).aborted).toBe(true);
    document.body.innerHTML = '';
  });

  it('renders historical studyResults and deduplicates legacy examSheetId with an outline result', async () => {
    api.listChatSessions.mockResolvedValue([session]);
    rows = [
      { id: 'u1', sessionId: 's1', role: 'user', content: '整理一下', createdAt: 1 },
      {
        id: 'a1',
        sessionId: 's1',
        role: 'assistant',
        content: '已整理。',
        examSheetId: 'sheet-1',
        studyResults: [
          { kind: 'outline', id: 'sheet-1', label: '新版考点梳理' },
          { kind: 'note', id: 'note-1', label: '极限定义与推导' }
        ],
        createdAt: 2
      }
    ];
    mountCompanion({ examPlanId: 'plan-1', onOpenOutline: vi.fn() });
    await vi.waitFor(() => expect(document.querySelector('.study-results')).not.toBeNull());
    const outlineButtons = Array.from(document.querySelectorAll('button')).filter((b) => b.textContent?.includes('考点梳理'));
    expect(outlineButtons).toHaveLength(1);
    expect(findButton('打开笔记')).toBeTruthy();

    api.getNote.mockResolvedValue({ id: 'note-1', title: '极限定义与推导' });
    findButton('打开笔记')!.click();
    await vi.waitFor(() => expect(location.hash).toBe('#/footprints?tab=notes&note=note-1'));
  });
});

describe('CompanionPanel deep-linked session', () => {
  it('activates the requested session instead of the latest one and reports missing sessions', async () => {
    api.listChatSessions.mockResolvedValue([
      { id: 'latest', spaceId: 'sp1', lessonId: 'l1', title: '最新会话', sourceMode: 'chat', createdAt: 1, updatedAt: 99 }
    ]);
    api.getChatSession.mockResolvedValue({
      id: 'deep-session',
      spaceId: 'sp1',
      lessonId: 'l1',
      title: '指定会话',
      sourceMode: 'chat',
      createdAt: 1,
      updatedAt: 2
    });
    rows = [
      { id: 'd1', sessionId: 'deep-session', role: 'user', content: '指定会话里的消息', createdAt: 1 }
    ];
    app = mount(CompanionPanel, {
      target: document.body,
      props: {
        title: 'AI 伴学',
        spaceId: 'sp1',
        lessonId: 'l1',
        initialSessionId: 'deep-session',
        sessionTitle: '高等数学 · 第 3 讲',
        emptyHint: '旧提示'
      }
    });
    await vi.waitFor(() => expect(document.body.textContent).toContain('指定会话里的消息'));
    expect(api.getChatSession).toHaveBeenCalledWith('deep-session');
    expect(api.sendChatMessageStream).not.toHaveBeenCalled();

    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';
    rows = [];
    api.getChatSession.mockResolvedValue(undefined);
    app = mount(CompanionPanel, {
      target: document.body,
      props: {
        title: 'AI 伴学',
        spaceId: 'sp1',
        lessonId: 'l1',
        initialSessionId: 'missing-session',
        sessionTitle: '高等数学 · 第 3 讲',
        emptyHint: '旧提示'
      }
    });
    await vi.waitFor(() => expect(document.body.textContent).toContain('找不到这个对话'));
    const openDefault = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find((btn) =>
      btn.textContent?.includes('打开当前对话')
    );
    expect(openDefault).toBeTruthy();
  });
});
