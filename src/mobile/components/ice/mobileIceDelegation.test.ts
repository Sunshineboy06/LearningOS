import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { androidBridge } from '../../bridge';
import { clearCompanionCapabilitiesCache } from '../../bridge/companionCapabilities';
import { createMobileIceRuntime } from './mobileIceRuntime';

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

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

async function flushMicrotasks(times = 10) {
  for (let i = 0; i < times; i += 1) await Promise.resolve();
}

beforeEach(() => {
  clearCompanionCapabilitiesCache();
  vi.spyOn(androidBridge, 'haptic').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('mobile Ice delegation to desktop', () => {
  it('delegates text-generation work and shows the desktop result even without a local AI key', async () => {
    const calls: Array<{ url: string; method: string; body?: any }> = [];
    let polls = 0;
    const fetchImpl = vi.fn(async (input: unknown, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ url, method, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) });
      if (url.endsWith('/api/v1/companion/capabilities')) {
        return jsonResponse({ ok: true, aiChat: false, gatewayOnline: false, asr: false, pronunciation: false, otaBundle: false, desktopTasks: true });
      }
      if (method === 'POST' && url.endsWith('/api/v1/companion/tasks')) {
        return jsonResponse({
          id: 'task-12345678',
          prompt: '帮我生成一份期末复习讲义并导出 PDF',
          kind: 'text',
          status: 'pending',
          createdAt: 1,
          updatedAt: 1
        });
      }
      if (method === 'GET' && url.endsWith('/api/v1/companion/tasks/task-12345678')) {
        polls += 1;
        if (polls === 1) {
          return jsonResponse({
            id: 'task-12345678',
            prompt: '帮我生成一份期末复习讲义并导出 PDF',
            kind: 'text',
            status: 'running',
            progress: '正在读取课程资料…',
            content: '讲义初稿',
            createdAt: 1,
            updatedAt: 2
          });
        }
        return jsonResponse({
          id: 'task-12345678',
          prompt: '帮我生成一份期末复习讲义并导出 PDF',
          kind: 'text',
          status: 'done',
          progress: '已完成',
          content: '期末复习讲义（完整版）',
          sessionId: 'sess-1',
          createdAt: 1,
          updatedAt: 3
        });
      }
      throw new Error('unexpected request ' + url);
    });
    const streamComplete = vi.fn(async () => '不应调用本地 AI');
    const seen: { state?: { messages: { content: string }[] } } = {};
    const rt = createMobileIceRuntime({
      delegationPollMs: 5,
      onStateChange: (state) => {
        seen.state = state;
      },
      deps: {
        isConfigured: () => false,
        getSettings: () => null,
        streamComplete,
        getCompanionConfig: () => COMPANION,
        fetchImpl: fetchImpl as unknown as typeof fetch
      }
    });

    await rt.send('帮我生成一份期末复习讲义并导出 PDF', { contextLabel: '高等数学' });

    expect(streamComplete).not.toHaveBeenCalled();
    const state = rt.getState();
    expect(state.busy).toBe(false);
    expect(state.messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(state.messages[1].content).toBe('期末复习讲义（完整版）');
    expect(state.messages[1].toolNote).toBe('电脑端已完成，结果已同步回手机');
    expect(state.messages[1].streaming).toBeFalsy();
    const createCall = calls.find((call) => call.method === 'POST' && call.url.endsWith('/api/v1/companion/tasks'))!;
    expect(createCall.body).toMatchObject({
      prompt: '帮我生成一份期末复习讲义并导出 PDF',
      kind: 'text',
      context: { label: '高等数学' }
    });
    expect(seen.state?.messages[1].content).toBe('期末复习讲义（完整版）');
  });

  it('delegates inside the open session and adopts the desktop session id when starting fresh', async () => {
    const calls: Array<{ url: string; method?: string; body?: any }> = [];
    const fetchImpl = vi.fn(async (input: unknown, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ url, method, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) });
      if (url.endsWith('/api/v1/companion/capabilities')) {
        return jsonResponse({ ok: true, aiChat: false, desktopTasks: true });
      }
      if (method === 'POST' && url.endsWith('/api/v1/companion/tasks')) {
        return jsonResponse({
          id: 'task-session-1',
          prompt: '生成复习讲义',
          kind: 'text',
          status: 'pending',
          createdAt: 1,
          updatedAt: 1
        });
      }
      if (method === 'GET' && url.endsWith('/api/v1/companion/tasks/task-session-1')) {
        return jsonResponse({
          id: 'task-session-1',
          prompt: '生成复习讲义',
          kind: 'text',
          status: 'done',
          content: '讲义已生成',
          sessionId: 'sess-from-desktop',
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
        streamComplete: vi.fn(async () => '不应调用本地 AI'),
        getCompanionConfig: () => COMPANION,
        fetchImpl: fetchImpl as unknown as typeof fetch
      }
    });

    rt.openSession('sess-existing', [{ id: 'h1', role: 'user', content: '之前的消息' }]);
    await rt.send('生成复习讲义');
    const firstCreate = calls.find((call) => call.method === 'POST' && call.url.endsWith('/api/v1/companion/tasks'))!;
    expect(firstCreate.body.sessionId).toBe('sess-existing');
    expect(rt.getState().sessionId).toBe('sess-from-desktop');

    rt.startNewSession();
    calls.length = 0;
    await rt.send('生成复习讲义');
    const secondCreate = calls.find((call) => call.method === 'POST' && call.url.endsWith('/api/v1/companion/tasks'))!;
    expect(secondCreate.body.sessionId).toBeUndefined();
    expect(rt.getState().sessionId).toBe('sess-from-desktop');
  });

  it('keeps ordinary Q&A on the phone and persists the completed turn as a mobile session', async () => {
    const createSession = vi.fn(async () => 'mobile-session-1');
    const saveTurn = vi.fn(async () => {});
    const streamComplete = vi.fn(async (_settings: unknown, _messages: unknown, opts: any) => {
      opts.onDelta?.('极限描述趋近的过程。', '极限描述趋近的过程。');
      return '极限描述趋近的过程。';
    });
    const rt = createMobileIceRuntime({
      deps: {
        isConfigured: () => true,
        getSettings: () => SETTINGS as never,
        streamComplete: streamComplete as never,
        getCompanionConfig: () => null,
        chatHistory: { createSession, saveTurn }
      }
    });

    await rt.send('什么是极限？');
    expect(streamComplete).toHaveBeenCalledTimes(1);
    expect(rt.getState().messages[1]).toMatchObject({
      content: '极限描述趋近的过程。',
      streaming: false
    });
    await vi.waitFor(() =>
      expect(saveTurn).toHaveBeenCalledWith({
        sessionId: 'mobile-session-1',
        userContent: '什么是极限？',
        assistantContent: '极限描述趋近的过程。'
      })
    );
    expect(createSession).toHaveBeenCalledWith('什么是极限？');

    await rt.send('再举个例子');
    await vi.waitFor(() => expect(saveTurn).toHaveBeenCalledTimes(2));
    expect(createSession).toHaveBeenCalledTimes(1);
  });

  it('falls back to direct AI when the task channel rejects the submission', async () => {
    const fetchImpl = vi.fn(async (input: unknown, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/v1/companion/capabilities')) {
        return jsonResponse({ ok: true, aiChat: true, desktopTasks: true });
      }
      if ((init?.method ?? 'GET') === 'POST' && url.endsWith('/api/v1/companion/tasks')) {
        return jsonResponse({ error: { code: 'COMPANION_DISABLED', message: '电脑端尚未开启局域网伴侣' } }, 403);
      }
      throw new Error('unexpected request ' + url);
    });
    const streamComplete = vi.fn(async (_settings: unknown, _messages: unknown, opts: any) => {
      opts.onDelta?.('直连回答', '直连回答');
      return '直连回答';
    });
    const rt = createMobileIceRuntime({
      deps: {
        isConfigured: () => true,
        getSettings: () => SETTINGS as never,
        streamComplete: streamComplete as never,
        getCompanionConfig: () => COMPANION,
        fetchImpl: fetchImpl as unknown as typeof fetch,
        chatHistory: { createSession: async () => null, saveTurn: async () => {} }
      }
    });

    await rt.send('帮我生成一份复习讲义');
    await flushMicrotasks();
    expect(streamComplete).toHaveBeenCalledTimes(1);
    expect(rt.getState().messages[1].content).toBe('直连回答');
    expect(rt.getState().messages[1].error).toBeFalsy();
  });
});
