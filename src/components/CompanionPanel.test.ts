import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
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
  turnMetrics?: import('../lib').AgentTurnMetricsSummary;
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
    getIcePageContext: vi.fn(() => ({
      page: 'lesson',
      route: '#/lessons/l1',
      title: '第三讲',
      spaceId: 'sp1',
      lessonId: 'l1'
    })),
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
    onProvidersChanged: vi.fn(() => () => {}),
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
    ),
    shouldOfferDiagramInteraction: vi.fn(() => false),
    chatClientLabel: vi.fn((client?: string) =>
      client === 'mobile' ? '移动端' : client === 'web' ? '网页端' : '桌面端'
    ),
    listChatFolders: vi.fn(async (): Promise<Array<{ id: string; name: string; createdAt: number; updatedAt: number }>> => []),
    createChatFolder: vi.fn(async (name: string) => ({ id: 'folder-1', name, createdAt: 1, updatedAt: 1 })),
    deleteChatFolder: vi.fn(async () => {}),
    assignChatSessionFolder: vi.fn(async () => {}),
    listSpaces: vi.fn(async (): Promise<Array<{ id: string; name: string }>> => []),
    groupChatHistory: vi.fn(
      (
        sessions: Array<Record<string, any>>,
        options: { spaces?: Array<{ id: string; name: string }>; folders?: Array<{ id: string; name: string }> } = {}
      ) => {
        const folders = options.folders ?? [];
        const spaces = options.spaces ?? [];
        const folderIds = new Set(folders.map((folder) => folder.id));
        const spaceNames = new Map(spaces.map((space) => [space.id, space.name]));
        const top = sessions.filter((session) => !session.parentSessionId);
        const folderGroups = folders.map((folder) => ({
          folderId: folder.id,
          name: folder.name,
          sessions: top.filter((session) => session.folderId === folder.id)
        }));
        const courseGroups = [...spaceNames.entries()]
          .map(([spaceId, title]) => ({
            spaceId,
            title,
            sessions: top.filter(
              (session) =>
                !(session.folderId && folderIds.has(session.folderId)) && session.spaceId === spaceId
            )
          }))
          .filter((group) => group.sessions.length > 0);
        const unclassified = (['desktop', 'mobile', 'web'] as const)
          .map((client) => ({
            client,
            label: client === 'mobile' ? '移动端' : client === 'web' ? '网页端' : '桌面端',
            sessions: top.filter(
              (session) =>
                !(session.folderId && folderIds.has(session.folderId)) &&
                !spaceNames.has(session.spaceId) &&
                (session.client ?? 'desktop') === client
            )
          }))
          .filter((group) => group.sessions.length > 0);
        return { folders: folderGroups, courses: courseGroups, unclassified };
      }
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
  api.aiConfigured.mockReturnValue(false);
  api.isProviderUsable.mockReturnValue(true);
  api.listAiProviders.mockReturnValue([
    { id: 'local', label: '本地假 AI', model: 'fake', enabled: true, apiKey: 'test', baseUrl: 'http://127.0.0.1:9/v1' }
  ]);
  if (typeof location !== 'undefined') location.hash = '';
  rows = [];
  api.listChatMessages.mockImplementation(async () => rows);
  api.listChatSessions.mockResolvedValue([]);
  api.listChatFolders.mockResolvedValue([]);
  api.listSpaces.mockResolvedValue([]);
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

  it('renders the full context hint with wrap-safe text and a complete title', async () => {
    const label = '本课程的笔记、板书、转写与课件，回答会标出完整出处和页码便于回看';
    app = mount(CompanionPanel, {
      target: document.body,
      props: {
        title: 'AI 伴学',
        spaceId: 'sp1',
        lessonId: 'l1',
        sessionTitle: '高等数学 · 第 3 讲 极限',
        emptyHint: '旧提示',
        contextLabel: label
      }
    });
    await vi.waitFor(() => expect(document.querySelector('.ctx-line')).not.toBeNull());
    const line = document.querySelector<HTMLElement>('.ctx-line')!;
    const textNode = line.querySelector<HTMLElement>('.ctx-text');
    const source = readFileSync(resolve(process.cwd(), 'src/components/CompanionPanel.svelte'), 'utf8');
    expect(line.getAttribute('title')).toBe(
      `${label}。需要时可自动补查，最多额外调用模型 3 次。`
    );
    expect(line.querySelector('svg')).not.toBeNull();
    expect(textNode?.textContent).toBe(`AI 会参考：${label}`);
    // happy-dom has no layout engine, so assert the CSS/structure contract that keeps the
    // full hint wrapping inside the panel instead of a vacuous viewport width comparison.
    expect(source).toMatch(/\.ctx-line\s*\{[^}]*display:\s*flex/);
    expect(source).toMatch(/\.ctx-line\s*\{[^}]*min-width:\s*0/);
    expect(source).toMatch(/\.ctx-line\s*\{[^}]*white-space:\s*normal/);
    expect(source).toMatch(/\.ctx-text\s*\{[^}]*flex:\s*1\s+1\s+auto/);
    expect(source).toMatch(/\.ctx-text\s*\{[^}]*min-width:\s*0/);
    expect(source).toMatch(/\.ctx-text\s*\{[^}]*overflow-wrap:\s*anywhere/);
    expect(source).toMatch(/\.ctx-text\s*\{[^}]*text-wrap:\s*pretty/);
    expect(source).toMatch(/\.ctx-line\s*:\s*global\(svg\)\s*\{[^}]*flex:\s*none/);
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

  it('renders a persisted cancelled study task card after reopening the session', async () => {
    api.listChatSessions.mockResolvedValue([session]);
    rows = [
      { id: 'u-cancel', sessionId: 's1', role: 'user', content: '周五那个任务取消掉', createdAt: 1 },
      {
        id: 'a-cancel',
        sessionId: 's1',
        role: 'assistant',
        content: '已取消这个学习任务。',
        studyResults: [
          {
            kind: 'study_task',
            id: 'task-cancel',
            spaceId: 'sp1',
            dueDate: '2099-01-05',
            action: 'cancelled',
            label: '已取消 · 周五复习极限'
          }
        ],
        createdAt: 2
      }
    ];
    mountCompanion();
    await vi.waitFor(() => expect(document.querySelector('.study-results')).not.toBeNull());
    const cardText = document.querySelector('.study-results')?.textContent ?? '';
    expect(cardText).toContain('学习任务');
    expect(cardText).toContain('已取消 · 周五复习极限');
    expect(cardText).toContain('已移入可恢复回收站');
    expect(findButton('查看计划')).toBeUndefined();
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

describe('CompanionPanel Ice experience', () => {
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

  function avatarState(): string | null {
    return document.querySelector('[data-ice-avatar]')?.getAttribute('data-state') ?? null;
  }

  function typeAndSend(text: string) {
    const textarea = document.querySelector<HTMLTextAreaElement>('.composer-input')!;
    textarea.value = text;
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    findButton('发送')!.click();
  }

  it('upgrades legacy panel titles and input hints to Ice but preserves caller-provided Coach titles', async () => {
    api.listChatSessions.mockResolvedValue([session]);
    mountCompanion();
    await vi.waitFor(() => expect(document.querySelector('.welcome-role')).not.toBeNull());
    expect(document.querySelector('.companion')?.getAttribute('aria-label')).toBe('Ice');
    expect(document.querySelector('.head-title')?.textContent?.trim()).toBe('Ice');
    expect(document.querySelector('.head-role')?.textContent?.trim()).toBe('个人管家');
    const input = document.querySelector<HTMLTextAreaElement>('[data-companion-input]')!;
    expect(input.getAttribute('aria-label')).toBe('向 Ice 提问');
    expect(input.getAttribute('placeholder')).toContain('问 Ice');
    expect(document.querySelector('.welcome-role')?.textContent).toContain('Ice');
    expect(avatarState()).toBe('idle');

    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';
    api.listChatSessions.mockResolvedValue([]);
    mountCompanion({ title: '英语 Coach' });
    await vi.waitFor(() => expect(document.querySelector('.welcome-role')).not.toBeNull());
    expect(document.querySelector('.head-title')?.textContent?.trim()).toBe('英语 Coach');
    expect(document.querySelector('.head-role')).toBeNull();
    const coachInput = document.querySelector<HTMLTextAreaElement>('[data-companion-input]')!;
    expect(coachInput.getAttribute('aria-label')).toBe('向 英语 Coach 提问');
    expect(coachInput.getAttribute('placeholder')).toContain('问 英语 Coach');
    expect(document.querySelector('.welcome-role')?.textContent).toContain('英语 Coach');
  });

  it('renders real free-mode example questions and the caller emptyHint', async () => {
    api.sendChatMessageStream.mockImplementation(async (params: { content: string }) => {
      rows = [...rows, { id: 'm-free', sessionId: 's1', role: 'user', content: params.content, createdAt: 2 }];
    });
    app = mount(CompanionPanel, {
      target: document.body,
      props: {
        title: 'Ice',
        spaceId: 'sp1',
        sessionTitle: '自由问答',
        emptyHint: '问问 Ice：打开课程、查找笔记。'
      }
    });
    await vi.waitFor(() => expect(document.querySelector('.welcome-chip')).not.toBeNull());
    const labels = Array.from(document.querySelectorAll('.welcome-chip')).map(
      (b) => b.textContent?.trim() ?? ''
    );
    expect(labels.length).toBeGreaterThanOrEqual(3);
    expect(labels.length).toBeLessThanOrEqual(5);
    expect(labels).not.toContain('随便问问');
    expect(document.querySelector('[data-companion-empty-hint]')?.textContent).toContain('问问 Ice');
    document.querySelectorAll<HTMLButtonElement>('.welcome-chip')[0].click();
    await vi.waitFor(() => expect(api.sendChatMessageStream).toHaveBeenCalledTimes(1));
    expect(api.sendChatMessageStream.mock.calls[0][0].content).toBe(labels[0]);
  });

  it('shows a setup banner above the composer when AI is missing and keeps the inline fallback after sending', async () => {
    api.aiConfigured.mockReturnValue(false);
    api.listAiProviders.mockReturnValue([]);
    const onGoSettings = vi.fn();
    mountCompanion({ onGoSettings });
    await vi.waitFor(() => expect(document.querySelector('[data-companion-ai-banner]')).not.toBeNull());
    const banner = document.querySelector<HTMLElement>('[data-companion-ai-banner]')!;
    expect(banner.textContent).toContain('还没配好 AI');
    const goSettings = Array.from(banner.querySelectorAll<HTMLButtonElement>('button')).find(
      (button) => button.textContent?.trim() === '去设置'
    )!;
    expect(goSettings).toBeTruthy();
    goSettings.click();
    expect(onGoSettings).toHaveBeenCalledTimes(1);

    const textarea = document.querySelector<HTMLTextAreaElement>('.composer-input')!;
    textarea.value = '问一个问题';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    findButton('发送')!.click();
    await vi.waitFor(() => expect(document.querySelector('.alert-error')).not.toBeNull());
    expect(document.querySelector('.alert-error')?.textContent).toContain('还没配好 AI');
    expect(document.querySelector('[data-companion-ai-banner]')).toBeNull();
    expect(api.sendChatMessageStream).not.toHaveBeenCalled();
  });

  it('hides the session usage bar when empty and folds it behind 用量 when metrics exist (D-04)', async () => {
    mountCompanion();
    await settle();
    expect(document.querySelector('[data-ice-session-usage-bar]')).toBeNull();

    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';
    api.listChatSessions.mockResolvedValue([session]);
    rows = [
      { id: 'u-usage', sessionId: 's1', role: 'user', content: '解释极限', createdAt: 1 },
      {
        id: 'a-usage',
        sessionId: 's1',
        role: 'assistant',
        content: '极限描述函数趋近趋势。',
        createdAt: 2,
        turnMetrics: {
          totalMs: 1200,
          firstOutputMs: 320,
          generationMs: 880,
          modelCalls: 1,
          toolCalls: 0,
          succeededTools: 0,
          failedTools: 0,
          cancelledTools: 0,
          contextTokens: 1500,
          contextWindow: 64000,
          usage: { known: true, promptTokens: 1500, completionTokens: 120, totalTokens: 1620 }
        }
      }
    ];
    mountCompanion();
    await vi.waitFor(() => expect(document.querySelector('[data-ice-session-usage-bar]')).not.toBeNull());
    const bar = document.querySelector<HTMLElement>('[data-ice-session-usage-bar]')!;
    const fold = bar.querySelector<HTMLDetailsElement>('details')!;
    expect(fold).not.toBeNull();
    expect(fold.open).toBe(false);
    const summary = fold.querySelector('summary')?.textContent ?? '';
    expect(summary).toContain('用量');
    expect(summary).not.toContain('总上下文');
    expect(summary).not.toContain('Token');
    expect(bar.textContent).toContain('总上下文');
  });

  it('hides study action overload on transactional replies and lets users expand on demand (D-04)', async () => {
    api.listChatSessions.mockResolvedValue([session]);
    rows = [
      { id: 'u-tx', sessionId: 's1', role: 'user', content: '查一下我有哪些课', createdAt: 1 },
      { id: 'a-tx', sessionId: 's1', role: 'assistant', content: '当前共有 3 门课程：高等数学、线性代数、大学物理。', createdAt: 2 }
    ];
    mountCompanion();
    await vi.waitFor(() => expect(document.querySelector('.assistant-content')).not.toBeNull());
    expect(document.querySelector('.answer-actions')).toBeNull();
    const toggle = document.querySelector<HTMLButtonElement>('[data-toggle-study-actions]')!;
    expect(toggle).toBeTruthy();
    expect(toggle.textContent?.trim()).toBe('学习动作');

    toggle.click();
    flushSync();
    expect(document.querySelector('.answer-actions')).not.toBeNull();
    expect(findButton('考考我')).toBeTruthy();
  });

  it('offers a provider selector in the composer and requests fresh page context before sending (D-04 / C-01)', async () => {
    api.listChatSessions.mockResolvedValue([session]);
    api.listAiProviders.mockReturnValue([
      { id: 'p1', label: 'DeepSeek', model: 'deepseek-chat', enabled: true, apiKey: 'k1', baseUrl: 'http://127.0.0.1:9/v1' },
      { id: 'p2', label: 'Qwen', model: 'qwen-plus', enabled: true, apiKey: 'k2', baseUrl: 'http://127.0.0.1:9/v1' }
    ]);
    let freshRequested = 0;
    const onFresh = () => {
      freshRequested += 1;
    };
    window.addEventListener('ice-request-fresh-context', onFresh);
    try {
      mountCompanion();
      await vi.waitFor(() => expect(document.querySelector('.companion-provider-select')).not.toBeNull());
      const trigger = document.querySelector<HTMLButtonElement>('.companion-provider-select button')!;
      trigger.click();
      flushSync();
      const qwenOption = Array.from(document.querySelectorAll<HTMLButtonElement>('[role="option"]')).find((el) =>
        el.textContent?.includes('Qwen')
      )!;
      expect(qwenOption).toBeTruthy();
      qwenOption.click();
      flushSync();

      typeAndSend('帮我查一下今天安排');
      await vi.waitFor(() => expect(api.sendChatMessageStream).toHaveBeenCalledTimes(1));
      expect(freshRequested).toBe(1);
      expect(api.sendChatMessageStream.mock.calls[0][0].providerId).toBe('p2');
    } finally {
      window.removeEventListener('ice-request-fresh-context', onFresh);
    }
  });

  it('starts a new conversation without losing the draft in the composer', async () => {
    api.listChatSessions.mockResolvedValue([session]);
    rows = [
      { id: 'u-old', sessionId: 's1', role: 'user', content: '之前的问题', createdAt: 1 },
      { id: 'a-old', sessionId: 's1', role: 'assistant', content: '之前的回答', createdAt: 2 }
    ];
    mountCompanion();
    await vi.waitFor(() => expect(document.querySelector('.assistant-content')).not.toBeNull());
    const textarea = document.querySelector<HTMLTextAreaElement>('.composer-input')!;
    textarea.value = '我正在写的新问题';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    findButton('新对话')!.click();
    await vi.waitFor(() => expect(document.querySelector('.welcome-bubble')).not.toBeNull());
    expect(document.querySelector('.assistant-content')).toBeNull();
    expect(document.querySelector<HTMLTextAreaElement>('.composer-input')!.value).toBe('我正在写的新问题');
    expect(avatarState()).toBe('idle');
  });

  it('uses the optional persisted ice entry once, drives avatar/render events, and keeps stream text from onDelta', async () => {
    api.listChatSessions.mockResolvedValue([session]);
    let captured: Record<string, unknown> | null = null;
    let resolveSend: (() => void) | null = null;
    api.sendChatMessageStream.mockImplementation((params: Record<string, unknown>) => {
      captured = params;
      return new Promise<void>((resolve) => {
        resolveSend = resolve;
      });
    });
    mountCompanion();
    await vi.waitFor(() => expect(document.querySelector('.welcome-bubble')).not.toBeNull());
    typeAndSend('帮我打开高数第三讲并记一条笔记');
    await vi.waitFor(() => expect(captured).not.toBeNull());
    expect(api.getIcePageContext).toHaveBeenCalledTimes(1);
    const ice = captured!.ice as {
      context: Record<string, unknown>;
      onEvent: (event: unknown) => void;
    };
    expect(ice).toBeTruthy();
    expect(ice.context).toMatchObject({
      page: 'lesson',
      route: '#/lessons/l1',
      title: '第三讲',
      spaceId: 'sp1',
      lessonId: 'l1'
    });
    expect(api.sendChatMessageStream).toHaveBeenCalledTimes(1);
    expect(avatarState()).toBe('thinking');
    expect(document.body.textContent).toContain('正在理解你的问题');

    ice.onEvent({ type: 'thinking' });
    flushSync();
    ice.onEvent({
      type: 'step',
      step: { id: 's1', name: 'nav.open_lesson', title: '打开课堂', status: 'running' }
    });
    flushSync();
    await settle();
    expect(avatarState()).toBe('navigating');
    expect(document.querySelector('[data-ice-step-trail]')?.textContent).toContain('打开课堂');
    expect(document.body.textContent).toContain('正在调用工具 / 查阅资料');

    ice.onEvent({
      type: 'step',
      step: {
        id: 's1',
        name: 'nav.open_lesson',
        title: '打开课堂',
        status: 'done',
        durationMs: 42,
        result: { ok: true, data: {}, summary: '已打开课堂' }
      }
    });
    ice.onEvent({
      type: 'step',
      step: { id: 's2', name: 'notes.create', title: '创建学习笔记', status: 'running' }
    });
    await settle();
    expect(avatarState()).toBe('tool');
    expect(document.querySelector('[data-ice-step-trail]')?.textContent).toContain('创建学习笔记');

    const onDelta = captured!.onDelta as (delta: string, full: string) => void;
    ice.onEvent({ type: 'delta', delta: '好的' });
    onDelta('好的', '好的');
    await settle();
    expect(avatarState()).toBe('speaking');
    expect(document.querySelector('.ice-progress-stream')).not.toBeNull();
    expect(document.querySelector('.ice-progress-skeleton')).toBeNull();
    expect(document.querySelector('[data-ice-progress]')?.textContent).not.toMatch(/\d+\s*%/);

    ice.onEvent({
      type: 'step',
      step: {
        id: 's2',
        name: 'notes.create',
        title: '创建学习笔记',
        status: 'done',
        durationMs: 120,
        result: { ok: true, data: { id: 'n1' }, summary: '已保存笔记' }
      }
    });
    rows = [
      { id: 'u-ice', sessionId: 's1', role: 'user', content: '帮我打开高数第三讲并记一条笔记', createdAt: 10 },
      { id: 'a-ice', sessionId: 's1', role: 'assistant', content: '已经打开课堂并保存好笔记。', createdAt: 11 }
    ];
    resolveSend!();
    await vi.waitFor(() => expect(document.querySelector('.assistant-content')).not.toBeNull());
    await settle();
    expect(avatarState()).toBe('done');
    expect(document.querySelector('[data-ice-step-trail]')?.textContent).toContain('已完成 2 步');
    expect(api.sendChatMessageStream).toHaveBeenCalledTimes(1);
  });

  it('never silently degrades to the legacy engine when page context is the synthetic #/ice snapshot', async () => {
    api.listChatSessions.mockResolvedValue([session]);
    api.getIcePageContext.mockImplementationOnce(
      () =>
        ({ page: 'ice', route: '#/ice', title: 'Ice' }) as unknown as ReturnType<
          typeof api.getIcePageContext
        >
    );
    let captured: Record<string, unknown> | null = null;
    api.sendChatMessageStream.mockImplementation((params: Record<string, unknown>) => {
      captured = params;
      return new Promise<void>(() => {});
    });
    mountCompanion();
    await vi.waitFor(() => expect(document.querySelector('.welcome-bubble')).not.toBeNull());
    typeAndSend('你好');
    await vi.waitFor(() => expect(captured).not.toBeNull());
    const ice = captured!.ice as
      | { context: Record<string, unknown>; onEvent: (event: unknown) => void }
      | undefined;
    expect(ice).toBeTruthy();
    expect(ice!.context).toMatchObject({ page: 'ice', route: '#/ice', title: 'Ice' });
    expect(typeof ice!.onEvent).toBe('function');
    await settle();
  });

  it('keeps the header status stable across phased notes and tool rounds', async () => {
    api.listChatSessions.mockResolvedValue([session]);
    let captured: Record<string, unknown> | null = null;
    api.sendChatMessageStream.mockImplementation((params: Record<string, unknown>) => {
      captured = params;
      return new Promise<void>(() => {});
    });
    mountCompanion();
    await vi.waitFor(() => expect(document.querySelector('.welcome-bubble')).not.toBeNull());
    typeAndSend('帮我改一下讲义');
    await vi.waitFor(() => expect(captured).not.toBeNull());
    const headStatus = () => document.querySelector('.head-status')?.textContent?.trim();
    expect(headStatus()).toBe('思考中');

    const ice = captured!.ice as { onEvent: (event: unknown) => void };
    const onDelta = captured!.onDelta as (delta: string, full: string) => void;
    ice.onEvent({ type: 'thinking' });
    ice.onEvent({ type: 'delta', delta: '我先读取文件。' });
    onDelta('我先读取文件。', '我先读取文件。');
    flushSync();
    await settle();
    expect(avatarState()).toBe('speaking');
    expect(headStatus()).toBe('正在回答');

    ice.onEvent({
      type: 'step',
      step: { id: 's1', name: 'files.patch', title: '局部修改工作区文本文件', status: 'running' }
    });
    flushSync();
    await settle();
    expect(avatarState()).toBe('tool');
    expect(headStatus()).toBe('调用能力');

    ice.onEvent({
      type: 'step',
      step: { id: 's1', name: 'files.patch', title: '局部修改工作区文本文件', status: 'done', result: { ok: true, data: {} } }
    });
    ice.onEvent({ type: 'thinking' });
    flushSync();
    await settle();
    expect(headStatus()).toBe('调用能力');

    ice.onEvent({ type: 'delta', delta: '改好了，继续检查下一处。' });
    onDelta('改好了，继续检查下一处。', '我先读取文件。改好了，继续检查下一处。');
    flushSync();
    await settle();
    expect(headStatus()).toBe('调用能力');
  });

  it('only auto-follows streaming output when the user was already near the bottom', async () => {
    api.listChatSessions.mockResolvedValue([session]);
    let captured: Record<string, unknown> | null = null;
    api.sendChatMessageStream.mockImplementation((params: Record<string, unknown>) => {
      captured = params;
      return new Promise<void>(() => {});
    });
    mountCompanion();
    await vi.waitFor(() => expect(document.querySelector('.composer-input')).not.toBeNull());
    typeAndSend('讲一个很长的回答');
    await vi.waitFor(() => expect(captured).not.toBeNull());
    const log = document.querySelector<HTMLElement>('.log')!;
    let top = 100;
    Object.defineProperty(log, 'scrollHeight', { configurable: true, get: () => 1000 });
    Object.defineProperty(log, 'clientHeight', { configurable: true, get: () => 300 });
    Object.defineProperty(log, 'scrollTop', {
      configurable: true,
      get: () => top,
      set: (value: number) => {
        top = value;
      }
    });
    log.dispatchEvent(new Event('scroll'));
    const onDelta = captured!.onDelta as (delta: string, full: string) => void;
    onDelta('第一段', '第一段');
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(top).toBe(100);

    top = 900;
    log.dispatchEvent(new Event('scroll'));
    onDelta('第二段', '第一段第二段');
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(top).toBe(1000);
  });

  it('wraps study tool steps in the unified IceStepTrail while keeping failures readable (D-05)', async () => {
    api.listChatSessions.mockResolvedValue([session]);
    rows = [];
    api.sendChatMessageStream.mockImplementation(async (params: { content: string; onToolEvent?: (e: unknown) => void }) => {
      rows = [{ id: 'u-tool', sessionId: 's1', role: 'user', content: params.content, createdAt: 10 }];
      params.onToolEvent?.({ callId: 'c1', tool: 'save_note', state: 'running' });
      params.onToolEvent?.({ callId: 'c2', tool: 'make_card', state: 'running' });
      params.onToolEvent?.({ callId: 'c2', tool: 'make_card', state: 'failed', message: '卡片正面不能为空' });
      throw new api.AiError('network', 'AI 服务暂时不可用，请稍后再试');
    });
    mountCompanion();
    await vi.waitFor(() => expect(document.querySelector('.composer-input')).not.toBeNull());
    typeAndSend('存一条笔记并做卡');
    await vi.waitFor(() => expect(document.querySelector('[data-ice-step-trail]')).not.toBeNull());
    await vi.waitFor(() => expect(document.querySelector('.user-message-actions.is-failed')).not.toBeNull());
    expect(document.querySelector('[data-ice-tool-steps]')).toBeNull();
    const details = document.querySelector<HTMLDetailsElement>('[data-ice-step-trail]')!;
    expect(details.open).toBe(true);
    expect(details.textContent).toContain('未完成');
    expect(details.querySelector('.tool-trail')?.textContent).toContain('卡片正面不能为空');
    expect(details.querySelector('.tool-row.is-failed .tool-state')?.textContent).toBe('未完成');
    expect(avatarState()).toBe('error');
  });

  it('offers a concise copy action for an assistant message', async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText }
    });
    api.listChatSessions.mockResolvedValue([session]);
    rows = [
      { id: 'u-copy', sessionId: 's1', role: 'user', content: '问题', createdAt: 1 },
      { id: 'a-copy', sessionId: 's1', role: 'assistant', content: '可以复制的回答', createdAt: 2 }
    ];
    mountCompanion();
    await vi.waitFor(() => expect(document.querySelector('.assistant-content')).not.toBeNull());
    findButton('复制')!.click();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith('可以复制的回答'));
    await settle();
    expect(document.querySelector('.assistant-actions-row')?.textContent).toContain('已复制');
  });

  it('keeps the error state after the request resolves and retries the same request once', async () => {
    api.listChatSessions.mockResolvedValue([session]);
    let calls = 0;
    api.sendChatMessageStream.mockImplementation(async (params: Record<string, unknown>) => {
      calls++;
      if (calls === 1) {
        rows = [
          { id: 'u-err', sessionId: 's1', role: 'user', content: params.content as string, createdAt: 10 },
          { id: 'a-err', sessionId: 's1', role: 'assistant', content: '只输出了一部分', createdAt: 11 }
        ];
        const ice = params.ice as { onEvent: (event: unknown) => void };
        ice.onEvent({
          type: 'error',
          error: { ok: false, code: 'network', message: '模型连接中断', recoverable: true, suggestions: [] }
        });
        return;
      }
      rows = [
        { id: 'u-retry', sessionId: 's1', role: 'user', content: params.content as string, createdAt: 20 },
        { id: 'a-retry', sessionId: 's1', role: 'assistant', content: '重试后的回答', createdAt: 21 }
      ];
    });
    mountCompanion();
    await vi.waitFor(() => expect(document.querySelector('.composer-input')).not.toBeNull());
    typeAndSend('帮我总结这一讲');
    await vi.waitFor(() => expect(document.querySelector('[data-ice-notice="error"]')).not.toBeNull());
    await settle();
    expect(avatarState()).toBe('error');
    expect(avatarState()).not.toBe('done');
    const notice = document.querySelector<HTMLElement>('[data-ice-notice="error"]')!;
    expect(notice.querySelector('[role="alert"]')).not.toBeNull();
    expect(notice.textContent).toContain('生成失败');
    expect(notice.textContent).toContain('模型连接中断');
    expect(notice.textContent).not.toContain('已完成');
    const retry = findButton('重试', notice)!;
    expect(retry).toBeTruthy();
    retry.click();
    retry.click();
    await vi.waitFor(() =>
      expect(document.querySelector('.assistant-content')?.getAttribute('data-message-id')).toBe('a-retry')
    );
    expect(api.sendChatMessageStream).toHaveBeenCalledTimes(2);
    expect(api.withdrawChatMessage).toHaveBeenCalledWith('u-err');
    expect((api.sendChatMessageStream.mock.calls[1][0] as { content?: string }).content).toBe('帮我总结这一讲');
    await settle();
    expect(avatarState()).toBe('done');
    expect(document.querySelector('[data-ice-notice="error"]')).toBeNull();
  });

  it('treats done.result.ok=false as a failure and never shows success', async () => {
    api.listChatSessions.mockResolvedValue([session]);
    api.sendChatMessageStream.mockImplementation(async (params: Record<string, unknown>) => {
      rows = [
        { id: 'u-done-fail', sessionId: 's1', role: 'user', content: params.content as string, createdAt: 10 },
        { id: 'a-done-fail', sessionId: 's1', role: 'assistant', content: '只完成了一部分', createdAt: 11 }
      ];
      const ice = params.ice as { onEvent: (event: unknown) => void };
      ice.onEvent({
        type: 'done',
        result: {
          ok: false,
          content: '',
          steps: [
            {
              id: 's1',
              name: 'notes.create',
              title: '创建笔记',
              status: 'error',
              result: {
                ok: false,
                code: 'invalid_input',
                message: '缺少标题',
                recoverable: true,
                suggestions: []
              }
            }
          ],
          metrics: { durationMs: 12, requests: 1, toolCalls: 1 },
          error: { ok: false, code: 'model_error', message: '模型暂时不可用', recoverable: true, suggestions: [] }
        }
      });
    });
    mountCompanion();
    await vi.waitFor(() => expect(document.querySelector('.composer-input')).not.toBeNull());
    typeAndSend('再做一张闪卡');
    await vi.waitFor(() => expect(document.querySelector('[data-ice-notice="error"]')).not.toBeNull());
    await settle();
    expect(avatarState()).toBe('error');
    expect(avatarState()).not.toBe('done');
    const notice = document.querySelector<HTMLElement>('[data-ice-notice="error"]')!;
    expect(notice.querySelector('[role="alert"]')?.textContent).toContain('模型暂时不可用');
    expect(notice.textContent).toContain('生成失败');
    expect(notice.textContent).not.toContain('已完成');
    expect(document.querySelector('.head-status')).toBeNull();
    expect(findButton('重试', notice)).toBeTruthy();
  });

  it('shows an explicit cancellation notice without success when a turn is cancelled', async () => {
    api.listChatSessions.mockResolvedValue([session]);
    api.sendChatMessageStream.mockImplementation(async (params: Record<string, unknown>) => {
      rows = [
        { id: 'u-cancel', sessionId: 's1', role: 'user', content: params.content as string, createdAt: 10 }
      ];
      const ice = params.ice as { onEvent: (event: unknown) => void };
      ice.onEvent({
        type: 'cancelled',
        error: { ok: false, code: 'cancelled', message: '已停止本轮生成', recoverable: true, suggestions: [] }
      });
    });
    mountCompanion();
    await vi.waitFor(() => expect(document.querySelector('.composer-input')).not.toBeNull());
    typeAndSend('讲很多内容');
    await vi.waitFor(() => expect(document.querySelector('[data-ice-notice="cancelled"]')).not.toBeNull());
    await settle();
    expect(avatarState()).toBe('cancelled');
    expect(avatarState()).not.toBe('done');
    const notice = document.querySelector<HTMLElement>('[data-ice-notice="cancelled"]')!;
    expect(notice.querySelector('[role="status"]')).not.toBeNull();
    expect(notice.textContent).toContain('已停止');
    expect(notice.textContent).toContain('已停止本轮生成');
    expect(notice.textContent).not.toContain('已完成');
    expect(findButton('重试')).toBeUndefined();
  });

  it('returns the avatar from thinking to error when creating a conversation fails', async () => {
    api.listChatSessions.mockResolvedValue([]);
    api.createChatSession.mockRejectedValueOnce(new Error('无法创建对话：存储不可用'));
    mountCompanion();
    await vi.waitFor(() => expect(document.querySelector('.composer-input')).not.toBeNull());
    typeAndSend('新问题');
    await vi.waitFor(() => expect(document.querySelector('.alert-error')).not.toBeNull());
    await settle();
    expect(avatarState()).toBe('error');
    expect(document.querySelector('.alert-error')?.textContent).toContain('无法创建对话：存储不可用');
    expect(api.sendChatMessageStream).not.toHaveBeenCalled();
  });

  it('auto-follows newly added steps and tool events only when already near the bottom', async () => {
    api.listChatSessions.mockResolvedValue([session]);
    let captured: Record<string, unknown> | null = null;
    api.sendChatMessageStream.mockImplementation((params: Record<string, unknown>) => {
      captured = params;
      return new Promise<void>(() => {});
    });
    mountCompanion();
    await vi.waitFor(() => expect(document.querySelector('.composer-input')).not.toBeNull());
    typeAndSend('打开课堂并记笔记');
    await vi.waitFor(() => expect(captured).not.toBeNull());
    const log = document.querySelector<HTMLElement>('.log')!;
    let top = 100;
    Object.defineProperty(log, 'scrollHeight', { configurable: true, get: () => 1000 });
    Object.defineProperty(log, 'clientHeight', { configurable: true, get: () => 300 });
    Object.defineProperty(log, 'scrollTop', {
      configurable: true,
      get: () => top,
      set: (value: number) => {
        top = value;
      }
    });
    log.dispatchEvent(new Event('scroll'));
    const ice = captured!.ice as { onEvent: (event: unknown) => void };
    ice.onEvent({
      type: 'step',
      step: { id: 's1', name: 'notes.create', title: '创建笔记', status: 'running' }
    });
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(top).toBe(100);

    top = 900;
    log.dispatchEvent(new Event('scroll'));
    ice.onEvent({
      type: 'step',
      step: { id: 's2', name: 'notes.create', title: '再创建一条笔记', status: 'running' }
    });
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(top).toBe(1000);

    top = 900;
    const onToolEvent = captured!.onToolEvent as (event: unknown) => void;
    onToolEvent({ callId: 'c1', tool: 'search', state: 'running' });
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(top).toBe(1000);
  });

  it('shows 回到最新 after scrolling up and resumes following at the bottom', async () => {
    api.listChatSessions.mockResolvedValue([session]);
    rows = [
      { id: 'u1', sessionId: 's1', role: 'user', content: '前面的问题', createdAt: 1 },
      { id: 'a1', sessionId: 's1', role: 'assistant', content: '前面的回答', createdAt: 2 }
    ];
    mountCompanion();
    await vi.waitFor(() => expect(document.querySelector('.assistant-content')).not.toBeNull());
    const log = document.querySelector<HTMLElement>('.log')!;
    let top = 100;
    Object.defineProperty(log, 'scrollHeight', { configurable: true, get: () => 1000 });
    Object.defineProperty(log, 'clientHeight', { configurable: true, get: () => 300 });
    Object.defineProperty(log, 'scrollTop', {
      configurable: true,
      get: () => top,
      set: (value: number) => {
        top = value;
      }
    });
    log.dispatchEvent(new Event('scroll'));
    flushSync();
    const jump = findButton('回到最新')!;
    expect(jump).toBeTruthy();
    jump.click();
    flushSync();
    expect(top).toBe(1000);
    expect(findButton('回到最新')).toBeUndefined();
  });

  it('opens 历史 scoped to the current lesson, hides sub-sessions, and loads the chosen conversation', async () => {
    const current = { ...session, id: 's1', title: '当前对话', updatedAt: 5 };
    const earlier = { ...session, id: 's2', title: '较早对话', updatedAt: 3 };
    const others = [
      { ...session, id: 's3', title: '别的课', lessonId: 'l2', updatedAt: 9 },
      { ...session, id: 's4', title: '追问子窗口', parentSessionId: 's1', updatedAt: 8 },
      { ...session, id: 's5', title: '备考对话', lessonId: undefined, examPlanId: 'e1', updatedAt: 7 }
    ];
    api.listChatSessions.mockResolvedValue([others[0], earlier, others[1], current, others[2]]);
    api.getChatSession.mockImplementation(async (id: string) =>
      [current, earlier, ...others].find((item) => item.id === id)
    );
    api.listChatMessages.mockImplementation(async (id: string) => {
      if (id === 's2') {
        return [
          { id: 'u-old', sessionId: 's2', role: 'user', content: '较早的问题', createdAt: 2 },
          { id: 'a-old', sessionId: 's2', role: 'assistant', content: '较早的回答', createdAt: 3 }
        ];
      }
      return [];
    });
    mountCompanion();
    await vi.waitFor(() => expect(document.querySelector('.composer-input')).not.toBeNull());
    await settle();
    findButton('历史')!.click();
    await vi.waitFor(() => expect(document.querySelector('.history-list')).not.toBeNull());
    const titles = Array.from(document.querySelectorAll('.history-title')).map((n) => n.textContent?.trim());
    expect(titles).toEqual(['当前对话', '较早对话']);
    const items = Array.from(document.querySelectorAll<HTMLButtonElement>('.history-item'));
    items[1].click();
    await vi.waitFor(() => expect(document.querySelector('.user-text')?.textContent).toContain('较早的问题'));
    expect(api.listChatMessages).toHaveBeenCalledWith('s2');
    expect(document.querySelector('.history-panel')).toBeNull();
  });

  it('exposes a subtle 任务 button in the header that invokes onOpenTasks', async () => {
    const onOpenTasks = vi.fn();
    mountCompanion({ onOpenTasks });
    await vi.waitFor(() => expect(document.querySelector('[data-ice-open-tasks]')).not.toBeNull());
    const btn = document.querySelector<HTMLButtonElement>('[data-ice-open-tasks]')!;
    expect(btn.textContent).toContain('任务');
    btn.click();
    expect(onOpenTasks).toHaveBeenCalledOnce();
  });

  it('groups global history by folder, course and client, and manages folders', async () => {
    api.listChatFolders.mockResolvedValue([
      { id: 'f1', name: '期末复习', createdAt: 1, updatedAt: 5 }
    ]);
    api.listSpaces.mockResolvedValue([{ id: 'sp1', name: '高等数学' }]);
    api.listChatSessions.mockResolvedValue([
      { id: 'sf', folderId: 'f1', spaceId: 'sp1', client: 'desktop', title: '文件夹对话', updatedAt: 9 },
      { id: 'sc', spaceId: 'sp1', client: 'desktop', title: '课程对话', updatedAt: 8 },
      { id: 'sd', title: '桌面闲聊', updatedAt: 7 },
      { id: 'sm', client: 'mobile', title: '手机提问', updatedAt: 6 },
      { id: 'sw', client: 'web', title: '网页提问', updatedAt: 5 }
    ]);
    app = mount(CompanionPanel, {
      target: document.body,
      props: {
        title: 'Ice',
        sessionTitle: '自由问答',
        emptyHint: '问问 Ice',
        spaceId: undefined,
        lessonId: undefined,
        examPlanId: undefined,
        articleId: undefined
      }
    });
    await vi.waitFor(() => expect(document.querySelector('.composer-input')).not.toBeNull());
    await settle();

    findButton('历史')!.click();
    await vi.waitFor(() => expect(document.querySelector('.history-group')).not.toBeNull());
    const panelText = document.querySelector('.history-panel')!.textContent ?? '';
    expect(panelText).toContain('期末复习');
    expect(panelText).toContain('高等数学');
    expect(panelText).toContain('未分类');
    expect(panelText).toContain('桌面端');
    expect(panelText).toContain('移动端');
    expect(panelText).toContain('网页端');
    expect(panelText).toContain('文件夹对话');
    expect(panelText).toContain('课程对话');
    expect(panelText).toContain('手机提问');
    expect(panelText).toContain('网页提问');

    const input = document.querySelector<HTMLInputElement>('.history-folder-input')!;
    input.value = '错题本';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    findButton('新建文件夹')!.click();
    await vi.waitFor(() => expect(api.createChatFolder).toHaveBeenCalledWith('错题本'));

    await vi.waitFor(() => {
      const select = document.querySelector<HTMLSelectElement>('.history-folder-select')!;
      expect(select.disabled).toBe(false);
      select.value = 'f1';
      select.dispatchEvent(new Event('change', { bubbles: true }));
      expect(api.assignChatSessionFolder).toHaveBeenCalledWith('sf', 'f1');
    });

    await vi.waitFor(() => {
      const del = document.querySelector<HTMLButtonElement>('.history-folder-del')!;
      expect(del.disabled).toBe(false);
      del.click();
      expect(api.deleteChatFolder).toHaveBeenCalledWith('f1');
    });
  });
});
