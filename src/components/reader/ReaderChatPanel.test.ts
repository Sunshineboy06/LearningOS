import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';

type Row = {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  sourceMode?: string;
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
    chatMessageToFlashcard: vi.fn(async () => {}),
    getMonthlyAiUsage: vi.fn(async () => ({ blocked: false, dailyRatio: 0, config: {} })),
    getOrCreateArticleChatSession: vi.fn(async () => ({
      id: 's1',
      articleId: 'a1',
      sourceMode: 'material_assisted',
      title: '伴读',
      createdAt: 1,
      updatedAt: 1
    })),
    isMemoryEnabled: vi.fn(() => true),
    isProviderUsable: vi.fn(() => true),
    listAiProviders: vi.fn(() => [
      { id: 'local', label: '本地假 AI', model: 'fake', enabled: true, apiKey: 'test', baseUrl: 'http://127.0.0.1:9/v1' }
    ]),
    listChatMessages: vi.fn(async (_sessionId: string): Promise<Row[]> => []),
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
    sendChatMessageStream: vi.fn(
      async (_params: { content: string; sessionId?: string; [key: string]: unknown }): Promise<void> => {}
    ),
    getArticle: vi.fn(async (_id: string): Promise<Record<string, unknown>> => ({
      id: 'a1',
      title: '高等数学',
      kind: 'pdf',
      sourceType: 'textbook',
      spaceId: 'sp1',
      blocks: [{ type: 'p', text: '极限的定义' }],
      wordCount: 4,
      createdAt: 1,
      updatedAt: 1,
      progress: 0
    }))
  };
});

vi.mock('../../lib', () => ({
  ...api,
  classifyMaterial: (a: { spaceId?: string; sourceType?: string; sample?: string }) =>
    a.spaceId || ['textbook', 'slides', 'notes', 'exercise'].includes(a.sourceType ?? '')
      ? 'course-material'
      : /[\u4e00-\u9fff]/.test(a.sample ?? '')
        ? 'course-material'
        : 'english-reading',
  parseMarkdown: () => []
}));

import ReaderChatPanel from './ReaderChatPanel.svelte';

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
  api.getArticle.mockResolvedValue({
    id: 'a1',
    title: '高等数学',
    kind: 'pdf',
    sourceType: 'textbook',
    spaceId: 'sp1',
    blocks: [{ type: 'p', text: '极限的定义' }],
    wordCount: 4,
    createdAt: 1,
    updatedAt: 1,
    progress: 0
  });
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
  localStorage.clear();
});

function mountPanel(currentPage = 3) {
  app = mount(ReaderChatPanel, {
    target: document.body,
    props: { articleId: 'a1', spaceId: 'sp1', currentPage }
  });
}

describe('ReaderChatPanel welcome', () => {
  it('shows a locally built opening line and material quick questions for an empty chat', async () => {
    localStorage.setItem('lo.nickname', '小田');
    mountPanel(3);
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('小田，在看《高等数学》第 3 页呀。')
    );
    const chips = Array.from(document.querySelectorAll<HTMLButtonElement>('.welcome-chip')).map(
      (b) => b.textContent?.trim()
    );
    expect(chips).toEqual(['这页讲了什么', '帮我出两道题']);
    expect(api.sendChatMessageStream).not.toHaveBeenCalled();
    // The opening line lives only in the UI, never in stored messages.
    expect(rows).toHaveLength(0);
  });

  it('uses exercise quick questions and sends a clicked chip as the user message', async () => {
    api.getArticle.mockResolvedValue({
      id: 'a1',
      title: '高数期末卷',
      kind: 'pdf',
      sourceType: 'exercise',
      spaceId: 'sp1',
      blocks: [{ type: 'p', text: '一、选择题' }],
      wordCount: 4,
      createdAt: 1,
      updatedAt: 1,
      progress: 0
    });
    api.sendChatMessageStream.mockImplementation(async (params) => {
      rows = [
        ...rows,
        { id: 'm1', sessionId: 's1', role: 'user', content: params.content, createdAt: 2 }
      ];
    });
    mountPanel(2);
    await vi.waitFor(() => expect(document.body.textContent).toContain('在看《高数期末卷》第 2 页呀。'));

    const chips = Array.from(document.querySelectorAll<HTMLButtonElement>('.welcome-chip'));
    expect(chips.map((b) => b.textContent?.trim())).toEqual(['带我做第一题', '这页考什么', '先讲讲考点']);
    flushSync();
    chips[0].click();

    await vi.waitFor(() => expect(api.sendChatMessageStream).toHaveBeenCalledTimes(1));
    const sent = api.sendChatMessageStream.mock.calls[0][0];
    expect(sent.sessionId).toBe('s1');
    expect(sent.content).toBe('带我做第一题');
    expect(sent.content).not.toContain('在看《');

    // The opening line and quick questions stay at the top after the first message.
    await vi.waitFor(() => expect(document.body.textContent).toContain('带我做第一题'));
    const bubble = document.querySelector('.welcome-bubble');
    expect(bubble?.getAttribute('aria-label')).toContain('在看《高数期末卷》第 2 页呀。');
    expect(document.querySelectorAll('.welcome-chip').length).toBe(3);
  });

  it('shows the free-question group when switching to free chat, and keeps it frozen after sending', async () => {
    api.getArticle.mockResolvedValue({
      id: 'a1',
      title: 'Reading',
      kind: 'web',
      blocks: [{ type: 'p', text: 'Hello world' }],
      wordCount: 2,
      createdAt: 1,
      updatedAt: 1,
      progress: 0
    });
    api.sendChatMessageStream.mockImplementation(async (params) => {
      rows = [...rows, { id: 'm1', sessionId: 's1', role: 'user', content: params.content, createdAt: 2 }];
    });
    mountPanel(1);
    // A web article without a material type counts as an English article.
    await vi.waitFor(() => expect(document.body.textContent).toContain('在看《Reading》第 1 页呀。'));
    expect(
      Array.from(document.querySelectorAll('.welcome-chip')).map((b) => b.textContent?.trim())
    ).toEqual(['这段在说什么', '挑几个生词讲讲']);

    const matChip = document.querySelector<HTMLButtonElement>('.mat-chip');
    expect(matChip).not.toBeNull();
    matChip!.click();
    await vi.waitFor(() => {
      const labels = Array.from(document.querySelectorAll('.welcome-chip')).map((b) =>
        b.textContent?.trim()
      );
      expect(labels).toEqual(['随便问问']);
    });
    const freeGreeting = document.querySelector('.welcome-bubble')?.getAttribute('aria-label') ?? '';
    expect(freeGreeting).toMatch(/自由问答/);

    document.querySelector<HTMLButtonElement>('.welcome-chip')!.click();
    await vi.waitFor(() => expect(api.sendChatMessageStream).toHaveBeenCalledTimes(1));
    expect(api.sendChatMessageStream.mock.calls[0][0].content).toBe('随便问问');
    // Frozen: even if the mode changes again after the first message, the welcome does not change.
    matChip!.click();
    await settle();
    expect(document.querySelector('.welcome-bubble')?.getAttribute('aria-label')).toBe(freeGreeting);
  });

  it('does not show the welcome line for a conversation that already has messages', async () => {
    rows = [{ id: 'm0', sessionId: 's1', role: 'user', content: '上次的问题', createdAt: 1 }];
    mountPanel(4);
    await vi.waitFor(() => expect(document.body.textContent).toContain('上次的问题'));
    expect(document.querySelector('.welcome-bubble')).toBeNull();
    expect(document.body.textContent).not.toContain('在看《高等数学》');
  });
});
