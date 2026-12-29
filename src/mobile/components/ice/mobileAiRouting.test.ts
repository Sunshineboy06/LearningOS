import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { androidBridge } from '../../bridge';
import { clearCompanionCapabilitiesCache } from '../../bridge/companionCapabilities';
import {
  COMPANION_AI_CHAT_PATH,
  createMobileIceRuntime,
  NOT_CONFIGURED_AI_MESSAGE,
  type MobileIceRuntimeDeps
} from './mobileIceRuntime';
import type { CompanionClientConfig } from '../../../lib';

const SETTINGS = {
  baseUrl: 'https://api.example.com/v1',
  apiKey: 'sk-test-key',
  model: 'test-model'
};

const LAN_COMPANION = {
  serverId: 'srv-1',
  serverName: '书房电脑',
  deviceId: 'dev-1',
  deviceName: 'Android 手机',
  platform: 'android-phone',
  deviceToken: 'lo_dev_abc',
  endpoints: [{ kind: 'lan', url: 'http://192.168.1.20:5202' }],
  activeEndpoint: { kind: 'lan', url: 'http://192.168.1.20:5202' },
  wifiOnlyLargeFiles: true,
  clockOffsetMs: 0
} as unknown as CompanionClientConfig;

const P2P_COMPANION = {
  ...LAN_COMPANION,
  endpoints: [
    { kind: 'lan', url: 'http://192.168.1.20:5202' },
    { kind: 'p2p', url: 'http://127.0.0.1:5203' }
  ],
  activeEndpoint: { kind: 'p2p', url: 'http://127.0.0.1:5203' }
} as unknown as CompanionClientConfig;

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

function caps(overrides: Record<string, unknown> = {}) {
  return {
    ok: true,
    aiChat: true,
    aiLabel: '电脑端已配 AI',
    gatewayOnline: false,
    asr: false,
    pronunciation: false,
    otaBundle: false,
    desktopTasks: false,
    ...overrides
  };
}

function baseDeps(overrides: Partial<MobileIceRuntimeDeps> = {}): Partial<MobileIceRuntimeDeps> {
  return {
    isConfigured: () => true,
    getSettings: () => SETTINGS as never,
    streamComplete: vi.fn(async (_s, _m, opts: any) => {
      opts.onDelta?.('API 直连回答', 'API 直连回答');
      return 'API 直连回答';
    }),
    getCompanionConfig: () => null,
    chatHistory: { createSession: async () => null, saveTurn: async () => {} },
    ...overrides
  };
}

