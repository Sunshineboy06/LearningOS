import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { db } from '../../lib/db';
import type { IceDeskIntent, IceDeskSnapshot } from '../../lib';

const mocks = vi.hoisted(() => ({
  snapshot: null as IceDeskSnapshot | null,
  sent: [] as IceDeskIntent[]
}));

vi.mock('../ice/desk/deskTauri', () => ({
  isDeskTauriWindow: () => true,
  fetchDeskSnapshot: async () => mocks.snapshot,
  listenDeskPatch: async () => () => {},
  onDeskWindowFocus: async () => () => {},
  sendDeskIntent: async (intent: IceDeskIntent) => {
    mocks.sent.push(intent);
  },
  startDeskWindowDrag: async () => {},
  startDeskWindowResize: async () => {}
}));

import IcePanelWindow from '../ice/desk/IcePanelWindow.svelte';

let app: ReturnType<typeof mount> | null = null;

async function settle(ms = 20) {
  await new Promise((resolve) => setTimeout(resolve, ms));
  flushSync();
}

function baseSnapshot(): IceDeskSnapshot {
  return {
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
      phase: 'done'
    }
  };
}

beforeEach(async () => {
  await db.open();
  await db.metadata.clear();
  mocks.sent = [];
  mocks.snapshot = baseSnapshot();
});

afterEach(() => {
  if (app) unmount(app);
  app = null;
  document.body.innerHTML = '';
});

describe('IcePanelWindow artifact review integration', () => {
  it('renders acceptance under an artifact reply and sends the fill-missing prompt through the existing send intent', async () => {
    mocks.snapshot = {
      ...baseSnapshot(),
      activeTurn: {
        sessionId: 's1',
        turnId: 't1',
        userText: '请生成完整讲义，共2章，附参考答案',
        assistantText: '# 第一章 极限\n1. 题一\n\n# 第二章 连续\n2. 题二\n\n参考答案\n1. A',
        phase: 'done'
      }
    };
    app = mount(IcePanelWindow, { target: document.body });
    await settle(40);
    const card = document.querySelector<HTMLElement>('[data-artifact-review]');
    expect(card).not.toBeNull();
    expect(card?.textContent).toContain('产出验收');
    expect(card?.textContent).toContain('含答案/解析');
    const button = Array.from(card!.querySelectorAll<HTMLButtonElement>('button')).find(
      (item) => item.textContent?.trim() === '继续补全'
    )!;
    expect(button).toBeTruthy();
    expect(button.disabled).toBe(false);
    button.click();
    await settle(40);
    const send = mocks.sent.find((intent) => intent.type === 'send');
    expect(send).toMatchObject({ type: 'send', sessionId: 's1' });
    expect(send && send.type === 'send' ? send.text : '').toContain('补齐');
    expect(send && send.type === 'send' ? send.text : '').toContain('覆盖清单');
  });

  it('disables continue while streaming and hides the card for ordinary replies', async () => {
    mocks.snapshot = {
      ...baseSnapshot(),
      activeTurn: {
        sessionId: 's1',
        turnId: 't1',
        userText: '请生成完整讲义',
        assistantText: '# 第一章 极限\n正在写',
        phase: 'streaming'
      }
    };
    app = mount(IcePanelWindow, { target: document.body });
    await settle(40);
    const streamingButton = document.querySelector<HTMLButtonElement>('[data-artifact-continue]');
    expect(streamingButton).not.toBeNull();
    expect(streamingButton?.disabled).toBe(true);

    if (app) unmount(app);
    app = null;
    document.body.innerHTML = '';

    mocks.snapshot = {
      ...baseSnapshot(),
      activeTurn: {
        sessionId: 's1',
        turnId: 't2',
        userText: '这两个概念有什么区别？',
        assistantText: '它们不一样。',
        phase: 'done'
      }
    };
    app = mount(IcePanelWindow, { target: document.body });
    await settle(40);
    expect(document.querySelector('[data-artifact-review]')).toBeNull();
  });
});