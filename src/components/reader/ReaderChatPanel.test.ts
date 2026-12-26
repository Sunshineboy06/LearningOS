import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';

type Row = {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  sourceMode?: string;
  model?: string;
  quote?: { messageId: string; text: string };
  attachments?: Array<Record<string, unknown>>;
  citations?: Array<{ articleId: string; page?: number; label: string; excerpt: string }>;
  turnMetrics?: Record<string, unknown>;
  explorations?: Array<{
    id: string;
    sessionId: string;
    messageId: string;
    text: string;
    start?: number;
    end?: number;
    createdAt: number;
  }>;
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
    chatMessageToFlashcard: vi.fn(async () => {}),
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
    createChatSession: vi.fn(async () => ({
      id: 's-new',
      articleId: 'a1',
      spaceId: 'sp1',
      title: '《高等数学》伴读',
      sourceMode: 'material_assisted',
      createdAt: 2,
      updatedAt: 2
    })),
    createChatSubSession: vi.fn(async (_input: {
      parentSessionId: string;
      parentMessageId: string;
      quote: string;
      start?: number;
      end?: number;
    }) => ({
      id: 'child1',
      articleId: 'a1',
      spaceId: 'sp1',
      parentSessionId: 's1',
      parentMessageId: 'm2',
      quote: '',
      title: '深究',
      sourceMode: 'material_assisted',
      createdAt: 1,
      updatedAt: 1
    })),
    getChatSession: vi.fn(async (id: string) =>
      id === 'child1'
        ? {
            id: 'child1',
            articleId: 'a1',
            spaceId: 'sp1',
            parentSessionId: 's1',
            parentMessageId: 'm2',
            quote: '熵总是增加',
            title: '深究',
            sourceMode: 'material_assisted',
            createdAt: 1,
            updatedAt: 1
          }
        : undefined
    ),
    getMonthlyAiUsage: vi.fn(async () => ({ blocked: false, dailyRatio: 0, config: {} })),
    getIcePageContext: vi.fn(() => ({
      page: 'reader',
      route: '#/read/a1?tab=chat',
      title: '沉浸阅读',
      articleId: 'a1',
      articleTitle: '高等数学',
      pageNumber: 3
    })),
    listChatSessions: vi.fn(async (): Promise<Array<Record<string, unknown>>> => []),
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
    importIceWorkspaceFile: vi.fn(async (file: File) => ({
      path: `files/${file.name}`,
      name: file.name,
      mime: file.type || 'text/plain',
      size: file.size,
      text: '文件内容',
      totalChars: 4,
      truncated: false
    })),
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
      async (_params: { content: string; sessionId?: string; [key: string]: unknown }): Promise<void> => {}
    ),
    shouldOfferDiagramInteraction: vi.fn(() => false),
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

const pageImageApi = vi.hoisted(() => ({
  readerPageImage: vi.fn(),
  readerPageNeedsImage: vi.fn(),
  prepareReaderPageContext: vi.fn()
}));

vi.mock('./readerPageImage', () => ({
  readerPageImage: pageImageApi.readerPageImage,
  readerPageNeedsImage: pageImageApi.readerPageNeedsImage
}));
vi.mock('./readerPageOcr', () => ({
  prepareReaderPageContext: pageImageApi.prepareReaderPageContext
}));

vi.mock('../../lib', () => ({
  ...api,
  classifyMaterial: (a: { spaceId?: string; sourceType?: string; sample?: string }) =>
    a.spaceId || ['textbook', 'slides', 'notes', 'exercise'].includes(a.sourceType ?? '')
      ? 'course-material'
      : /[\u4e00-\u9fff]/.test(a.sample ?? '')
        ? 'course-material'
        : 'english-reading',
  parseMarkdown: (source: string) =>
    source
      ? [{ type: 'paragraph', children: [{ type: 'text', text: source }] }]
      : [],
  repairGarbledText: (text: string) => ({
    garbled: false,
    text,
    repaired: false,
    remaining: false,
    reasons: []
  })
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
  pageImageApi.readerPageNeedsImage.mockResolvedValue(false);
  pageImageApi.prepareReaderPageContext.mockResolvedValue({ attachment: null });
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

function mountPanel(currentPage = 3, extra: Record<string, unknown> = {}) {
  app = mount(ReaderChatPanel, {
    target: document.body,
    props: { articleId: 'a1', spaceId: 'sp1', currentPage, ...extra }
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
        b.textContent?.trim() ?? ''
      );
      expect(labels.length).toBeGreaterThanOrEqual(3);
      expect(labels.length).toBeLessThanOrEqual(5);
      expect(labels).not.toContain('随便问问');
    });
    const freeLabels = Array.from(document.querySelectorAll('.welcome-chip')).map(
      (b) => b.textContent?.trim() ?? ''
    );
    const freeGreeting = document.querySelector('.welcome-bubble')?.getAttribute('aria-label') ?? '';
    expect(freeGreeting).toMatch(/自由问答/);

    document.querySelectorAll<HTMLButtonElement>('.welcome-chip')[0].click();
    await vi.waitFor(() => expect(api.sendChatMessageStream).toHaveBeenCalledTimes(1));
    expect(api.sendChatMessageStream.mock.calls[0][0].content).toBe(freeLabels[0]);
    // Frozen: even if the mode changes again after the first message, the welcome does not change.
    matChip!.click();
    await settle();
    expect(document.querySelector('.welcome-bubble')?.getAttribute('aria-label')).toBe(freeGreeting);
  });

  it('hides the reader session usage bar when empty and folds it behind a light 用量 summary when metrics exist', async () => {
    mountPanel(3);
    await vi.waitFor(() => expect(document.querySelector('.welcome-bubble')).not.toBeNull());
    expect(document.querySelector('[data-reader-session-usage]')).toBeNull();

    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';
    rows = [
      { id: 'm-u', sessionId: 's1', role: 'user', content: '什么是微分？', createdAt: 1 },
      {
        id: 'm-a',
        sessionId: 's1',
        role: 'assistant',
        content: '微分描述函数在一点处的线性局部近似。',
        createdAt: 2,
        turnMetrics: {
          totalMs: 900,
          modelCalls: 1,
          toolCalls: 0,
          succeededTools: 0,
          failedTools: 0,
          cancelledTools: 0,
          contextTokens: 1200,
          contextWindow: 64000,
          usage: { known: true, promptTokens: 1200, completionTokens: 100, totalTokens: 1300 }
        }
      }
    ];
    mountPanel(3);
    await vi.waitFor(() => expect(document.querySelector('[data-reader-session-usage]')).not.toBeNull());
    const fold = document.querySelector<HTMLDetailsElement>('[data-reader-session-usage] details')!;
    expect(fold.open).toBe(false);
    const summary = fold.querySelector('summary')?.textContent ?? '';
    expect(summary).toContain('用量');
    expect(summary).not.toContain('Token');
  });

  it('does not show the welcome line for a conversation that already has messages', async () => {
    rows = [{ id: 'm0', sessionId: 's1', role: 'user', content: '上次的问题', createdAt: 1 }];
    mountPanel(4);
    await vi.waitFor(() => expect(document.body.textContent).toContain('上次的问题'));
    expect(document.querySelector('.welcome-bubble')).toBeNull();
    expect(document.body.textContent).not.toContain('在看《高等数学》');
  });
});

