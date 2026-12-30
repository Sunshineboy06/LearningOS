import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { androidBridge } from '../../bridge';
import { clearCompanionCapabilitiesCache } from '../../bridge/companionCapabilities';
import {
  COMPANION_AI_CHAT_PATH,
  createMobileIceRuntime,
  serializeMobileActivity,
  type MobileIceActivity
} from './mobileIceRuntime';
import MobileIceDrawerContent from './MobileIceDrawerContent.svelte';

const libApi = vi.hoisted(() => ({
  aiConfigured: vi.fn(),
  getAiSettings: vi.fn(),
  streamComplete: vi.fn(),
  getCompanionConfig: vi.fn(),
  createChatSession: vi.fn(),
  saveChatTurn: vi.fn(),
  listChatSessions: vi.fn(),
  listChatFolders: vi.fn(),
  listSpaces: vi.fn(),
  getChatSession: vi.fn(),
  listChatMessages: vi.fn(),
  deleteChatSession: vi.fn()
}));

vi.mock('../../../lib', async () => {
  const markdown = await vi.importActual<typeof import('../../../lib/markdown')>('../../../lib/markdown');
  const garble = await vi.importActual<typeof import('../../../lib/text-garble')>('../../../lib/text-garble');
  return {
    ...libApi,
    parseMarkdown: markdown.parseMarkdown,
    repairGarbledText: garble.repairGarbledText
  };
});

const SETTINGS = {
  baseUrl: 'https://api.example.com/v1',
  apiKey: 'sk-test-key',
  model: 'test-model'
};

const COMPANION = {
  serverId: 'srv-1',
  serverName: '书房电脑',
  deviceId: 'dev-1',
  deviceName: 'Android 手机',
  platform: 'android-phone',
  deviceToken: 'lo_dev_abc',
  endpoints: [{ kind: 'lan', url: 'http://192.168.1.20:5202/' }],
  activeEndpoint: { kind: 'lan', url: 'http://192.168.1.20:5202/' },
  wifiOnlyLargeFiles: true,
  clockOffsetMs: 0
} as never;

const READING_ACTIVITY: MobileIceActivity = {
  kind: 'reading',
  label: '正在阅读《高等数学》',
  articleId: 'art-1',
  articleTitle: '高等数学',
  excerpt: '极限描述变量趋近某一确定值的过程。'
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

function sseResponse(text: string): Response {
  const sse = [
    `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}`,
    '',
    'data: [DONE]',
    ''
  ].join('\n');
  return new Response(sse, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' }
  });
}

let app: ReturnType<typeof mount> | null = null;

beforeEach(() => {
  localStorage.clear();
  clearCompanionCapabilitiesCache();
  vi.spyOn(androidBridge, 'haptic').mockImplementation(() => {});
  libApi.aiConfigured.mockReset().mockReturnValue(false);
  libApi.getAiSettings.mockReset().mockReturnValue(null);
  libApi.streamComplete.mockReset();
  libApi.getCompanionConfig.mockReset().mockReturnValue(null);
  libApi.createChatSession.mockReset().mockResolvedValue({ id: 'mobile-session-default' });
  libApi.saveChatTurn.mockReset().mockResolvedValue(undefined);
  libApi.listChatSessions.mockReset().mockResolvedValue([]);
  libApi.listChatFolders.mockReset().mockResolvedValue([]);
  libApi.listSpaces.mockReset().mockResolvedValue([]);
  libApi.getChatSession.mockReset().mockResolvedValue(undefined);
  libApi.listChatMessages.mockReset().mockResolvedValue([]);
  libApi.deleteChatSession.mockReset().mockResolvedValue(undefined);
});

