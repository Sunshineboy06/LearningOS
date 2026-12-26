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
    DIAGRAM_FENCE: 'lo-diagram',
    parseDiagramSpec: vi.fn(() => ({ ok: false, error: 'not a diagram' })),
    parseMarkdown: vi.fn((source: string) =>
      source ? [{ type: 'paragraph', children: [{ type: 'text', text: source }] }] : []
    ),
    listChatMessages: vi.fn(async (_sessionId: string): Promise<Row[]> => []),
    getIcePageContext: vi.fn(() => ({
      page: 'reader' as const,
      route: '#/read/a1',
      title: '沉浸阅读',
      articleId: 'a1'
    })),
    onChatChanged: vi.fn(() => () => {}),
    withdrawChatMessage: vi.fn(async (messageId: string) => ({
      removedMessageIds: [messageId],
      removedSessionIds: [],
      removedInquiryIds: []
    })),
    sendChatMessageStream: vi.fn(
      async (_params: { content: string; sessionId?: string; [key: string]: unknown }): Promise<void> => {}
    )
  };
});

vi.mock('../../lib', () => ({
  ...api,
  repairGarbledText: (text: string) => ({
    garbled: false,
    text,
    repaired: false,
    remaining: false,
    reasons: []
  })
}));

import ChatSubWindow from './ChatSubWindow.svelte';

let app: ReturnType<typeof mount> | null = null;
let rows: Row[] = [];

const session = {
  id: 'child1',
  articleId: 'a1',
  spaceId: 'sp1',
  parentSessionId: 's1',
  parentMessageId: 'm2',
  quote: '孤立系统中熵总是增加',
  title: '深究',
  sourceMode: 'material_assisted' as const,
  createdAt: 1,
  updatedAt: 1
};

const settle = async () => {
  for (let i = 0; i < 4; i++) await Promise.resolve();
  flushSync();
};

const findButton = (label: string, root: ParentNode = document) =>
  Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(
    (item) => item.textContent?.replace(/\s+/g, ' ').trim() === label
  );