function selectWithin(element: Element, needle: string) {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const textNode = node as Text;
    const index = textNode.data.indexOf(needle);
    if (index < 0) continue;
    const range = document.createRange();
    range.setStart(textNode, index);
    range.setEnd(textNode, index + needle.length);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    element.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    return true;
  }
  return false;
}

describe('ReaderChatPanel quote and deep-dive sub window', () => {
  beforeEach(() => {
    rows = [
      { id: 'm1', sessionId: 's1', role: 'user', content: '什么是熵？', createdAt: 1 },
      {
        id: 'm2',
        sessionId: 's1',
        role: 'assistant',
        content: '熵是系统混乱程度的度量。孤立系统中熵总是增加。',
        model: 'fake-model',
        createdAt: 2
      }
    ];
  });

  it('quotes selected output into the composer and sends a follow-up with the quote', async () => {
    api.sendChatMessageStream.mockImplementation(async (params: { content: string; quote?: { messageId: string; text: string }; sessionId?: string }) => {
      rows = [
        ...rows,
        {
          id: 'u2',
          sessionId: params.sessionId ?? 's1',
          role: 'user',
          content: params.content,
          ...(params.quote ? { quote: params.quote } : {}),
          createdAt: 5
        }
      ];
    });
    mountPanel(3);
    await vi.waitFor(() => expect(document.body.textContent).toContain('孤立系统中熵总是增加'));
    const content = document.querySelector<HTMLElement>('.assistant-content');
    expect(content).not.toBeNull();
    expect(selectWithin(content!, '孤立系统中熵总是增加')).toBe(true);

    await vi.waitFor(() => expect(document.querySelector('.selection-bar')).not.toBeNull());
    const quoteBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('.selection-btn')).find((b) =>
      b.textContent?.includes('引用到输入框')
    );
    expect(quoteBtn).toBeTruthy();
    quoteBtn!.click();
    await settle();

    expect(document.querySelector('.composer-quote')?.textContent).toContain('孤立系统中熵总是增加');
    const textarea = document.querySelector<HTMLTextAreaElement>('#reader-chat-input')!;
    textarea.value = '为什么孤立系统里一定会增加？';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    const send = document.querySelector<HTMLButtonElement>('.send-btn');
    expect(send?.disabled).toBe(false);
    send!.click();

    await vi.waitFor(() => expect(api.sendChatMessageStream).toHaveBeenCalledTimes(1));
    const sent = api.sendChatMessageStream.mock.calls[0][0];
    expect(sent.content).toBe('为什么孤立系统里一定会增加？');
    expect(sent.quote).toEqual({ messageId: 'm2', text: '孤立系统中熵总是增加' });
    await vi.waitFor(() => expect(document.querySelector('.user-quote')?.textContent).toContain('孤立系统中熵总是增加'));
  });

  it('opens a deep-dive sub window beside the main chat, marks the selected text, and reopens the used sub window', async () => {
    const splitChanges: boolean[] = [];
    let childRows: Row[] = [];
    const childSession = {
      id: 'child1',
      articleId: 'a1',
      spaceId: 'sp1',
      parentSessionId: 's1',
      parentMessageId: 'm2',
      quote: '孤立系统中熵总是增加',
      title: '深究：孤立系统中熵总是增加',
      sourceMode: 'material_assisted',
      createdAt: 6,
      updatedAt: 6
    };
    api.listChatMessages.mockImplementation(async (sessionId: string) =>
      sessionId === 'child1' ? childRows : rows
    );
    api.createChatSubSession.mockImplementation(async (input: {
      parentSessionId: string;
      parentMessageId: string;
      quote: string;
      start?: number;
      end?: number;
    }) => {
      rows = rows.map((row) =>
        row.id === input.parentMessageId
          ? {
              ...row,
              explorations: [
                {
                  id: 'ex1',
                  sessionId: 'child1',
                  messageId: row.id,
                  text: input.quote,
                  ...(input.start !== undefined ? { start: input.start, end: input.end } : {}),
                  createdAt: 6
                }
              ]
            }
          : row
      );
      return { ...childSession, quote: input.quote };
    });
    api.sendChatMessageStream.mockImplementation(async (params: { sessionId?: string }) => {
      if (params.sessionId === 'child1') {
        childRows = [
          ...childRows,
          { id: 'cu1', sessionId: 'child1', role: 'user', content: '请深入讲解', createdAt: 7 }
        ];
      }
    });

    mountPanel(3, { onSplitChange: (open: boolean) => splitChanges.push(open) });
    await vi.waitFor(() => expect(document.body.textContent).toContain('孤立系统中熵总是增加'));
    const content = document.querySelector<HTMLElement>('.assistant-content')!;
    expect(selectWithin(content, '孤立系统中熵总是增加')).toBe(true);
    await vi.waitFor(() => expect(document.querySelector('.selection-bar')).not.toBeNull());

    const exploreBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('.selection-btn')).find((b) =>
      b.textContent?.includes('新开子窗口深究')
    );
    expect(exploreBtn).toBeTruthy();
    exploreBtn!.click();

    await vi.waitFor(() => expect(api.createChatSubSession).toHaveBeenCalledTimes(1));
    const created = api.createChatSubSession.mock.calls[0][0];
    expect(created).toMatchObject({
      parentSessionId: 's1',
      parentMessageId: 'm2',
      quote: '孤立系统中熵总是增加'
    });
    await vi.waitFor(() => expect(document.querySelector('.subwindow')).not.toBeNull());
    expect(document.querySelector('.chat-panel')?.classList.contains('is-split')).toBe(true);
    expect(splitChanges).toContain(true);
    expect(document.querySelector('.sub-quote p')?.textContent).toContain('孤立系统中熵总是增加');
    // Opening the sub window must not send a built-in prompt; it only quotes the selected passage.
    expect(api.sendChatMessageStream).not.toHaveBeenCalled();
    const subInput = document.querySelector<HTMLTextAreaElement>('#sub-chat-input')!;
    subInput.value = '这里为什么成立？';
    subInput.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    const subSend = document.querySelector<HTMLButtonElement>('.sub-send');
    expect(subSend?.disabled).toBe(false);
    subSend!.click();
    await vi.waitFor(() => expect(api.sendChatMessageStream).toHaveBeenCalledTimes(1));
    expect(api.sendChatMessageStream.mock.calls[0][0]).toMatchObject({
      sessionId: 'child1',
      content: '这里为什么成立？',
      recordInquiry: false
    });

    const back = Array.from(document.querySelectorAll<HTMLButtonElement>('.subwindow button')).find((b) =>
      (b.getAttribute('aria-label') ?? '').includes('返回主问答')
    );
    expect(back).toBeTruthy();
    back!.click();
    await vi.waitFor(() => expect(document.querySelector('.subwindow')).toBeNull());
    expect(splitChanges[splitChanges.length - 1]).toBe(false);

    await vi.waitFor(() =>
      expect(document.querySelector('.assistant-content mark.explored-mark')?.textContent).toBe('孤立系统中熵总是增加')
    );
    expect(document.querySelector('.explored-list')?.textContent).toContain('已深究子窗口 1');

    childRows = [
      { id: 'cu1', sessionId: 'child1', role: 'user', content: '请深入讲解', createdAt: 7 },
      { id: 'ca1', sessionId: 'child1', role: 'assistant', content: '之前的深究回答', createdAt: 8 }
    ];
    const chip = document.querySelector<HTMLButtonElement>('.explored-chip');
    expect(chip).toBeTruthy();
    chip!.click();
    await vi.waitFor(() => expect(document.querySelector('.subwindow')).not.toBeNull());
    await vi.waitFor(() => expect(document.body.textContent).toContain('之前的深究回答'));
    expect(splitChanges[splitChanges.length - 1]).toBe(true);
  });

  it('keeps whole-answer deep dives in the explored list without highlighting the entire answer', async () => {
    const childSession = {
      id: 'child1',
      articleId: 'a1',
      spaceId: 'sp1',
      parentSessionId: 's1',
      parentMessageId: 'm2',
      quote: '熵是系统混乱程度的度量。孤立系统中熵总是增加。',
      title: '深究',
      sourceMode: 'material_assisted',
      createdAt: 6,
      updatedAt: 6
    };
    api.listChatMessages.mockImplementation(async (sessionId: string) =>
      sessionId === 'child1' ? [] : rows
    );
    api.createChatSubSession.mockImplementation(async (input: {
      parentSessionId: string;
      parentMessageId: string;
      quote: string;
      start?: number;
      end?: number;
    }) => {
      rows = rows.map((row) =>
        row.id === input.parentMessageId
          ? {
              ...row,
              explorations: [
                {
                  id: 'whole1',
                  sessionId: 'child1',
                  messageId: row.id,
                  text: input.quote,
                  ...(input.start !== undefined ? { start: input.start, end: input.end } : {}),
                  createdAt: 6
                }
              ]
            }
          : row
      );
      return { ...childSession, quote: input.quote };
    });

    mountPanel(3);
    await vi.waitFor(() => expect(document.body.textContent).toContain('孤立系统中熵总是增加'));
    const wholeBtn = Array.from(document.querySelectorAll<HTMLButtonElement>('.answer-quote-actions button')).find((b) =>
      b.textContent?.includes('新开子窗口深究')
    );
    expect(wholeBtn).toBeTruthy();
    wholeBtn!.click();

    await vi.waitFor(() => expect(api.createChatSubSession).toHaveBeenCalledTimes(1));
    expect(api.createChatSubSession.mock.calls[0][0].quote).toBe('熵是系统混乱程度的度量。孤立系统中熵总是增加。');
    await vi.waitFor(() => expect(document.querySelector('.subwindow')).not.toBeNull());
    const back = Array.from(document.querySelectorAll<HTMLButtonElement>('.subwindow button')).find((b) =>
      (b.getAttribute('aria-label') ?? '').includes('返回主问答')
    );
    expect(back).toBeTruthy();
    back!.click();
    await vi.waitFor(() => expect(document.querySelector('.explored-list')?.textContent).toContain('已深究子窗口 1'));
    expect(document.querySelector('.assistant-content mark.explored-mark')).toBeNull();
  });
});