beforeEach(() => {
  clearCompanionCapabilitiesCache();
  vi.spyOn(androidBridge, 'haptic').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('安卓端 AI 路由：电脑伴侣 AI 优先，本机 API 兜底', () => {
  it('A1：已配对且电脑 aiChat=true 时，即使本机也配了 API 仍走电脑 AI', async () => {
    const streamComplete = vi.fn(async () => '不应调用本机 API');
    const fetchImpl = vi.fn(async (input: unknown) => {
      const url = String(input);
      if (url.endsWith('/api/v1/companion/capabilities')) return jsonResponse(caps());
      if (url.endsWith(COMPANION_AI_CHAT_PATH)) return sseResponse('电脑回答');
      throw new Error('unexpected request ' + url);
    });
    const rt = createMobileIceRuntime({
      deps: baseDeps({
        streamComplete,
        getCompanionConfig: () => LAN_COMPANION,
        fetchImpl: fetchImpl as unknown as typeof fetch
      })
    });

    await rt.send('什么是极限？');

    expect(streamComplete).not.toHaveBeenCalled();
    expect(fetchImpl.mock.calls.map((call) => String(call[0]))).toEqual([
      'http://192.168.1.20:5202/api/v1/companion/capabilities',
      `http://192.168.1.20:5202${COMPANION_AI_CHAT_PATH}`
    ]);
    expect(rt.getState().messages[1].content).toBe('电脑回答');
    expect(rt.getState().messages[1].error).toBeFalsy();
  });

  it('A2：电脑伴侣 aiChat=false 时回退本机 API 直连', async () => {
    const streamComplete = vi.fn(async (_s, _m, opts: any) => {
      opts.onDelta?.('API 直连回答', 'API 直连回答');
      return 'API 直连回答';
    });
    const fetchImpl = vi.fn(async (input: unknown) => {
      const url = String(input);
      if (url.endsWith('/api/v1/companion/capabilities')) {
        return jsonResponse(caps({ aiChat: false }));
      }
      throw new Error('unexpected request ' + url);
    });
    const rt = createMobileIceRuntime({
      deps: baseDeps({
        streamComplete,
        getCompanionConfig: () => LAN_COMPANION,
        fetchImpl: fetchImpl as unknown as typeof fetch
      })
    });

    await rt.send('什么是极限？');

    expect(streamComplete).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(rt.getState().messages[1].content).toBe('API 直连回答');
  });

  it('A3a：旧 LAN 端点失联时刷新到 P2P 跨网端点并调用电脑 AI', async () => {
    const fetchImpl = vi.fn(async (input: unknown) => {
      const url = String(input);
      if (url.startsWith('http://192.168.1.20:5202')) {
        throw new TypeError('Failed to fetch');
      }
      if (url.endsWith('/api/v1/companion/capabilities')) return jsonResponse(caps());
      if (url.endsWith(COMPANION_AI_CHAT_PATH)) return sseResponse('跨网电脑回答');
      throw new Error('unexpected request ' + url);
    });
    const refresh = vi.fn(async () => P2P_COMPANION);
    const streamComplete = vi.fn(async () => 'API 兜底');
    const rt = createMobileIceRuntime({
      deps: baseDeps({
        // 只配电脑伴侣也能经刷新走通跨网
        isConfigured: () => false,
        getSettings: () => null,
        streamComplete,
        getCompanionConfig: () => LAN_COMPANION,
        refreshCompanionConfig: refresh,
        fetchImpl: fetchImpl as unknown as typeof fetch
      })
    });

    await rt.send('什么是极限？');

    expect(refresh).toHaveBeenCalledWith({ force: true });
    expect(streamComplete).not.toHaveBeenCalled();
    const urls = fetchImpl.mock.calls.map((call) => String(call[0]));
    expect(urls).toContain('http://192.168.1.20:5202/api/v1/companion/capabilities');
    expect(urls).toContain('http://127.0.0.1:5203/api/v1/companion/capabilities');
    expect(urls).toContain(`http://127.0.0.1:5203${COMPANION_AI_CHAT_PATH}`);
    expect(rt.getState().messages[1].content).toBe('跨网电脑回答');
    expect(rt.getState().messages[1].needsSetup).toBeFalsy();
  });

  it('A3b：电脑 AI 在首字前失败时刷新重试到新端点，不回落 API', async () => {
    const fetchImpl = vi.fn(async (input: unknown, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/v1/companion/capabilities')) return jsonResponse(caps());
      if (url.endsWith(COMPANION_AI_CHAT_PATH)) {
        if (url.startsWith('http://192.168.1.20:5202')) {
          return jsonResponse({ error: { message: '连接中断' } }, 502);
        }
        return init?.method === 'POST' ? sseResponse('重试成功') : jsonResponse({});
      }
      throw new Error('unexpected request ' + url);
    });
    const refresh = vi.fn(async () => P2P_COMPANION);
    const streamComplete = vi.fn(async () => '不应回落 API');
    const rt = createMobileIceRuntime({
      deps: baseDeps({
        streamComplete,
        getCompanionConfig: () => LAN_COMPANION,
        refreshCompanionConfig: refresh,
        fetchImpl: fetchImpl as unknown as typeof fetch
      })
    });

    await rt.send('什么是极限？');

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(streamComplete).not.toHaveBeenCalled();
    const chatUrls = fetchImpl.mock.calls
      .map((call) => String(call[0]))
      .filter((url) => url.endsWith(COMPANION_AI_CHAT_PATH));
    expect(chatUrls).toEqual([
      `http://192.168.1.20:5202${COMPANION_AI_CHAT_PATH}`,
      `http://127.0.0.1:5203${COMPANION_AI_CHAT_PATH}`
    ]);
    expect(rt.getState().messages[1].content).toBe('重试成功');
  });

  it('A4：电脑 AI 重试仍失败时自动降级本机 API 并成功回复', async () => {
    const fetchImpl = vi.fn(async (input: unknown) => {
      const url = String(input);
      if (url.endsWith('/api/v1/companion/capabilities')) return jsonResponse(caps());
      if (url.endsWith(COMPANION_AI_CHAT_PATH)) {
        return jsonResponse({ error: { message: '电脑端 AI 暂不可用' } }, 503);
      }
      throw new Error('unexpected request ' + url);
    });
    const refresh = vi.fn(async () => P2P_COMPANION);
    const streamComplete = vi.fn(async (_s, _m, opts: any) => {
      opts.onDelta?.('API 兜底回答', 'API 兜底回答');
      return 'API 兜底回答';
    });
    const rt = createMobileIceRuntime({
      deps: baseDeps({
        streamComplete,
        getCompanionConfig: () => LAN_COMPANION,
        refreshCompanionConfig: refresh,
        fetchImpl: fetchImpl as unknown as typeof fetch
      })
    });

    await rt.send('什么是极限？');

    expect(refresh).toHaveBeenCalledTimes(1);
    expect(streamComplete).toHaveBeenCalledTimes(1);
    expect(rt.getState().messages[1].content).toBe('API 兜底回答');
    expect(rt.getState().messages[1].error).toBeFalsy();
  });

  it('A6：未配对电脑伴侣时直接走本机 API', async () => {
    const streamComplete = vi.fn(async (_s, _m, opts: any) => {
      opts.onDelta?.('本机回答', '本机回答');
      return '本机回答';
    });
    const fetchImpl = vi.fn();
    const rt = createMobileIceRuntime({
      deps: baseDeps({
        streamComplete,
        getCompanionConfig: () => null,
        fetchImpl: fetchImpl as unknown as typeof fetch
      })
    });

    await rt.send('你好');

    expect(streamComplete).toHaveBeenCalledTimes(1);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(rt.getState().messages[1].content).toBe('本机回答');
  });

  it('A5：电脑 AI 失败且本机无 API 时给出双引导，不假装已配置', async () => {
    const fetchImpl = vi.fn(async (input: unknown) => {
      const url = String(input);
      if (url.endsWith('/api/v1/companion/capabilities')) return jsonResponse(caps());
      if (url.endsWith(COMPANION_AI_CHAT_PATH)) throw new TypeError('Failed to fetch');
      throw new Error('unexpected request ' + url);
    });
    const onSetupRequired = vi.fn();
    const rt = createMobileIceRuntime({
      deps: baseDeps({
        isConfigured: () => false,
        getSettings: () => null,
        streamComplete: vi.fn(),
        getCompanionConfig: () => LAN_COMPANION,
        fetchImpl: fetchImpl as unknown as typeof fetch
      }),
      onSetupRequired
    });

    await rt.send('你好');

    const state = rt.getState();
    expect(state.messages[1].needsSetup).toBe(true);
    expect(state.messages[1].content).toBe(NOT_CONFIGURED_AI_MESSAGE);
    expect(onSetupRequired).toHaveBeenCalledTimes(1);
  });
});
