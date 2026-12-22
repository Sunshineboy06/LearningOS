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
});