describe('ReaderChatPanel retry and withdraw-edit', () => {
  const findButton = (label: string, root: ParentNode = document) =>
    Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(
      (item) => item.textContent?.replace(/\s+/g, ' ').trim() === label
    );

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

  it('shows 重新发送 under the failed sent message and retries with the same question in place', async () => {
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
        { id: 'a2', sessionId: 's1', role: 'assistant', content: '重新发送后的新回答。', createdAt: 21 }
      ];
    });

    mountPanel(3);
    await vi.waitFor(() => expect(document.querySelector('#reader-chat-input')).not.toBeNull());
    const textarea = document.querySelector<HTMLTextAreaElement>('#reader-chat-input')!;
    textarea.value = '画个图';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    document.querySelector<HTMLButtonElement>('.send-btn')!.click();

    await vi.waitFor(() => expect(document.querySelector('.user-message-actions.is-failed')).not.toBeNull());
    expect(document.body.textContent).toContain('未收到回复');
    const retry = findButton('重新发送', document.querySelector('.user-message-actions.is-failed')!);
    expect(retry).toBeTruthy();
    retry!.click();

    await vi.waitFor(() => expect(api.sendChatMessageStream).toHaveBeenCalledTimes(2));
    expect(api.withdrawChatMessage).toHaveBeenCalledWith('u1');
    expect(api.sendChatMessageStream.mock.calls[1][0].content).toBe('画个图');
    await vi.waitFor(() => expect(document.body.textContent).toContain('重新发送后的新回答。'));
    expect(document.querySelector('.user-message-actions.is-failed')).toBeNull();
  });

  it('withdraws a question for editing, removes the old answer, and shows the edited replacement', async () => {
    rows = [
      { id: 'u1', sessionId: 's1', role: 'user', content: '旧问题', createdAt: 1 },
      { id: 'a1', sessionId: 's1', role: 'assistant', content: '旧回答内容', createdAt: 2 },
      { id: 'u2', sessionId: 's1', role: 'user', content: '后续问题', createdAt: 3 },
      { id: 'a2', sessionId: 's1', role: 'assistant', content: '后续回答', createdAt: 4 }
    ];
    mockWithdraw();
    api.sendChatMessageStream.mockImplementation(async (params: { content: string; sessionId?: string }) => {
      rows = [
        ...rows,
        { id: 'u-new', sessionId: params.sessionId ?? 's1', role: 'user', content: params.content, createdAt: 50 },
        { id: 'a-new', sessionId: params.sessionId ?? 's1', role: 'assistant', content: '修改后的新回答。', createdAt: 51 }
      ];
    });

    mountPanel(3);
    await vi.waitFor(() => expect(document.body.textContent).toContain('旧回答内容'));
    const edit = findButton('撤回修改', document.querySelector('.user-message-actions')!);
    expect(edit).toBeTruthy();
    edit!.click();

    await vi.waitFor(() => expect(api.withdrawChatMessage).toHaveBeenCalledWith('u1'));
    await vi.waitFor(() =>
      expect(document.querySelector<HTMLTextAreaElement>('#reader-chat-input')!.value).toBe('旧问题')
    );
    expect(document.body.textContent).not.toContain('旧回答内容');
    expect(document.body.textContent).not.toContain('后续回答');

    const textarea = document.querySelector<HTMLTextAreaElement>('#reader-chat-input')!;
    textarea.value = '修改后的问题';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    document.querySelector<HTMLButtonElement>('.send-btn')!.click();

    await vi.waitFor(() => expect(api.sendChatMessageStream).toHaveBeenCalledTimes(1));
    expect(api.sendChatMessageStream.mock.calls[0][0].content).toBe('修改后的问题');
    await vi.waitFor(() => expect(document.body.textContent).toContain('修改后的新回答。'));
    expect(document.body.textContent).not.toContain('旧回答内容');
  });

  it('keeps the failed text as a retryable bubble when no user message was persisted', async () => {
    let attempts = 0;
    api.sendChatMessageStream.mockImplementation(async (params: { content: string; sessionId?: string }) => {
      attempts++;
      if (attempts === 1) throw new api.AiError('no-key', '还没有设置 AI 服务商或 API Key');
      rows = [
        { id: 'u-syn', sessionId: 's1', role: 'user', content: params.content, createdAt: 10 },
        { id: 'a-syn', sessionId: 's1', role: 'assistant', content: '合成失败后的新回答。', createdAt: 11 }
      ];
    });

    mountPanel(3);
    await vi.waitFor(() => expect(document.querySelector('#reader-chat-input')).not.toBeNull());
    const textarea = document.querySelector<HTMLTextAreaElement>('#reader-chat-input')!;
    textarea.value = '还留在界面上的问题';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    document.querySelector<HTMLButtonElement>('.send-btn')!.click();

    await vi.waitFor(() => expect(document.querySelector('.msg-item.is-failed')).not.toBeNull());
    expect(document.querySelector('.msg-item.is-failed')?.textContent).toContain('还留在界面上的问题');
    const retry = findButton('重新发送', document.querySelector('.msg-item.is-failed')!);
    expect(retry).toBeTruthy();
    retry!.click();
    await vi.waitFor(() => expect(api.sendChatMessageStream).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(document.body.textContent).toContain('合成失败后的新回答。'));
    expect(document.querySelector('.msg-item.is-failed')).toBeNull();
  });
});

