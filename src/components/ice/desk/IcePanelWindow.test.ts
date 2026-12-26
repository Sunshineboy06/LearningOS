import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { db } from '../../../lib/db';
import type { IceDeskSnapshot, IceDeskIntent } from '../../../lib';

const mocks = vi.hoisted(() => ({
  snapshot: null as IceDeskSnapshot | null,
  sent: [] as IceDeskIntent[],
  resizes: [] as string[]
}));

vi.mock('./deskTauri', () => ({
  isDeskTauriWindow: () => true,
  fetchDeskSnapshot: async () => mocks.snapshot,
  listenDeskPatch: async () => () => {},
  onDeskWindowFocus: async () => () => {},
  sendDeskIntent: async (intent: IceDeskIntent) => {
    mocks.sent.push(intent);
  },
  startDeskWindowDrag: async () => {},
  startDeskWindowResize: async (direction: string) => {
    mocks.resizes.push(direction);
  }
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
  mocks.resizes = [];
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
    const usageBar = document.querySelector('[data-ice-session-usage-bar]')!;
    const fold = usageBar.querySelector<HTMLDetailsElement>('details')!;
    expect(fold.open).toBe(false);
    expect(fold.querySelector('summary')?.textContent).toContain('用量');
    expect(fold.querySelector('summary')?.textContent).not.toContain('Token');
    const bar = usageBar.textContent ?? '';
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

  it('keeps the waiting row short instead of echoing long step titles', async () => {
    const longTitle = '局部修改工作区文本文件（可用 oldText/newText、edits 批量替换，或 startLine/endLine 原子替换行范围，避免整篇重发）';
    mocks.snapshot = {
      ...mocks.snapshot!,
      activeTurn: {
        sessionId: 's1',
        turnId: 't2',
        userText: '继续补全资料',
        assistantText: '',
        phase: 'waiting',
        statusText: longTitle,
        steps: [
          {
            id: 'a',
            name: 'files.patch',
            title: longTitle,
            status: 'running',
            args: { path: '数学分析III_第四次课程测试_讲义.html' },
            progress: { label: '正在修改 数学分析III_第四次课程测试_讲义.html · 25659 字' }
          }
        ]
      }
    };
    app = mount(IcePanelWindow, { target: document.body });
    await settle(40);
    const line = document.querySelector('.thinking-line');
    expect(line?.querySelector('.thinking-text')?.textContent).toBe('正在思考…');
    expect(line?.textContent).not.toContain('局部修改工作区文本文件');
    expect(line?.querySelectorAll('.thinking-dots i')).toHaveLength(3);
    expect(document.querySelector('.panel-subtitle')?.textContent).toBe('正在处理…');
    expect(document.querySelector('.panel-subtitle')?.textContent).not.toContain(longTitle);
    expect(document.querySelector('.step-summary-text')?.textContent).toBe('正在调用能力 · 已完成 0/1 步');
  });

  it('supports resizing from all four edges and four corners', async () => {
    app = mount(IcePanelWindow, { target: document.body });
    await settle(40);
    const handles = document.querySelectorAll<HTMLButtonElement>('.panel-resize');
    expect(handles).toHaveLength(8);
    for (const handle of handles) {
      handle.dispatchEvent(new MouseEvent('pointerdown', { button: 0, bubbles: true }));
    }
    await settle();
    expect(mocks.resizes).toEqual([
      'North',
      'South',
      'West',
      'East',
      'NorthWest',
      'NorthEast',
      'SouthWest',
      'SouthEast'
    ]);
  });

  it('shows a short welcome without explaining what the quick window cannot do', async () => {
    mocks.snapshot = { ...mocks.snapshot!, activeTurn: undefined, messages: [] };
    app = mount(IcePanelWindow, { target: document.body });
    await settle(40);
    const welcome = document.querySelector('.panel-welcome')!;
    expect(welcome.textContent).toContain('嗨，我是 Ice');
    expect(welcome.textContent).not.toContain('主窗口');
    expect(welcome.textContent).not.toContain('复杂操作');
  });

  it('shows elapsed time in the folded usage summary while generating', async () => {
    mocks.snapshot = {
      ...mocks.snapshot!,
      activeTurn: {
        ...mocks.snapshot!.activeTurn!,
        phase: 'streaming',
        assistantText: '',
        turnMetrics: undefined,
        startedAt: Date.now() - 1500
      }
    };
    app = mount(IcePanelWindow, { target: document.body });
    await settle(40);
    const fold = document.querySelector<HTMLDetailsElement>('[data-ice-session-usage-bar] details')!;
    expect(fold.open).toBe(false);
    const live = fold.querySelector('[data-usage-fold-live]')?.textContent ?? '';
    expect(live).toContain('生成中');
    expect(live).toContain('已用时');
  });

  it('hides the bottom usage fold when no token or context usage is available and avoids duplicate tool timing', async () => {
    mocks.snapshot = {
      ...mocks.snapshot!,
      usage: undefined,
      activeTurn: {
        ...mocks.snapshot!.activeTurn!,
        phase: 'done',
        assistantText: '已打开阅读今日推送。',
        contextTokens: undefined,
        steps: [
          {
            id: 's1',
            name: 'nav.open_reading',
            title: '打开阅读',
            status: 'done',
            durationMs: 12
          },
          {
            id: 's2',
            name: 'bookshelf.get_daily',
            title: '今日阅读推送',
            status: 'done',
            durationMs: 15
          }
        ],
        turnMetrics: {
          firstOutputMs: 346,
          totalMs: 1720,
          generationMs: 1682,
          modelCalls: 2,
          toolCalls: 2,
          succeededTools: 2,
          failedTools: 0,
          cancelledTools: 0,
          usage: { known: false }
        }
      }
    };
    app = mount(IcePanelWindow, { target: document.body });
    await settle(40);
    expect(document.querySelector('[data-ice-session-usage-bar]')).toBeNull();
    const trail = document.querySelector('[data-ice-step-trail]')!;
    expect(trail.textContent).toContain('工具耗时 27 ms');
    const usageLine = document.querySelector('[data-ice-usage]')!;
    expect(usageLine.textContent).toContain('首字 346 ms');
    expect(usageLine.textContent).toContain('总耗时 1.72 s');
    expect(usageLine.querySelector('[data-usage-breakdown]')).toBeNull();
  });

  it('shows a compact usage summary in the bottom fold when token usage is present', async () => {
    mocks.snapshot = {
      ...mocks.snapshot!,
      usage: {
        turns: 1,
        totalTokens: 1350,
        contextTokens: 20_000,
        contextWindow: 128_000
      },
      activeTurn: {
        ...mocks.snapshot!.activeTurn!,
        phase: 'done',
        assistantText: '完成。'
      }
    };
    app = mount(IcePanelWindow, { target: document.body });
    await settle(40);
    const bar = document.querySelector('[data-ice-session-usage-bar]')!;
    expect(bar).not.toBeNull();
    expect(bar.querySelector('summary')?.textContent).toContain('1.4k');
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

  it('lets a new conversation or history switch interrupt a running turn', async () => {
    mocks.snapshot = {
      ...mocks.snapshot!,
      history: [
        { id: 's1', title: '当前', updatedAt: 1000 },
        { id: 's2', title: '之前', updatedAt: 2000 }
      ],
      activeTurn: {
        ...mocks.snapshot!.activeTurn!,
        phase: 'waiting',
        assistantText: '',
        statusText: '思考中…'
      }
    };
    app = mount(IcePanelWindow, { target: document.body });
    await settle(40);
    const newButton = document.querySelector<HTMLButtonElement>('button[aria-label="开始新对话"]')!;
    expect(newButton.disabled).toBe(false);
    newButton.click();
    await settle();
    expect(mocks.sent.at(-1)).toEqual({ type: 'new_session' });

    document.querySelector<HTMLButtonElement>('button[aria-label="历史对话"]')!.click();
    await settle();
    const item = Array.from(document.querySelectorAll<HTMLButtonElement>('.panel-history-item')).find(
      (button) => button.textContent?.includes('之前')
    )!;
    expect(item.disabled).toBe(false);
    item.click();
    await settle();
    expect(mocks.sent.at(-1)).toEqual({ type: 'select_session', sessionId: 's2' });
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