afterEach(async () => {
  if (app) {
    await unmount(app);
    app = null;
  }
  document.body.innerHTML = '';
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('serializeMobileActivity', () => {
  it('只保留约定字段并截断过长节选', () => {
    const serialized = serializeMobileActivity({
      kind: 'reading',
      label: ' 正在阅读《线代》 ',
      articleId: ' a2 ',
      articleTitle: ' 线代 ',
      excerpt: 'x'.repeat(7000)
    });
    expect(serialized).toMatchObject({
      kind: 'reading',
      label: '正在阅读《线代》',
      articleId: 'a2',
      articleTitle: '线代'
    });
    expect(serialized?.excerpt?.length).toBe(6000);
    expect(serializeMobileActivity({ kind: 'unknown' as never, label: '' })).toBeUndefined();
  });
});

describe('移动端活动上下文随 Ice 请求同步', () => {
  it('本机 API 直连时把当前阅读资料写入系统上下文', async () => {
    const requests: any[] = [];
    const streamComplete = vi.fn(async (_s: unknown, messages: any[], opts: any) => {
      requests.push(messages);
      opts.onDelta?.('概括结果', '概括结果');
      return '概括结果';
    });
    const rt = createMobileIceRuntime({
      deps: {
        isConfigured: () => true,
        getSettings: () => SETTINGS as never,
        streamComplete,
        getCompanionConfig: () => null,
        chatHistory: { createSession: async () => null, saveTurn: async () => {} }
      }
    });

    await rt.send('帮我概括一下这篇文章', { activity: READING_ACTIVITY });

    const system = requests[0]?.[0];
    expect(system).toMatchObject({ role: 'system' });
    expect(system.content).toContain('当前用户状态：正在阅读《高等数学》 · 资料编号：art-1');
    expect(system.content).toContain('资料节选：极限描述变量趋近某一确定值的过程。');
    expect(rt.getState().messages[1]?.content).toBe('概括结果');
  });

  it('电脑伴侣 AI 优先时把活动结构体随 /companion/ai/chat 发给电脑端读取资料', async () => {
    const bodies: any[] = [];
    const fetchImpl = vi.fn(async (input: unknown, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/v1/companion/capabilities')) {
        return jsonResponse({ ok: true, aiChat: true, desktopTasks: false });
      }
      if (url.endsWith(COMPANION_AI_CHAT_PATH)) {
        bodies.push(JSON.parse(String(init?.body ?? '{}')));
        return sseResponse('电脑端概括');
      }
      throw new Error('unexpected request ' + url);
    });
    const rt = createMobileIceRuntime({
      deps: {
        isConfigured: () => false,
        getSettings: () => null,
        streamComplete: vi.fn(async () => '不应调用'),
        getCompanionConfig: () => COMPANION,
        fetchImpl: fetchImpl as unknown as typeof fetch
      }
    });

    await rt.send('帮我概括一下这篇文章', { activity: READING_ACTIVITY });

    expect(bodies).toHaveLength(1);
    expect(bodies[0].activity).toEqual({
      kind: 'reading',
      label: '正在阅读《高等数学》',
      articleId: 'art-1',
      articleTitle: '高等数学',
      excerpt: '极限描述变量趋近某一确定值的过程。'
    });
    expect(bodies[0].messages[0].content).toContain('当前用户状态：正在阅读《高等数学》');
    expect(rt.getState().messages[1]?.content).toBe('电脑端概括');
  });

  it('委托电脑端执行时把资料编号与标题一并放进任务上下文', async () => {
    const calls: Array<{ url: string; method: string; body?: any }> = [];
    const fetchImpl = vi.fn(async (input: unknown, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ url, method, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) });
      if (url.endsWith('/api/v1/companion/capabilities')) {
        return jsonResponse({ ok: true, aiChat: false, desktopTasks: true });
      }
      if (method === 'POST' && url.endsWith('/api/v1/companion/tasks')) {
        return jsonResponse({
          id: 'task-read-1',
          prompt: '帮我生成一份期末复习讲义并导出 PDF',
          kind: 'text',
          status: 'pending',
          createdAt: 1,
          updatedAt: 1
        });
      }
      if (method === 'GET' && url.endsWith('/api/v1/companion/tasks/task-read-1')) {
        return jsonResponse({
          id: 'task-read-1',
          prompt: '帮我生成一份期末复习讲义并导出 PDF',
          kind: 'text',
          status: 'done',
          content: '讲义已生成',
          createdAt: 1,
          updatedAt: 2
        });
      }
      throw new Error('unexpected request ' + url);
    });
    const rt = createMobileIceRuntime({
      delegationPollMs: 5,
      deps: {
        isConfigured: () => false,
        getSettings: () => null,
        streamComplete: vi.fn(async () => '不应调用'),
        getCompanionConfig: () => COMPANION,
        fetchImpl: fetchImpl as unknown as typeof fetch
      }
    });

    await rt.send('帮我生成一份期末复习讲义并导出 PDF', { activity: READING_ACTIVITY });

    const createCall = calls.find(
      (call) => call.method === 'POST' && call.url.endsWith('/api/v1/companion/tasks')
    )!;
    expect(createCall.body.context).toMatchObject({
      label: '正在阅读《高等数学》',
      articleId: 'art-1',
      articleTitle: '高等数学'
    });
    expect(createCall.body.context.detail).toContain('极限描述变量趋近某一确定值的过程。');
  });

  it('Ice 抽屉展示当前阅读状态并把活动上下文随提问发送', async () => {
    const requests: any[] = [];
    libApi.aiConfigured.mockReturnValue(true);
    libApi.getAiSettings.mockReturnValue(SETTINGS);
    libApi.streamComplete.mockImplementation(async (_s: unknown, messages: any[], opts: any) => {
      requests.push(messages);
      opts.onDelta?.('已经概括好了', '已经概括好了');
      return '已经概括好了';
    });

    app = mount(MobileIceDrawerContent as never, {
      target: document.body,
      props: { activity: READING_ACTIVITY }
    });
    flushSync();
    await new Promise((resolve) => setTimeout(resolve, 0));
    flushSync();

    const chip = document.querySelector('[data-ice-activity="true"]');
    expect(chip?.textContent).toContain('正在阅读《高等数学》');
    expect(document.body.textContent).toContain('概括这篇资料的核心内容');

    const textarea = document.querySelector<HTMLTextAreaElement>('textarea')!;
    textarea.value = '帮我概括一下';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    document.querySelector<HTMLButtonElement>('.composer-send')!.click();
    flushSync();
    await vi.waitFor(() => expect(requests.length).toBeGreaterThan(0));
    flushSync();
    expect(document.querySelector('.quick-prompts')).toBeNull();

    expect(requests[0]?.[0]?.content).toContain('当前用户状态：正在阅读《高等数学》');
    expect(requests[0]?.[0]?.content).toContain('资料节选：极限描述变量趋近某一确定值的过程。');
  });
});