describe('ReaderChatPanel material selection quote', () => {
  async function sendText(text: string) {
    await vi.waitFor(() => expect(document.querySelector('#reader-chat-input')).not.toBeNull());
    const textarea = document.querySelector<HTMLTextAreaElement>('#reader-chat-input')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    setter.call(textarea, text);
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    document.querySelector<HTMLButtonElement>('.send-btn')!.click();
  }

  const selection = {
    id: 'sel-1',
    text: '孤立系统中熵总是增加',
    page: 5,
    blockIndex: 2,
    context: '这段前后的原文内容。孤立系统中熵总是增加。因此过程不可逆。'
  };

  it('pins the selected material text, sends its page and nearby context, then clears on success', async () => {
    const onClear = vi.fn();
    mountPanel(3, { materialSelection: selection, onClearMaterialSelection: onClear });
    await vi.waitFor(() => expect(document.querySelector('.material-quote')).not.toBeNull());
    expect(document.querySelector('.material-quote')?.textContent).toContain('引用原文 · 第 5 页');
    expect(document.querySelector('.material-quote')?.textContent).toContain(selection.text);

    await sendText('为什么这里一定成立？');
    await vi.waitFor(() => expect(api.sendChatMessageStream).toHaveBeenCalledTimes(1));
    const sent = api.sendChatMessageStream.mock.calls[0][0];
    expect(sent.currentPage).toBe(5);
    expect(sent.context).toMatchObject({
      articleId: 'a1',
      page: 5,
      selection: selection.text,
      selectionContext: selection.context
    });
    expect(pageImageApi.prepareReaderPageContext).toHaveBeenCalledWith(
      'a1',
      5,
      '为什么这里一定成立？',
      {
        title: '高等数学',
        selection: selection.text,
        signal: expect.any(AbortSignal)
      }
    );
    expect(onClear).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(document.querySelector('.material-quote')).toBeNull());
  });

  it('removes the pinned quote without sending when the user dismisses it', async () => {
    const onClear = vi.fn();
    mountPanel(3, {
      selection: selection.text,
      materialSelection: selection,
      onClearMaterialSelection: onClear
    });
    await vi.waitFor(() => expect(document.querySelector('.material-quote')).not.toBeNull());
    document.querySelector<HTMLButtonElement>('[aria-label="取消引用原文"]')!.click();
    await vi.waitFor(() => expect(document.querySelector('.material-quote')).toBeNull());
    expect(onClear).toHaveBeenCalledTimes(1);

    await sendText('这页讲了什么');
    await vi.waitFor(() => expect(api.sendChatMessageStream).toHaveBeenCalledTimes(1));
    const sent = api.sendChatMessageStream.mock.calls[0][0] as {
      currentPage?: number;
      context?: { selection?: string; selectionContext?: string };
    };
    expect(sent.currentPage).toBe(3);
    expect(sent.context?.selection).toBeUndefined();
    expect(sent.context?.selectionContext).toBeUndefined();
  });
});

