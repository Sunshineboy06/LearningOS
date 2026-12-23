import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { db } from '../../../lib/db';
import type { IceDeskSnapshot, IceDeskIntent } from '../../../lib';

const mocks = vi.hoisted(() => ({
  snapshot: null as IceDeskSnapshot | null,
  sent: [] as IceDeskIntent[]
}));

vi.mock('./deskTauri', () => ({
  isDeskTauriWindow: () => true,
  fetchDeskSnapshot: async () => mocks.snapshot,
  listenDeskPatch: async () => () => {},
  onDeskWindowFocus: async () => () => {},
  sendDeskIntent: async (intent: IceDeskIntent) => {
    mocks.sent.push(intent);
  },
  startDeskWindowDrag: async () => {}
}));

import IcePanelWindow from './IcePanelWindow.svelte';

let app: ReturnType<typeof mount> | null = null;

async function settle(ms = 20) {
  await new Promise((resolve) => setTimeout(resolve, ms));
  flushSync();
}

beforeEach(async () => {
  await db.open();
  await db.metadata.clear();
  mocks.sent = [];
  mocks.snapshot = {
    epoch: 1,
    seq: 1,
    surface: 'float',
    panelOpen: true,
    motion: 'idle',
    sessionId: 's1',
    activeTurn: {
      sessionId: 's1',
      turnId: 't1',
      userText: '问题',
      assistantText: '回答',
      phase: 'done',
      contextTokens: 20_000,
      contextWindow: 128_000,
      turnMetrics: {
        firstOutputMs: 500,
        totalMs: 2500,
        modelCalls: 1,
        toolCalls: 0,
        succeededTools: 0,
        failedTools: 0,
        cancelledTools: 0,
        generationMs: 2000,
        contextTokens: 20_000,
        contextWindow: 128_000,
        usage: { known: true, promptTokens: 12_000, completionTokens: 1000, totalTokens: 13_000 }
      }
    },
    usage: {
      contextTokens: 20_000,
      contextWindow: 128_000,
      turns: 1,
      totalPromptTokens: 12_000,
      totalCompletionTokens: 1000,
      totalTokens: 13_000,
      outputTokensPerSec: 500
    }
  };
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('IcePanelWindow', () => {
  it('shows bottom-left conversation totals and sends uploaded files with fallback text', async () => {
    app = mount(IcePanelWindow, { target: document.body });
    await settle(40);
    const bar = document.querySelector('[data-ice-session-usage-bar]')?.textContent ?? '';
    expect(bar).toContain('总上下文');
    expect(bar).toContain('约 20.0k / 128k · 15.6%');
    expect(bar).toContain('总消耗 Token 入 12.0k / 出 1.0k / 共 13.0k');
    expect(bar).toContain('速率 500 tok/s');
    expect(document.querySelector('button[aria-label="上传文件"]')).not.toBeNull();
    expect(document.querySelector('button[aria-label="文件工作区"]')).not.toBeNull();

    const input = document.querySelector<HTMLInputElement>('.composer-box input[type=file]')!;
    const file = new File(['快捷窗上传内容'], '快捷笔记.md', { type: 'text/markdown' });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(80);
    expect(document.querySelector('.panel-file-chip')?.textContent).toContain('快捷笔记.md');

    const textarea = document.querySelector<HTMLTextAreaElement>('textarea')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    setter.call(textarea, '');
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    const send = document.querySelector<HTMLButtonElement>('.composer-send')!;
    expect(send.disabled).toBe(false);
    send.click();
    await settle(40);
    const intent = mocks.sent.find((item) => item.type === 'send');
    expect(intent).toMatchObject({ type: 'send', text: '请阅读并处理我上传的文件' });
    expect(intent && intent.type === 'send' ? intent.attachments : []).toHaveLength(1);
    expect(intent && intent.type === 'send' ? intent.attachments?.[0] : undefined).toMatchObject({
      kind: 'file',
      name: '快捷笔记.md',
      workspacePath: '快捷笔记.md'
    });
    expect(document.querySelector('.panel-file-chip')).toBeNull();
  });

  it('shows the current reading context, opens history and loads a stored conversation', async () => {
    mocks.snapshot = {
      ...mocks.snapshot!,
      contextLabel: '正在阅读《高等数学》· 第 3 / 12 页',
      history: [
        { id: 's1', title: '当前阅读对话', updatedAt: 1000 },
        { id: 's2', title: '上一次复习', updatedAt: 2000 }
      ]
    };
    app = mount(IcePanelWindow, { target: document.body });
    await settle(40);
    expect(document.querySelector('[data-ice-desk-context]')?.textContent).toContain('正在阅读《高等数学》· 第 3 / 12 页');

    const historyButton = document.querySelector<HTMLButtonElement>('button[aria-label="历史对话"]')!;
    expect(historyButton).toBeTruthy();
    historyButton.click();
    await settle();
    expect(document.querySelector('#ice-panel-history')).toBeTruthy();
    expect(document.body.textContent).toContain('上一次复习');

    const item = Array.from(document.querySelectorAll<HTMLButtonElement>('.panel-history-item')).find(
      (button) => button.textContent?.includes('上一次复习')
    )!;
    item.click();
    await settle();
    expect(mocks.sent.find((intent) => intent.type === 'select_session')).toEqual({
      type: 'select_session',
      sessionId: 's2'
    });
  });

  it('renders stored messages when a history conversation is loaded', async () => {
    mocks.snapshot = {
      ...mocks.snapshot!,
      sessionTitle: '上一次复习',
      activeTurn: undefined,
      messages: [
        { id: 'm1', role: 'user', content: '之前的问题', createdAt: 1 },
        { id: 'm2', role: 'assistant', content: '之前的回答', createdAt: 2 }
      ]
    };
    app = mount(IcePanelWindow, { target: document.body });
    await settle(40);
    expect(document.body.textContent).toContain('之前的问题');
    expect(document.body.textContent).toContain('之前的回答');
    expect(document.querySelector('.panel-welcome')).toBeNull();
  });
});

describe('浮窗状态恢复', () => {
  it('停止无回执时可重试，静默期间自动恢复已完成状态', async () => {
    const old = mocks.snapshot!;
    mocks.snapshot = { ...old, activeTurn: { ...old.activeTurn!, phase: 'streaming' } };
    vi.useFakeTimers();
    try {
      app = mount(IcePanelWindow, { target: document.body });
      await vi.advanceTimersByTimeAsync(40);
      flushSync();
      const stop = document.querySelector<HTMLButtonElement>('.composer-send.is-stop')!;
      stop.click();
      flushSync();
      expect(stop.disabled).toBe(true);
      await vi.advanceTimersByTimeAsync(2700);
      flushSync();
      expect(stop.disabled).toBe(false);
      mocks.snapshot = { ...old, seq: 2 };
      await vi.advanceTimersByTimeAsync(5100);
      flushSync();
      expect(document.querySelector('.composer-send.is-stop')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('完成通知丢失后重新获取状态并允许发送草稿', async () => {
    const old = mocks.snapshot!;
    mocks.snapshot = { ...old, activeTurn: { ...old.activeTurn!, phase: 'streaming' } };
    app = mount(IcePanelWindow, { target: document.body });
    await settle(40);
    const textarea = document.querySelector('textarea')!;
    textarea.value = '继续';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    mocks.snapshot = { ...old, seq: 2 };
    document.querySelector<HTMLButtonElement>('.is-stop')!.click();
    await settle(50);
    expect(mocks.sent.at(-1)?.type).toBe('stop');
    expect(document.querySelector('.composer-send.is-stop')).toBeNull();
    const send = document.querySelector<HTMLButtonElement>('.composer-send')!;
    expect(send.disabled).toBe(false);
    send.click();
    await settle();
    expect(mocks.sent.at(-1)).toMatchObject({ type: 'send', text: '继续' });
  });
});
