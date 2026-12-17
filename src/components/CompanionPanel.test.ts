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
    chatMessageToFlashcard: vi.fn(async () => ({})),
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
    sendChatMessageStream: vi.fn(
      async (_params: { content: string; lessonId?: string; [key: string]: unknown }): Promise<void> => {}
    )
  };
});

vi.mock('../lib', () => ({
  ...api,
  classifyMaterial: () => 'course-material',
  parseMarkdown: () => []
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
});