describe('ReaderChatPanel image page context', () => {
  async function sendText(text: string) {
    await vi.waitFor(() => expect(document.querySelector('#reader-chat-input')).not.toBeNull());
    const textarea = document.querySelector<HTMLTextAreaElement>('#reader-chat-input')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    setter.call(textarea, text);
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    document.querySelector<HTMLButtonElement>('.send-btn')!.click();
  }

  it('attaches the current page image when OCR needs a visual fallback', async () => {
    const attachment = {
      kind: 'image',
      mime: 'image/jpeg',
      dataUrl: 'data:image/jpeg;base64,AAAA',
      name: '第 396 页 · 高等数学'
    };
    pageImageApi.readerPageNeedsImage.mockResolvedValue(true);
    pageImageApi.prepareReaderPageContext.mockResolvedValue({ attachment, ocrUsed: true });
    mountPanel(396);
    await vi.waitFor(() =>
      expect(document.querySelector('.page-image-note')?.textContent).toContain('本页是图片课件')
    );
    await sendText('详细解答ppt中的题目');
    await vi.waitFor(() => expect(api.sendChatMessageStream).toHaveBeenCalledTimes(1));
    const sent = api.sendChatMessageStream.mock.calls[0][0];
    expect(sent.sourceMode).toBe('material_assisted');
    expect(sent.attachments).toEqual([attachment]);
    expect(pageImageApi.prepareReaderPageContext).toHaveBeenCalledWith('a1', 396, '详细解答ppt中的题目', {
      title: '高等数学',
      signal: expect.any(AbortSignal)
    });
  });

  it('sends text without an image attachment when the page context is plain text', async () => {
    mountPanel(3);
    await sendText('这页讲了什么');
    await vi.waitFor(() => expect(api.sendChatMessageStream).toHaveBeenCalledTimes(1));
    const sent = api.sendChatMessageStream.mock.calls[0][0];
    expect(sent.attachments).toBeUndefined();
    expect(document.querySelector('.page-image-note')).toBeNull();
  });

  it('shows a warning when the page neither OCRs nor renders', async () => {
    pageImageApi.readerPageNeedsImage.mockResolvedValue(true);
    pageImageApi.prepareReaderPageContext.mockResolvedValue({
      attachment: null,
      warning: '第 396 页看起来是图片课件，但没能读取页面图片，回答可能不完整。'
    });
    mountPanel(396);
    await vi.waitFor(() =>
      expect(document.querySelector('.page-image-note')?.textContent).toContain('本页是图片课件')
    );
    await sendText('详细解答ppt中的题目');
    await vi.waitFor(() => expect(api.sendChatMessageStream).toHaveBeenCalledTimes(1));
    const sent = api.sendChatMessageStream.mock.calls[0][0];
    expect(sent.attachments).toBeUndefined();
    expect(document.querySelector('.page-image-note.is-warn')?.textContent).toContain('没能读取页面图片');
  });
});