function mountSub() {
  app = mount(ChatSubWindow, {
    target: document.body,
    props: {
      session,
      articleId: 'a1',
      spaceId: 'sp1',
      currentPage: 2,
      thinkingMode: 'deep',
      hasUsableAi: true,
      onClose: () => {}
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

beforeEach(() => {
  vi.clearAllMocks();
  rows = [];
  api.listChatMessages.mockImplementation(async () => rows);
  mockWithdraw();
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('ChatSubWindow retry and withdraw-edit', () => {
  it('shows 重新发送 under the failed follow-up and retries in place without creating an inquiry', async () => {
    let attempts = 0;
    api.sendChatMessageStream.mockImplementation(async (params: { content: string }) => {
      attempts++;
      if (attempts === 1) {
        rows = [{ id: 'cu1', sessionId: 'child1', role: 'user', content: params.content, createdAt: 2 }];
        throw new api.AiError('network', 'AI 服务暂时不可用，请稍后再试');
      }
      rows = [
        ...rows,
        { id: 'cu3', sessionId: 'child1', role: 'user', content: params.content, createdAt: 3 },
        { id: 'ca3', sessionId: 'child1', role: 'assistant', content: '子窗口重发后的回答。', createdAt: 4 }
      ];
    });
    mountSub();
    await vi.waitFor(() => expect(document.querySelector('.subwindow')).not.toBeNull());
    const textarea = document.querySelector<HTMLTextAreaElement>('#sub-chat-input')!;
    textarea.value = '这里为什么成立？';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    document.querySelector<HTMLButtonElement>('.sub-send')!.click();

    await vi.waitFor(() => expect(document.querySelector('.sub-user-actions.is-failed')).not.toBeNull());
    expect(document.querySelector('.sub-msg.is-user')?.textContent).toContain('这里为什么成立？');
    const retry = findButton('重新发送', document.querySelector('.sub-user-actions.is-failed')!);
    expect(retry).toBeTruthy();
    retry!.click();

    await vi.waitFor(() => expect(api.sendChatMessageStream).toHaveBeenCalledTimes(2));
    expect(api.withdrawChatMessage).toHaveBeenCalledWith('cu1');
    expect(api.sendChatMessageStream.mock.calls[1][0]).toMatchObject({
      sessionId: 'child1',
      content: '这里为什么成立？',
      recordInquiry: false
    });
    await vi.waitFor(() => expect(document.body.textContent).toContain('子窗口重发后的回答。'));
    expect(document.querySelector('.sub-user-actions.is-failed')).toBeNull();
  });

  it('withdraws a follow-up for editing and replaces the old answer on send', async () => {
    rows = [
      { id: 'cu1', sessionId: 'child1', role: 'user', content: '旧追问', createdAt: 1 },
      { id: 'ca1', sessionId: 'child1', role: 'assistant', content: '旧子窗口回答', createdAt: 2 }
    ];
    api.sendChatMessageStream.mockImplementation(async (params: { content: string }) => {
      rows = [
        ...rows,
        { id: 'cu-new', sessionId: 'child1', role: 'user', content: params.content, createdAt: 10 },
        { id: 'ca-new', sessionId: 'child1', role: 'assistant', content: '修改后的子窗口回答。', createdAt: 11 }
      ];
    });
    mountSub();
    await vi.waitFor(() => expect(document.body.textContent).toContain('旧子窗口回答'));
    const edit = findButton('撤回修改', document.querySelector('.sub-user-actions')!);
    expect(edit).toBeTruthy();
    edit!.click();

    await vi.waitFor(() => expect(api.withdrawChatMessage).toHaveBeenCalledWith('cu1'));
    await vi.waitFor(() => expect(document.querySelector<HTMLTextAreaElement>('#sub-chat-input')!.value).toBe('旧追问'));
    expect(document.body.textContent).not.toContain('旧子窗口回答');

    const textarea = document.querySelector<HTMLTextAreaElement>('#sub-chat-input')!;
    textarea.value = '修改后的追问';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    document.querySelector<HTMLButtonElement>('.sub-send')!.click();
    await vi.waitFor(() => expect(api.sendChatMessageStream).toHaveBeenCalledTimes(1));
    expect(api.sendChatMessageStream.mock.calls[0][0].content).toBe('修改后的追问');
    await vi.waitFor(() => expect(document.body.textContent).toContain('修改后的子窗口回答。'));
    expect(document.body.textContent).not.toContain('旧子窗口回答');
  });

  it('A-07: sends ice context, renders live streaming deltas and active Ice step label', async () => {
    let resolveStream!: () => void;
    const streamGate = new Promise<void>((resolve) => {
      resolveStream = resolve;
    });
    api.sendChatMessageStream.mockImplementation(async (params: Record<string, any>) => {
      params.ice?.onEvent?.({
        type: 'step',
        step: { id: 's1', name: 'library.search_articles', title: '搜索课程资料', status: 'running' }
      });
      await settle();
      params.onDelta?.('熵增原理', '熵增原理说明孤立系统的混乱度不会自发减少。');
      await streamGate;
      rows = [
        { id: 'cu-stream', sessionId: 'child1', role: 'user', content: params.content, createdAt: 10 },
        {
          id: 'ca-stream',
          sessionId: 'child1',
          role: 'assistant',
          content: '熵增原理说明孤立系统的混乱度不会自发减少。',
          createdAt: 11
        }
      ];
    });

    mountSub();
    await vi.waitFor(() => expect(document.querySelector('.subwindow')).not.toBeNull());
    const textarea = document.querySelector<HTMLTextAreaElement>('#sub-chat-input')!;
    textarea.value = '再详细解释一下熵增';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    await settle();
    document.querySelector<HTMLButtonElement>('.sub-send')!.click();

    await vi.waitFor(() => expect(api.sendChatMessageStream).toHaveBeenCalledTimes(1));
    const callArgs = api.sendChatMessageStream.mock.calls[0][0] as Record<string, any>;
    expect(callArgs.ice).toBeDefined();
    expect(callArgs.ice.context).toMatchObject({ page: 'reader', articleId: 'a1', spaceId: 'sp1', pageNumber: 2 });
    await vi.waitFor(() => expect(document.body.textContent).toContain('搜索课程资料'));
    await vi.waitFor(() => expect(document.body.textContent).toContain('熵增原理说明孤立系统的混乱度不会自发减少。'));

    resolveStream();
    await vi.waitFor(() => expect(document.querySelector('.is-streaming')).toBeNull());
    expect(document.body.textContent).toContain('熵增原理说明孤立系统的混乱度不会自发减少。');
  });
});