describe('ReaderChatPanel recall and quiz integration (R1/R3/M4)', () => {
  beforeEach(() => {
    rows = [
      { id: 'm1', sessionId: 's1', role: 'user', content: '熵为什么增加？', createdAt: 1 },
      {
        id: 'm2',
        sessionId: 's1',
        role: 'assistant',
        content: '熵是系统混乱程度的度量。孤立系统中熵总是增加。',
        model: 'fake-model',
        createdAt: 2
      }
    ];
  });

  const findButton = (label: string) =>
    Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
      (item) => item.textContent?.replace(/\s+/g, ' ').trim() === label
    );

  it('hides the current answer for 考考我 and restores it after closing the practice panel', async () => {
    mountPanel(3);
    await vi.waitFor(() => expect(document.querySelector('.assistant-content')).not.toBeNull());
    const quiz = findButton('考考我');
    expect(quiz).toBeTruthy();
    quiz!.click();
    await vi.waitFor(() => expect(document.querySelector('.recall-panel')).not.toBeNull());
    expect(document.querySelector('.assistant-content')).toBeNull();
    expect(document.body.textContent).not.toContain('孤立系统中熵总是增加');
    expect(document.body.textContent).toContain('不看上面的解释');
    expect(api.sendChatMessageStream).not.toHaveBeenCalled();

    const close = document.querySelector<HTMLButtonElement>('.recall-panel button[aria-label="关闭回忆面板"]');
    expect(close).toBeTruthy();
    close!.click();
    await vi.waitFor(() => expect(document.querySelector('.recall-panel')).toBeNull());
    expect(document.querySelector('.assistant-content')).not.toBeNull();
  });

  it('shows a dismissible local recall hint after an answer without sending another request', async () => {
    rows = [];
    api.sendChatMessageStream.mockImplementation(async (params: { content: string; sessionId?: string }) => {
      rows = [
        { id: 'u1', sessionId: params.sessionId ?? 's1', role: 'user', content: params.content, createdAt: 3 },
        { id: 'a1', sessionId: params.sessionId ?? 's1', role: 'assistant', content: '刚讲完的要点。', createdAt: 4 }
      ];
    });
    mountPanel(3);
    await vi.waitFor(() => expect(document.querySelector('#reader-chat-input')).not.toBeNull());
    const textarea = document.querySelector<HTMLTextAreaElement>('#reader-chat-input')!;
    textarea.value = '讲讲这个要点';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    document.querySelector<HTMLButtonElement>('.send-btn')!.click();
    await vi.waitFor(() => expect(api.sendChatMessageStream).toHaveBeenCalledTimes(1));
    await vi.waitFor(() => expect(document.querySelector('.recall-hint-bar')).not.toBeNull());
    expect(document.querySelector('.recall-hint-bar')?.textContent).toContain('试着合上答案');
    expect(findButton('试着回忆')).toBeTruthy();
    expect(findButton('考考我')).toBeTruthy();
    expect(api.sendChatMessageStream).toHaveBeenCalledTimes(1);

    findButton('试着回忆')!.click();
    await vi.waitFor(() => expect(document.querySelector('.recall-panel')).not.toBeNull());
    expect(api.sendChatMessageStream).toHaveBeenCalledTimes(1);
    // Closing without answering restores the message list; no card is created automatically.
    const close = document.querySelector<HTMLButtonElement>('.recall-panel button[aria-label="关闭回忆面板"]');
    close!.click();
    await vi.waitFor(() => expect(document.querySelector('.recall-panel')).toBeNull());
    expect(api.chatMessageToFlashcard).not.toHaveBeenCalled();
  });

  it('keeps proactive hints quiet when the companion switch is off', async () => {
    localStorage.setItem('lo.companion.enabled', '0');
    rows = [];
    api.sendChatMessageStream.mockImplementation(async (params: { content: string; sessionId?: string }) => {
      rows = [
        { id: 'u1', sessionId: params.sessionId ?? 's1', role: 'user', content: params.content, createdAt: 3 },
        { id: 'a1', sessionId: params.sessionId ?? 's1', role: 'assistant', content: '刚讲完的要点。', createdAt: 4 }
      ];
    });
    mountPanel(3);
    await vi.waitFor(() => expect(document.querySelector('#reader-chat-input')).not.toBeNull());
    const textarea = document.querySelector<HTMLTextAreaElement>('#reader-chat-input')!;
    textarea.value = '讲讲这个要点';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    document.querySelector<HTMLButtonElement>('.send-btn')!.click();
    await vi.waitFor(() => expect(api.sendChatMessageStream).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    flushSync();
    expect(document.querySelector('.recall-hint-bar')).toBeNull();
  });
});

describe('ReaderChatPanel Ice integration', () => {
  it('sends the current reading context to Ice and shows tool steps', async () => {
    api.sendChatMessageStream.mockImplementation(async (rawParams) => {
      const params = rawParams as unknown as {
        ice?: { onEvent?: (event: Record<string, unknown>) => void };
        onDelta?: (delta: string, full: string) => void;
        onContextInfo?: (info: { promptTokens: number; contextWindow: number; model?: string }) => void;
      };
      params.onContextInfo?.({ promptTokens: 1200, contextWindow: 128000, model: 'fake' });
      params.ice?.onEvent?.({
        type: 'step',
        step: { id: 's1', name: 'notes.search', title: '搜索笔记', status: 'running' }
      });
      params.ice?.onEvent?.({
        type: 'step',
        step: {
          id: 's1',
          name: 'notes.search',
          title: '搜索笔记',
          status: 'done',
          result: { ok: true, data: { summary: '找到 2 条笔记' } }
        }
      });
      params.onDelta?.('这是 Ice 的回答', '这是 Ice 的回答');
      params.ice?.onEvent?.({
        type: 'done',
        result: { ok: true, content: '这是 Ice 的回答', steps: [], metrics: { durationMs: 10, requests: 1, toolCalls: 1 } }
      });
    });
    mountPanel(5);
    await vi.waitFor(() => expect(document.querySelector('#reader-chat-input')).not.toBeNull());
    const textarea = document.querySelector<HTMLTextAreaElement>('#reader-chat-input')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    setter.call(textarea, '这段怎么理解');
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    document.querySelector<HTMLButtonElement>('.send-btn')!.click();
    await vi.waitFor(() => expect(api.sendChatMessageStream).toHaveBeenCalledTimes(1));
    const sent = api.sendChatMessageStream.mock.calls[0][0] as {
      ice?: { context?: Record<string, unknown> };
    };
    expect(sent.ice?.context).toMatchObject({
      page: 'reader',
      articleId: 'a1',
      spaceId: 'sp1',
      articleTitle: '高等数学',
      pageNumber: 5
    });
    await vi.waitFor(() => expect(document.querySelector('[data-ice-step-trail]')).not.toBeNull());
    expect(document.body.textContent).toContain('搜索笔记');
    expect(document.body.textContent).toContain('找到 2 条笔记');
  });

  it('opens the article history list and switches to a stored conversation', async () => {
    api.listChatSessions.mockResolvedValueOnce([
      {
        id: 's2',
        articleId: 'a1',
        spaceId: 'sp1',
        title: '昨天的阅读对话',
        sourceMode: 'material_assisted',
        createdAt: 1,
        updatedAt: 10
      },
      {
        id: 'other',
        articleId: 'a2',
        spaceId: 'sp1',
        title: '别的文章对话',
        sourceMode: 'material_assisted',
        createdAt: 1,
        updatedAt: 11
      }
    ]);
    api.getChatSession.mockResolvedValueOnce({
      id: 's2',
      articleId: 'a1',
      spaceId: 'sp1',
      title: '昨天的阅读对话',
      sourceMode: 'material_assisted',
      createdAt: 1,
      updatedAt: 10
    } as unknown as Awaited<ReturnType<typeof api.getChatSession>>);
    rows = [
      { id: 'm2', sessionId: 's2', role: 'user', content: '历史消息内容', createdAt: 2 }
    ];
    mountPanel(3);
    await vi.waitFor(() => {
      const button = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
        (item) => item.textContent?.replace(/\s+/g, ' ').trim() === '历史'
      );
      expect(button).toBeTruthy();
    });
    const historyButton = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(
      (item) => item.textContent?.replace(/\s+/g, ' ').trim() === '历史'
    )!;
    historyButton.click();
    await vi.waitFor(() => expect(document.body.textContent).toContain('昨天的阅读对话'));
    expect(document.body.textContent).not.toContain('别的文章对话');
    const item = Array.from(document.querySelectorAll<HTMLButtonElement>('.history-item')).find(
      (button) => button.textContent?.includes('昨天的阅读对话')
    )!;
    item.click();
    await vi.waitFor(() => expect(document.body.textContent).toContain('历史消息内容'));
    expect(api.getChatSession).toHaveBeenCalledWith('s2');
  });
});

describe('ReaderChatPanel citations and scroll', () => {
  it('does not show a citations box when the answer never cites the material', async () => {
    rows = [
      { id: 'u1', sessionId: 's1', role: 'user', content: '什么是梯度消失？', createdAt: 1 },
      {
        id: 'a1',
        sessionId: 's1',
        role: 'assistant',
        content: '梯度消失是深层网络训练中梯度逐层变小的现象。',
        citations: [{ articleId: 'a1', page: 1, label: '第 1 页', excerpt: '极限的定义' }],
        createdAt: 2
      }
    ];
    mountPanel(1);
    await vi.waitFor(() => expect(document.body.textContent).toContain('梯度消失是深层网络训练中梯度逐层变小的现象'));
    expect(document.querySelector('.citations-box')).toBeNull();
  });

  it('keeps only the citations the answer actually references with their original numbering', async () => {
    rows = [
      { id: 'u1', sessionId: 's1', role: 'user', content: '第 2 页说了什么？', createdAt: 1 },
      {
        id: 'a1',
        sessionId: 's1',
        role: 'assistant',
        content: '根据原文 [2]，这个结论成立。',
        citations: [
          { articleId: 'a1', page: 1, label: '第 1 页', excerpt: 'A' },
          { articleId: 'a1', page: 2, label: '第 2 页', excerpt: 'B' }
        ],
        createdAt: 2
      }
    ];
    mountPanel(1);
    await vi.waitFor(() => expect(document.querySelector('.citations-box')).not.toBeNull());
    const chips = Array.from(document.querySelectorAll<HTMLButtonElement>('.citation-chip'));
    expect(chips.map((chip) => chip.textContent?.replace(/\s+/g, ' ').trim())).toEqual(['[2] 第 2 页']);
  });

  it('does not read computed styles inside the list scroll handler', async () => {
    rows = [
      { id: 'u1', sessionId: 's1', role: 'user', content: '问题', createdAt: 1 },
      { id: 'a1', sessionId: 's1', role: 'assistant', content: '回答', createdAt: 2 }
    ];
    mountPanel(1);
    await vi.waitFor(() => expect(document.querySelector('.messages-list')).not.toBeNull());
    const list = document.querySelector<HTMLElement>('.messages-list')!;
    const spy = vi.spyOn(window, 'getComputedStyle');
    try {
      list.dispatchEvent(new Event('scroll'));
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});

describe('ReaderChatPanel deep-linked session', () => {
  it('activates the requested article session and reports missing sessions', async () => {
    const deepSession = {
      id: 'deep-session',
      articleId: 'a1',
      spaceId: 'sp1',
      title: '指定文章会话',
      sourceMode: 'material_assisted',
      createdAt: 1,
      updatedAt: 2
    } as unknown as Awaited<ReturnType<typeof api.getChatSession>>;
    api.getChatSession.mockResolvedValueOnce(deepSession);
    rows = [
      {
        id: 'm-deep',
        sessionId: 'deep-session',
        role: 'user',
        content: '指定文章会话里的内容',
        createdAt: 2
      }
    ];
    mountPanel(2, { initialSessionId: 'deep-session' });
    await vi.waitFor(() => expect(document.body.textContent).toContain('指定文章会话里的内容'));
    expect(api.getChatSession).toHaveBeenCalledWith('deep-session');
    expect(api.getOrCreateArticleChatSession).not.toHaveBeenCalled();

    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';
    rows = [];
    api.getChatSession.mockResolvedValueOnce(undefined);
    mountPanel(2, { initialSessionId: 'gone-session' });
    await vi.waitFor(() => expect(document.body.textContent).toContain('找不到这个对话'));
    const openDefault = document.querySelector<HTMLButtonElement>('.notice-bar .notice-action');
    expect(openDefault?.textContent).toContain('打开当前文章的对话');
    openDefault!.click();
    await vi.waitFor(() => expect(api.getOrCreateArticleChatSession).toHaveBeenCalled());
  });
});

describe('ReaderChatPanel fresh Ice context and manual attachments', () => {
  async function waitInput() {
    await vi.waitFor(() => expect(document.querySelector('#reader-chat-input')).not.toBeNull());
  }

  function pickFile(input: HTMLInputElement, files: File[]) {
    Object.defineProperty(input, 'files', { configurable: true, value: files });
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  async function sendText(text: string) {
    const textarea = document.querySelector<HTMLTextAreaElement>('#reader-chat-input')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    setter.call(textarea, text);
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    document.querySelector<HTMLButtonElement>('.send-btn')!.click();
  }

  it('requests a fresh Ice page context before reading it for a send', async () => {
    let freshEvents = 0;
    let contextCallsWhenRequested = -1;
    const onFresh = () => {
      freshEvents += 1;
      if (contextCallsWhenRequested < 0) contextCallsWhenRequested = api.getIcePageContext.mock.calls.length;
    };
    window.addEventListener('ice-request-fresh-context', onFresh);
    try {
      mountPanel(3);
      await waitInput();
      const before = api.getIcePageContext.mock.calls.length;
      await sendText('你好');
      await vi.waitFor(() => expect(api.sendChatMessageStream).toHaveBeenCalledTimes(1));
      expect(freshEvents).toBe(1);
      expect(contextCallsWhenRequested).toBe(before);
      expect(api.getIcePageContext.mock.calls.length).toBe(before + 1);
    } finally {
      window.removeEventListener('ice-request-fresh-context', onFresh);
    }
  });

  it('attaches a picked image, previews it, sends it, and removes it when dismissed', async () => {
    mountPanel(3);
    await waitInput();
    expect(document.querySelector<HTMLButtonElement>('.send-btn')!.disabled).toBe(true);
    const input = document.querySelector<HTMLInputElement>('input[data-reader-attach="image"]')!;
    expect(input).not.toBeNull();
    pickFile(input, [new File(['png-bytes'], '板书.png', { type: 'image/png' })]);
    await vi.waitFor(() => expect(document.querySelector('.composer-attachments .thumb img')).not.toBeNull());
    const img = document.querySelector<HTMLImageElement>('.composer-attachments .thumb img')!;
    expect(img.getAttribute('alt')).toBe('板书.png');
    expect(img.getAttribute('src')).toMatch(/^data:image\/png;base64,/);
    flushSync();
    expect(document.querySelector<HTMLButtonElement>('.send-btn')!.disabled).toBe(false);

    document.querySelector<HTMLButtonElement>('.composer-attachments [aria-label="移除这张图"]')!.click();
    flushSync();
    expect(document.querySelector('.composer-attachments')).toBeNull();
    expect(document.querySelector<HTMLButtonElement>('.send-btn')!.disabled).toBe(true);

    pickFile(input, [new File(['png-bytes'], '课件截图.png', { type: 'image/png' })]);
    await vi.waitFor(() => expect(document.querySelector('.composer-attachments .thumb img')).not.toBeNull());
    document.querySelector<HTMLButtonElement>('.send-btn')!.click();
    await vi.waitFor(() => expect(api.sendChatMessageStream).toHaveBeenCalledTimes(1));
    const sent = api.sendChatMessageStream.mock.calls[0][0] as {
      content: string;
      attachments?: Array<{ kind: string; mime?: string; name?: string; dataUrl?: string }>;
    };
    expect(sent.content).toBe('请讲解图片中的内容');
    expect(sent.attachments).toEqual([
      expect.objectContaining({
        kind: 'image',
        mime: 'image/png',
        name: '课件截图.png',
        dataUrl: expect.stringMatching(/^data:image\/png;base64,/)
      })
    ]);
    await vi.waitFor(() => expect(document.querySelector('.composer-attachments')).toBeNull());
  });

  it('uploads a document attachment, sends it with the question, and shows it in the sent bubble', async () => {
    api.sendChatMessageStream.mockImplementationOnce(async (params: { content: string; attachments?: Array<Record<string, unknown>> }) => {
      rows = [
        ...rows,
        { id: 'u-f', sessionId: 's1', role: 'user', content: params.content, attachments: params.attachments, createdAt: 2 },
        { id: 'a-f', sessionId: 's1', role: 'assistant', content: '收到文件。', createdAt: 3 }
      ];
    });
    mountPanel(3);
    await waitInput();
    const file = new File(['pdf-bytes'], '笔记.pdf', { type: 'application/pdf' });
    const input = document.querySelector<HTMLInputElement>('input[data-reader-attach="file"]')!;
    expect(input).not.toBeNull();
    pickFile(input, [file]);
    await vi.waitFor(() => expect(document.querySelector('.composer-attachments .file-attach')).not.toBeNull());
    expect(api.importIceWorkspaceFile).toHaveBeenCalledWith(file);
    expect(document.querySelector('.file-attach-name')?.textContent).toBe('笔记.pdf');
    await sendText('总结这份笔记');
    await vi.waitFor(() => expect(api.sendChatMessageStream).toHaveBeenCalledTimes(1));
    const sent = api.sendChatMessageStream.mock.calls[0][0] as {
      content: string;
      attachments?: Array<Record<string, unknown>>;
    };
    expect(sent.content).toBe('总结这份笔记');
    expect(sent.attachments).toEqual([
      expect.objectContaining({
        kind: 'file',
        name: '笔记.pdf',
        workspacePath: 'files/笔记.pdf',
        mime: 'application/pdf',
        size: 9
      })
    ]);
    await vi.waitFor(() => expect(document.querySelector('.msg-attachments .file-chip')?.textContent).toContain('笔记.pdf'));
  });

  it('keeps failed-send attachments so 撤回修改 restores them into the composer', async () => {
    api.sendChatMessageStream.mockRejectedValueOnce(new api.AiError('network', '网络不可用'));
    mountPanel(3);
    await waitInput();
    const input = document.querySelector<HTMLInputElement>('input[data-reader-attach="file"]')!;
    pickFile(input, [new File(['hello'], '资料.txt', { type: 'text/plain' })]);
    await vi.waitFor(() => expect(document.querySelector('.composer-attachments .file-attach')).not.toBeNull());
    await sendText('读一下');
    await vi.waitFor(() => expect(document.querySelector('.msg-item.is-failed')).not.toBeNull());
    expect(document.querySelector('.msg-item.is-failed .msg-attachments')?.textContent).toContain('资料.txt');
    const edit = Array.from(document.querySelectorAll<HTMLButtonElement>('.msg-item.is-failed button'))
      .find((item) => item.textContent?.includes('撤回修改'));
    expect(edit).toBeTruthy();
    edit!.click();
    flushSync();
    await vi.waitFor(() => expect(document.querySelector('.composer-attachments .file-attach-name')?.textContent).toBe('资料.txt'));
  });
});
