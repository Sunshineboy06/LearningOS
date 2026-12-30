import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { androidBridge, type HapticPattern, type IceOrbMood } from '../../bridge';
import {
  buildCompanionAiChatRequest,
  buildCompanionAiForwardRequest,
  COMPANION_AI_CHAT_PATH,
  COMPANION_AI_FORWARD_PATH,
  createMobileIceRuntime,
  formatAiError,
  NOT_CONFIGURED_AI_MESSAGE,
  shouldFallbackToCompanion,
  streamViaCompanion,
  streamViaCompanionAiChat,
  type MobileIceRuntimeDeps
} from './mobileIceRuntime';
import { clearCompanionCapabilitiesCache } from '../../bridge/companionCapabilities';
import { groupChatHistory as actualGroupChatHistory } from '../../../lib/chat-history';
import MobileIceDrawerContent from './MobileIceDrawerContent.svelte';
import { MOBILE_CHAT_SESSION_STORAGE_KEY } from './mobileChatHistory';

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
  deleteChatSession: vi.fn(),
  groupChatHistory: vi.fn()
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

function resetLibApi() {
  libApi.aiConfigured.mockReset();
  libApi.getAiSettings.mockReset();
  libApi.streamComplete.mockReset();
  libApi.getCompanionConfig.mockReset();
  libApi.getCompanionConfig.mockReturnValue(null);
  libApi.createChatSession.mockReset().mockResolvedValue({ id: 'mobile-session-default' });
  libApi.saveChatTurn.mockReset().mockResolvedValue(undefined);
  libApi.listChatSessions.mockReset().mockResolvedValue([]);
  libApi.listChatFolders.mockReset().mockResolvedValue([]);
  libApi.listSpaces.mockReset().mockResolvedValue([]);
  libApi.getChatSession.mockReset().mockResolvedValue(undefined);
  libApi.listChatMessages.mockReset().mockResolvedValue([]);
  libApi.deleteChatSession.mockReset().mockResolvedValue(undefined);
  libApi.groupChatHistory
    .mockReset()
    .mockImplementation((sessions: any, options: any) => actualGroupChatHistory(sessions, options));
}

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
  wifiOnlyLargeFiles: true,
  clockOffsetMs: 0
} as never;

function hapticPatterns(spy: ReturnType<typeof vi.spyOn>): HapticPattern[] {
  return spy.mock.calls.map((call) => call[0] as HapticPattern);
}

async function flushMicrotasks(times = 8) {
  for (let i = 0; i < times; i += 1) await Promise.resolve();
}

async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 0));
  flushSync();
  await flushMicrotasks();
  flushSync();
}

describe('createMobileIceRuntime', () => {
  let hapticSpy: ReturnType<typeof vi.spyOn>;
  let moods: IceOrbMood[];

  beforeEach(() => {
    resetLibApi();
    localStorage.clear();
    clearCompanionCapabilitiesCache();
    hapticSpy = vi.spyOn(androidBridge, 'haptic').mockImplementation(() => {});
    moods = [];
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function baseDeps(overrides: Partial<MobileIceRuntimeDeps> = {}): Partial<MobileIceRuntimeDeps> {
    return {
      isConfigured: () => true,
      getSettings: () => SETTINGS,
      streamComplete: vi.fn(async (_s, _m, opts) => {
        opts.onDelta?.('好的', '好的');
        return '好的';
      }),
      getCompanionConfig: () => null,
      ...overrides
    };
  }

  it('未配置 AI 接口时给出直达设置的引导气泡，不进入思考态也不触发起流震动', async () => {
    const streamComplete = vi.fn();
    const onSetupRequired = vi.fn();
    const rt = createMobileIceRuntime({
      deps: baseDeps({
        isConfigured: () => false,
        getSettings: () => null,
        streamComplete
      }),
      onSetupRequired
    });

    await rt.send('帮我解释极限');

    const state = rt.getState();
    expect(streamComplete).not.toHaveBeenCalled();
    expect(state.busy).toBe(false);
    expect(state.thinking).toBe(false);
    expect(state.messages).toHaveLength(2);
    expect(state.messages[0]).toMatchObject({ role: 'user', content: '帮我解释极限' });
    expect(state.messages[1].role).toBe('assistant');
    expect(state.messages[1].needsSetup).toBe(true);
    expect(state.messages[1].content).toBe(NOT_CONFIGURED_AI_MESSAGE);
    expect(state.messages[1].content).toContain('设置');
    expect(state.messages[1].streaming).toBeFalsy();
    expect(onSetupRequired).toHaveBeenCalledTimes(1);
    expect(hapticSpy).not.toHaveBeenCalled();
    expect(moods).toEqual([]);
  });

  it('配置了 AI 但缺少设置对象时同样给出设置引导，不假装思考', async () => {
    const rt = createMobileIceRuntime({
      deps: baseDeps({ isConfigured: () => true, getSettings: () => null })
    });
    await rt.send('你好');
    const state = rt.getState();
    expect(state.messages[1].needsSetup).toBe(true);
    expect(state.thinking).toBe(false);
    expect(moods).toEqual([]);
  });

  it('流式 token 驱动 streamHaptics 全周期：首字破冰 → 95ms 节流脉搏 → 工具完成 → 结束落定', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(10_000);

    let captured: any;
    let resolveStream!: (value: string) => void;
    const streamComplete = vi.fn((_s: any, _m: any, opts: any) => {
      captured = opts;
      return new Promise<string>((resolve) => {
        resolveStream = resolve;
      });
    });
    const rt = createMobileIceRuntime({
      deps: baseDeps({ streamComplete }),
      tools: [{ type: 'function', function: { name: 'demo' } }],
      onMoodChange: (mood) => moods.push(mood)
    });

    const pending = rt.send('什么是极限？');
    await flushMicrotasks();

    expect(streamComplete).toHaveBeenCalledTimes(1);
    expect(rt.getState().busy).toBe(true);
    expect(rt.getState().thinking).toBe(true);
    expect(rt.getState().messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(rt.getState().messages[1].streaming).toBe(true);
    expect(moods).toEqual(['think']);
    expect(hapticSpy).not.toHaveBeenCalled();

    captured.onDelta('极');
    expect(hapticPatterns(hapticSpy)).toEqual(['streamFirstToken']);
    expect(moods).toEqual(['think', 'talk']);
    expect(rt.getState().thinking).toBe(false);
    expect(rt.getState().messages[1].content).toBe('极');

    captured.onDelta('限');
    expect(hapticPatterns(hapticSpy)).toEqual(['streamFirstToken']);

    captured.onToolDelta([{ id: 'call_1' }]);
    expect(hapticPatterns(hapticSpy)).toEqual(['streamFirstToken', 'toolDone']);
    expect(moods[moods.length - 1]).toBe('nod');
    expect(rt.getState().messages[1].toolNote).toContain('工具');
    vi.advanceTimersByTime(220);
    expect(moods[moods.length - 1]).toBe('talk');

    vi.advanceTimersByTime(95);
    captured.onDelta('！');
    expect(hapticPatterns(hapticSpy)).toEqual(['streamFirstToken', 'toolDone', 'streamPulse']);

    resolveStream('极限！');
    await pending;
    expect(hapticPatterns(hapticSpy)).toEqual([
      'streamFirstToken',
      'toolDone',
      'streamPulse',
      'streamDone'
    ]);
    const doneState = rt.getState();
    expect(doneState.busy).toBe(false);
    expect(doneState.thinking).toBe(false);
    expect(doneState.messages[1].streaming).toBe(false);
    expect(doneState.messages[1].content).toBe('极限！');
    expect(moods[moods.length - 1]).toBe('jump');
    vi.advanceTimersByTime(320);
    expect(moods[moods.length - 1]).toBe('idle');
    rt.dispose();
  });

  it('多轮对话携带历史与页面上下文，且失败气泡会被排除', async () => {
    const requests: any[] = [];
    const streamComplete = vi.fn(async (_s: any, messages: any[], opts: any) => {
      requests.push(messages);
      opts.onDelta?.('答', '答');
      return '答';
    });
    const rt = createMobileIceRuntime({ deps: baseDeps({ streamComplete }) });

    await rt.send('问题一');
    await rt.send('问题二', { contextLabel: '高等数学', contextDetail: '第 2 讲 函数极限' });

    expect(requests[0]).toEqual([{ role: 'user', content: '问题一' }]);
    expect(requests[1]).toEqual([
      {
        role: 'system',
        content: expect.stringContaining('当前页面上下文：高等数学 · 第 2 讲 函数极限')
      },
      { role: 'user', content: '问题一' },
      { role: 'assistant', content: '答' },
      { role: 'user', content: '问题二' }
    ]);
  });

  it('AI 出错时展示错误气泡并触发 error 触觉，回到 idle', async () => {
    const error = Object.assign(new Error('无法连接 AI 服务，请检查网络后重试'), {
      code: 'network'
    });
    const streamComplete = vi.fn(async () => {
      throw error;
    });
    const rt = createMobileIceRuntime({
      deps: baseDeps({ streamComplete }),
      onMoodChange: (mood) => moods.push(mood)
    });

    await rt.send('你好');

    const state = rt.getState();
    expect(state.busy).toBe(false);
    expect(state.thinking).toBe(false);
    expect(state.messages[1].error).toBe(true);
    expect(state.messages[1].streaming).toBe(false);
    expect(state.messages[1].content).toContain('无法连接 AI 服务');
    expect(hapticPatterns(hapticSpy)).toContain('error');
    expect(moods[moods.length - 1]).toBe('idle');
  });

  it('直连网络/CORS 失败且已配对电脑伴侣时，自动改走伴侣转发网关并流式回复', async () => {
    const directError = Object.assign(new Error('浏览器无法访问 AI 服务'), { code: 'cors' });
    const streamComplete = vi.fn(async () => {
      throw directError;
    });
    const sse = [
      'data: {"choices":[{"delta":{"content":"你"}}]}',
      '',
      'data: {"choices":[{"delta":{"content":"好"}}]}',
      '',
      'data: [DONE]',
      ''
    ].join('\n');
    const fetchImpl = vi.fn(async (input: unknown) => {
      const url = String(input);
      if (url.endsWith('/api/v1/companion/capabilities')) {
        return new Response(JSON.stringify({ ok: true, aiChat: false }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      return new Response(sse, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' }
      });
    });
    const rt = createMobileIceRuntime({
      deps: baseDeps({
        streamComplete,
        getCompanionConfig: () => COMPANION,
        fetchImpl: fetchImpl as unknown as typeof fetch
      }),
      onMoodChange: (mood) => moods.push(mood)
    });

    await rt.send('打个招呼');

    expect(streamComplete).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const forwardCall = fetchImpl.mock.calls.find((call) =>
      String(call[0]).endsWith(COMPANION_AI_FORWARD_PATH)
    );
    expect(forwardCall).toBeTruthy();
    const [url, init] = forwardCall as unknown as [string, RequestInit];
    expect(url).toBe(`http://192.168.1.20:5202${COMPANION_AI_FORWARD_PATH}`);
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer lo_dev_abc');
    expect(headers['X-LO-Device-Id']).toBe('dev-1');
    expect(headers['X-AI-Target']).toBe('https://api.example.com/v1/chat/completions');
    expect(headers['X-AI-Authorization']).toBe('Bearer sk-test-key');

    const state = rt.getState();
    expect(state.messages[1].content).toBe('你好');
    expect(state.messages[1].error).toBeFalsy();
    expect(hapticPatterns(hapticSpy)).toEqual(['streamFirstToken', 'streamDone']);
  });

  it('直连业务错误（非网络错误）不会盲目改走伴侣转发', async () => {
    const httpError = Object.assign(new Error('API 密钥无效或没有权限，请到设置里检查'), {
      code: 'http',
      status: 401
    });
    const streamComplete = vi.fn(async () => {
      throw httpError;
    });
    const fetchImpl = vi.fn(
      async (_input: unknown) =>
        new Response(JSON.stringify({ ok: true, aiChat: false }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
    );
    const rt = createMobileIceRuntime({
      deps: baseDeps({
        streamComplete,
        getCompanionConfig: () => COMPANION,
        fetchImpl: fetchImpl as unknown as typeof fetch
      })
    });
    await rt.send('你好');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(String(fetchImpl.mock.calls[0][0])).toContain('/api/v1/companion/capabilities');
    expect(
      fetchImpl.mock.calls.some((call) => String(call[0]).endsWith(COMPANION_AI_FORWARD_PATH))
    ).toBe(false);
    expect(rt.getState().messages[1].error).toBe(true);
  });

  it('本机未填 Key 且连上电脑伴侣：自动探测 capabilities 并走 /companion/ai/chat 流式回复', async () => {
    const sse = [
      'data: {"choices":[{"delta":{"content":"你"}}]}',
      '',
      'data: {"choices":[{"delta":{"content":"好"}}]}',
      '',
      'data: [DONE]',
      ''
    ].join('\n');
    const fetchImpl = vi.fn(async (input: unknown) => {
      const url = String(input);
      if (url.endsWith('/api/v1/companion/capabilities')) {
        return new Response(
          JSON.stringify({
            ok: true,
            aiChat: true,
            aiLabel: '电脑端已配 AI / 本地网关',
            gatewayOnline: true,
            asr: true,
            pronunciation: true,
            otaBundle: true
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(sse, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' }
      });
    });
    const streamComplete = vi.fn();
    const rt = createMobileIceRuntime({
      deps: baseDeps({
        isConfigured: () => false,
        getSettings: () => null,
        streamComplete,
        getCompanionConfig: () => COMPANION,
        fetchImpl: fetchImpl as unknown as typeof fetch
      }),
      onMoodChange: (mood) => moods.push(mood)
    });

    await rt.send('打个招呼');

    expect(streamComplete).not.toHaveBeenCalled();
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const [capsUrl, capsInit] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(capsUrl).toBe('http://192.168.1.20:5202/api/v1/companion/capabilities');
    expect((capsInit.headers as Record<string, string>).Authorization).toBe('Bearer lo_dev_abc');

    const [chatUrl, chatInit] = fetchImpl.mock.calls[1] as unknown as [string, RequestInit];
    expect(chatUrl).toBe(`http://192.168.1.20:5202${COMPANION_AI_CHAT_PATH}`);
    expect(chatInit.method).toBe('POST');
    const chatHeaders = chatInit.headers as Record<string, string>;
    expect(chatHeaders.Authorization).toBe('Bearer lo_dev_abc');
    expect(chatHeaders['X-LO-Device-Id']).toBe('dev-1');
    expect(chatHeaders['X-AI-Authorization']).toBeUndefined();
    const body = JSON.parse(String(chatInit.body));
    expect(body).toMatchObject({ stream: true });
    expect(body.messages).toEqual([{ role: 'user', content: '打个招呼' }]);

    const state = rt.getState();
    expect(state.busy).toBe(false);
    expect(state.thinking).toBe(false);
    expect(state.messages[1].content).toBe('你好');
    expect(state.messages[1].error).toBeFalsy();
    expect(state.messages[1].needsSetup).toBeFalsy();
    expect(hapticPatterns(hapticSpy)).toEqual(['streamFirstToken', 'streamDone']);
    expect(moods).toContain('think');
    expect(moods[moods.length - 1]).toBe('jump');
  });

  it('旧版电脑伴侣拒绝 activity 字段时去掉上下文自动重试', async () => {
    const sse = ['data: {"choices":[{"delta":{"content":"你好"}}]}', '', 'data: [DONE]', ''].join(
      '\n'
    );
    const fetchImpl = vi.fn(async (input: unknown, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/v1/companion/capabilities')) {
        return new Response(JSON.stringify({ ok: true, aiChat: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      const body = JSON.parse(String(init?.body ?? '{}'));
      if (body.activity) {
        return new Response(
          JSON.stringify({ error: { code: 'INPUT', message: '对话仅支持消息、模型及生成参数' } }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(sse, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' }
      });
    });
    const rt = createMobileIceRuntime({
      deps: baseDeps({
        isConfigured: () => false,
        getSettings: () => null,
        streamComplete: vi.fn(),
        getCompanionConfig: () => COMPANION,
        fetchImpl: fetchImpl as unknown as typeof fetch
      })
    });

    await rt.send('解释这一段', {
      activity: { kind: 'reading', label: '正在阅读《A》', articleTitle: 'A' }
    });

    expect(fetchImpl).toHaveBeenCalledTimes(3);
    const bodies = fetchImpl.mock.calls.slice(1).map(([, init]) => JSON.parse(String((init as RequestInit).body)));
    expect(bodies[0].activity).toBeTruthy();
    expect(bodies[1].activity).toBeUndefined();
    const state = rt.getState();
    expect(state.messages[1].content).toBe('你好');
    expect(state.messages[1].needsSetup).toBeFalsy();
  });

  it('本机未填 Key 且电脑端未配 AI：不发起对话请求，给出连接伴侣/前往设置双引导', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ ok: true, aiChat: false }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
    );
    const onSetupRequired = vi.fn();
    const rt = createMobileIceRuntime({
      deps: baseDeps({
        isConfigured: () => false,
        getSettings: () => null,
        streamComplete: vi.fn(),
        getCompanionConfig: () => COMPANION,
        fetchImpl: fetchImpl as unknown as typeof fetch
      }),
      onSetupRequired
    });

    await rt.send('你好');

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const state = rt.getState();
    expect(state.busy).toBe(false);
    expect(state.thinking).toBe(false);
    expect(state.messages[1].needsSetup).toBe(true);
    expect(state.messages[1].content).toBe(NOT_CONFIGURED_AI_MESSAGE);
    expect(state.messages[1].content).toContain('电脑伴侣');
    expect(state.messages[1].content).toContain('设置');
    expect(onSetupRequired).toHaveBeenCalledTimes(1);
    expect(hapticSpy).not.toHaveBeenCalled();
  });

  it('未填 Key 且伴侣 AI 请求在首字前失败时回到双引导，不假装已配置', async () => {
    const fetchImpl = vi.fn(async (input: unknown) => {
      if (String(input).includes('/api/v1/companion/capabilities')) {
        return new Response(JSON.stringify({ ok: true, aiChat: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      }
      throw new TypeError('Failed to fetch');
    });
    const onSetupRequired = vi.fn();
    const rt = createMobileIceRuntime({
      deps: baseDeps({
        isConfigured: () => false,
        getSettings: () => null,
        streamComplete: vi.fn(),
        getCompanionConfig: () => COMPANION,
        fetchImpl: fetchImpl as unknown as typeof fetch
      }),
      onSetupRequired
    });

    await rt.send('你好');

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const state = rt.getState();
    expect(state.busy).toBe(false);
    expect(state.messages[1].streaming).toBe(false);
    expect(state.messages[1].needsSetup).toBe(true);
    expect(state.messages[1].content).toBe(NOT_CONFIGURED_AI_MESSAGE);
    expect(onSetupRequired).toHaveBeenCalledTimes(1);
    expect(hapticPatterns(hapticSpy)).toContain('error');
  });

  it('buildCompanionAiChatRequest / streamViaCompanionAiChat 无需本机 Key 即可组装伴侣 AI 请求', async () => {
    expect(buildCompanionAiChatRequest(null, [])).toBeNull();
    expect(
      buildCompanionAiChatRequest({ ...(COMPANION as any), deviceToken: '' }, [])
    ).toBeNull();
    expect(
      buildCompanionAiChatRequest({ ...(COMPANION as any), endpoints: [] }, [])
    ).toBeNull();

    const req = buildCompanionAiChatRequest(
      COMPANION,
      [{ role: 'user', content: 'hi' }],
      { temperature: 0.4, maxTokens: 512 }
    );
    expect(req).not.toBeNull();
    expect(req!.url).toBe(`http://192.168.1.20:5202${COMPANION_AI_CHAT_PATH}`);
    const headers = req!.init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer lo_dev_abc');
    expect(headers['X-LO-Device-Id']).toBe('dev-1');
    expect(headers['X-AI-Authorization']).toBeUndefined();
    expect(JSON.parse(String(req!.init.body))).toEqual({
      messages: [{ role: 'user', content: 'hi' }],
      stream: true,
      temperature: 0.4,
      maxTokens: 512
    });

    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ choices: [{ message: { content: '完整回复' } }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
    );
    const text = await streamViaCompanionAiChat(
      COMPANION,
      [{ role: 'user', content: 'hi' }],
      { onDelta: () => {} },
      fetchImpl as unknown as typeof fetch
    );
    expect(text).toBe('完整回复');
  });

  it('stop() 中止流式生成，释放 AbortSignal 并保持已输出内容', async () => {
    let captured: any;
    const streamComplete = vi.fn((_s: any, _m: any, opts: any) => {
      captured = opts;
      return new Promise<string>(() => {});
    });
    const rt = createMobileIceRuntime({
      deps: baseDeps({ streamComplete }),
      onMoodChange: (mood) => moods.push(mood)
    });

    const pending = rt.send('长回答');
    await flushMicrotasks();
    captured.onDelta('部分');
    const beforeStop = hapticSpy.mock.calls.length;

    rt.stop();
    const state = rt.getState();
    expect(captured.signal.aborted).toBe(true);
    expect(state.busy).toBe(false);
    expect(state.thinking).toBe(false);
    expect(state.messages[1].streaming).toBe(false);
    expect(state.messages[1].content).toBe('部分');
    expect(hapticPatterns(hapticSpy).slice(beforeStop)).toEqual(['error']);
    expect(moods[moods.length - 1]).toBe('idle');

    rt.stop();
    expect(hapticPatterns(hapticSpy).slice(beforeStop)).toEqual(['error']);
    void pending;
  });

  it('首个 token 之前中止也给出明确的已停止提示', async () => {
    const streamComplete = vi.fn(() => new Promise<string>(() => {}));
    const rt = createMobileIceRuntime({ deps: baseDeps({ streamComplete }) });
    const pending = rt.send('长回答');
    await flushMicrotasks();
    rt.stop();
    expect(rt.getState().messages[1].content).toBe('已停止生成');
    expect(rt.getState().messages[1].streaming).toBe(false);
    void pending;
  });

  it('notifyToolDone 标记工具提示并触发 toolDone 触觉', async () => {
    const streamComplete = vi.fn(() => new Promise<string>(() => {}));
    const rt = createMobileIceRuntime({ deps: baseDeps({ streamComplete }) });
    const pending = rt.send('调用工具');
    await flushMicrotasks();
    rt.notifyToolDone('已保存笔记');
    expect(rt.getState().messages[1].toolNote).toBe('已保存笔记');
    expect(hapticPatterns(hapticSpy)).toContain('toolDone');
    rt.stop();
    void pending;
  });

  describe('伴侣转发请求与 SSE 解析', () => {
    it('构建转发请求：使用已配对设备令牌与 X-AI-Target，缺少配对信息时返回 null', () => {
      expect(buildCompanionAiForwardRequest(null, SETTINGS, [])).toBeNull();
      expect(
        buildCompanionAiForwardRequest({ ...(COMPANION as any), deviceToken: '' }, SETTINGS, [])
      ).toBeNull();
      expect(
        buildCompanionAiForwardRequest({ ...(COMPANION as any), endpoints: [] }, SETTINGS, [])
      ).toBeNull();

      const req = buildCompanionAiForwardRequest(COMPANION, SETTINGS, [
        { role: 'user', content: 'hi' }
      ]);
      expect(req).not.toBeNull();
      expect(req!.url).toBe(`http://192.168.1.20:5202${COMPANION_AI_FORWARD_PATH}`);
      expect(req!.init.method).toBe('POST');
      const body = JSON.parse(String(req!.init.body));
      expect(body).toMatchObject({ model: 'test-model', stream: true });
      expect(body.messages).toEqual([{ role: 'user', content: 'hi' }]);
    });

    it('伴侣返回非 2xx 时透传可读中文错误', async () => {
      const fetchImpl = vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { message: '电脑伴侣尚未开启局域网服务' } }), {
            status: 403,
            headers: { 'Content-Type': 'application/json' }
          })
      );
      await expect(
        streamViaCompanion(COMPANION, SETTINGS, [{ role: 'user', content: 'hi' }], {
          onDelta: () => {}
        }, fetchImpl as unknown as typeof fetch)
      ).rejects.toThrow('电脑伴侣尚未开启局域网服务');
    });

    it('支持非流式 JSON 回退并识别 URL 中的错误信息', async () => {
      const fetchImpl = vi.fn(
        async () =>
          new Response(
            JSON.stringify({ choices: [{ message: { content: '完整回复' } }] }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
      );
      const deltas: string[] = [];
      const text = await streamViaCompanion(
        COMPANION,
        SETTINGS,
        [{ role: 'user', content: 'hi' }],
        { onDelta: (delta) => deltas.push(delta) },
        fetchImpl as unknown as typeof fetch
      );
      expect(text).toBe('完整回复');
      expect(deltas).toEqual(['完整回复']);
    });

    it('shouldFallbackToCompanion 仅对网络/跨域类错误返回 true', () => {
      expect(shouldFallbackToCompanion({ code: 'network' })).toBe(true);
      expect(shouldFallbackToCompanion({ code: 'cors' })).toBe(true);
      expect(shouldFallbackToCompanion(new TypeError('Failed to fetch'))).toBe(true);
      expect(shouldFallbackToCompanion({ code: 'http', status: 401 })).toBe(false);
      expect(shouldFallbackToCompanion({ code: 'aborted' })).toBe(false);
      expect(shouldFallbackToCompanion(new DOMException('Aborted', 'AbortError'))).toBe(false);
      expect(shouldFallbackToCompanion(null)).toBe(false);
    });

    it('formatAiError 处理 no-key / abort / 普通错误', () => {
      expect(formatAiError({ code: 'no-key' })).toBe(NOT_CONFIGURED_AI_MESSAGE);
      expect(formatAiError({ code: 'aborted' })).toBe('已停止生成');
      expect(formatAiError(new Error('自定义错误'))).toBe('自定义错误');
      expect(formatAiError(undefined)).toBe('回复失败，请稍后重试。');
    });
  });

  describe('历史会话续聊', () => {
    it('openSession 载入历史消息并在原会话继续保存，startNewSession 开启新会话', async () => {
      const createSession = vi.fn(async () => 'sess-new');
      const saveTurn = vi.fn(async () => {});
      const seenRequests: any[] = [];
      const streamComplete = vi.fn(async (_s: any, messages: any, opts: any) => {
        seenRequests.push(messages);
        opts.onDelta?.('继续回答', '继续回答');
        return '继续回答';
      });
      const rt = createMobileIceRuntime({
        deps: baseDeps({
          streamComplete,
          chatHistory: { createSession, saveTurn }
        })
      });

      expect(
        rt.openSession('sess-old', [
          { id: 'h1', role: 'user', content: '之前的问题' },
          { id: 'h2', role: 'assistant', content: '之前的回答' }
        ])
      ).toBe(true);
      expect(rt.getState().sessionId).toBe('sess-old');
      expect(rt.getState().messages.map((message) => message.content)).toEqual(['之前的问题', '之前的回答']);

      await rt.send('继续追问');
      await vi.waitFor(() =>
        expect(saveTurn).toHaveBeenCalledWith({
          sessionId: 'sess-old',
          userContent: '继续追问',
          assistantContent: '继续回答'
        })
      );
      expect(createSession).not.toHaveBeenCalled();
      expect(seenRequests[0].map((message: any) => message.content)).toEqual([
        '之前的问题',
        '之前的回答',
        '继续追问'
      ]);

      expect(rt.startNewSession()).toBe(true);
      expect(rt.getState().sessionId).toBeNull();
      expect(rt.getState().messages).toEqual([]);

      await rt.send('全新的问题');
      await vi.waitFor(() =>
        expect(saveTurn).toHaveBeenCalledWith({
          sessionId: 'sess-new',
          userContent: '全新的问题',
          assistantContent: '继续回答'
        })
      );
      expect(createSession).toHaveBeenCalledWith('全新的问题');
      expect(rt.getState().sessionId).toBe('sess-new');
    });

    it('生成回复期间拒绝切换或新建会话', async () => {
      let resolveStream!: (value: string) => void;
      const streamComplete = vi.fn(
        () =>
          new Promise<string>((resolve) => {
            resolveStream = resolve;
          })
      );
      const rt = createMobileIceRuntime({
        deps: baseDeps({
          streamComplete,
          chatHistory: { createSession: async () => 'sess-1', saveTurn: async () => {} }
        })
      });

      const pending = rt.send('正在回答');
      await flushMicrotasks();
      expect(rt.getState().busy).toBe(true);
      expect(rt.openSession('other', [])).toBe(false);
      expect(rt.startNewSession()).toBe(false);
      expect(rt.getState().sessionId).toBeNull();

      rt.stop();
      resolveStream('完成');
      await pending;
      expect(rt.getState().busy).toBe(false);
    });
  });
});

describe('MobileIceDrawerContent 接入移动端 Ice 运行时', () => {
  let app: ReturnType<typeof mount> | null = null;
  let hapticSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    resetLibApi();
    localStorage.clear();
    clearCompanionCapabilitiesCache();
    hapticSpy = vi.spyOn(androidBridge, 'haptic').mockImplementation(() => {});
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

  it('长按语音带入文本时自动发起提问并流式回复', async () => {
    libApi.aiConfigured.mockReturnValue(true);
    libApi.getAiSettings.mockReturnValue(SETTINGS);
    let captured: any;
    let resolveStream!: (value: string) => void;
    libApi.streamComplete.mockImplementation((_s: any, _m: any, opts: any) => {
      captured = opts;
      return new Promise<string>((resolve) => {
        resolveStream = resolve;
      });
    });

    app = mount(MobileIceDrawerContent as never, {
      target: document.body,
      props: { contextRef: { label: '语音提问', detail: '极限的定义是什么？' } }
    });
    flushSync();
    await settle();

    expect(document.body.textContent).toContain('极限的定义是什么？');
    expect(captured).toBeTruthy();

    captured.onDelta('极限是描述');
    flushSync();
    expect(document.body.textContent).toContain('极限是描述');

    captured.onDelta('趋近的概念。', '极限是描述趋近的概念。');
    resolveStream('极限是描述趋近的概念。');
    await settle();
    expect(document.body.textContent).toContain('极限是描述趋近的概念。');

    const patterns = hapticSpy.mock.calls.map((call) => call[0] as string);
    expect(patterns).toContain('tap');
    expect(patterns).toContain('streamFirstToken');
    expect(patterns).toContain('streamDone');
  });

  it('未配置 AI 接口时展示直达设置的引导气泡且不出现假装思考文案', async () => {
    libApi.aiConfigured.mockReturnValue(false);
    libApi.getAiSettings.mockReturnValue(null);
    const onOpenSettings = vi.fn();

    app = mount(MobileIceDrawerContent as never, {
      target: document.body,
      props: {
        contextRef: { label: '语音提问', detail: '帮我解释一下极限' },
        onOpenSettings
      }
    });
    flushSync();
    await settle();

    const text = document.body.textContent ?? '';
    expect(text).toContain(NOT_CONFIGURED_AI_MESSAGE);
    expect(text).not.toContain('正在组织语言');
    expect(text).not.toContain('Ice 正在思考');
    expect(libApi.streamComplete).not.toHaveBeenCalled();

    const button = document.querySelector<HTMLButtonElement>('[data-action="open-ai-settings"]');
    expect(button).toBeTruthy();
    expect(button!.textContent).toContain('前往设置');
    button!.click();
    flushSync();
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });

  it('手动输入发送会追加用户气泡并展示实时流式回复', async () => {
    libApi.aiConfigured.mockReturnValue(true);
    libApi.getAiSettings.mockReturnValue(SETTINGS);
    libApi.streamComplete.mockImplementation(async (_s: any, _m: any, opts: any) => {
      opts.onDelta('回答', '回答');
      return '回答';
    });

    app = mount(MobileIceDrawerContent as never, {
      target: document.body,
      props: {}
    });
    flushSync();

    const textarea = document.querySelector<HTMLTextAreaElement>('textarea')!;
    textarea.value = '手动提问';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();

    const sendButton = document.querySelector<HTMLButtonElement>('.composer-send')!;
    expect(sendButton.disabled).toBe(false);
    sendButton.click();
    flushSync();
    await settle();

    expect(libApi.streamComplete).toHaveBeenCalledTimes(1);
    const text = document.body.textContent ?? '';
    expect(text).toContain('手动提问');
    expect(text).toContain('回答');
  });

  it('打开历史会话列表、载入旧消息并在原会话继续追问', async () => {
    libApi.aiConfigured.mockReturnValue(true);
    libApi.getAiSettings.mockReturnValue(SETTINGS);
    const now = Date.now();
    const session = {
      id: 's1',
      title: '高数期末复习',
      client: 'desktop',
      createdAt: now - 1000,
      updatedAt: now
    };
    libApi.listChatSessions.mockResolvedValue([session]);
    libApi.getChatSession.mockResolvedValue(session);
    libApi.listChatMessages.mockResolvedValue([
      { id: 'u1', sessionId: 's1', role: 'user', content: '之前的问题', createdAt: now - 900 },
      { id: 'a1', sessionId: 's1', role: 'assistant', content: '之前的回答', status: 'complete', createdAt: now - 800 }
    ]);
    libApi.streamComplete.mockImplementation(async (_s: any, _m: any, opts: any) => {
      opts.onDelta('继续回答', '继续回答');
      return '继续回答';
    });

    app = mount(MobileIceDrawerContent as never, { target: document.body, props: {} });
    flushSync();
    await settle();

    expect(document.body.textContent).toContain('历史会话');
    document.querySelector<HTMLButtonElement>('[data-action="ice-history"]')!.click();
    await settle();
    await vi.waitFor(() => {
      flushSync();
      expect(document.body.textContent).toContain('高数期末复习');
    });
    expect(libApi.listChatSessions).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-history-group="client:desktop"]')).toBeTruthy();

    document.querySelector<HTMLButtonElement>('[data-history-session="s1"]')!.click();
    await vi.waitFor(() => {
      flushSync();
      expect(document.body.textContent).toContain('之前的问题');
    });
    expect(document.body.textContent).toContain('之前的回答');

    const textarea = document.querySelector<HTMLTextAreaElement>('textarea')!;
    expect(textarea).toBeTruthy();
    textarea.value = '新的追问';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    document.querySelector<HTMLButtonElement>('.composer-send')!.click();
    flushSync();
    await settle();

    await vi.waitFor(() =>
      expect(libApi.saveChatTurn).toHaveBeenCalledWith({
        sessionId: 's1',
        userContent: '新的追问',
        assistantContent: '继续回答'
      })
    );
    expect(libApi.createChatSession).not.toHaveBeenCalled();
    expect(localStorage.getItem(MOBILE_CHAT_SESSION_STORAGE_KEY)).toBe('s1');
  });

  it('重新打开抽屉时恢复上次会话，但带上下文自动提问会开新会话', async () => {
    const now = Date.now();
    const session = { id: 's1', title: '上次会话', client: 'mobile', createdAt: now - 1000, updatedAt: now };
    localStorage.setItem(MOBILE_CHAT_SESSION_STORAGE_KEY, 's1');
    libApi.getChatSession.mockResolvedValue(session);
    libApi.listChatMessages.mockResolvedValue([
      { id: 'u1', sessionId: 's1', role: 'user', content: '上次的提问', createdAt: now - 900 },
      { id: 'a1', sessionId: 's1', role: 'assistant', content: '上次的回答', status: 'complete', createdAt: now - 800 }
    ]);

    app = mount(MobileIceDrawerContent as never, { target: document.body, props: {} });
    flushSync();
    await vi.waitFor(() => {
      flushSync();
      expect(document.body.textContent).toContain('上次的提问');
    });
    expect(libApi.listChatMessages).toHaveBeenCalledWith('s1');
    await unmount(app);
    app = null;
    document.body.innerHTML = '';

    libApi.getChatSession.mockClear();
    libApi.listChatMessages.mockClear();
    libApi.aiConfigured.mockReturnValue(true);
    libApi.getAiSettings.mockReturnValue(SETTINGS);
    libApi.streamComplete.mockImplementation(async (_s: any, _m: any, opts: any) => {
      opts.onDelta('新的回答', '新的回答');
      return '新的回答';
    });
    localStorage.setItem(MOBILE_CHAT_SESSION_STORAGE_KEY, 's1');

    app = mount(MobileIceDrawerContent as never, {
      target: document.body,
      props: { contextRef: { label: '语音提问', detail: '新的语音提问' } }
    });
    flushSync();
    await settle();
    await vi.waitFor(() => {
      flushSync();
      expect(document.body.textContent).toContain('新的回答');
    });
    expect(libApi.getChatSession).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain('上次的提问');
  });

  it('打开零消息历史会话时给出明确提示，发送消息后提示消失', async () => {
    libApi.aiConfigured.mockReturnValue(true);
    libApi.getAiSettings.mockReturnValue(SETTINGS);
    const now = Date.now();
    const emptySession = {
      id: 's-empty',
      title: '空会话',
      client: 'desktop',
      createdAt: now - 1000,
      updatedAt: now
    };
    libApi.listChatSessions.mockResolvedValue([emptySession]);
    libApi.getChatSession.mockResolvedValue(emptySession);
    libApi.listChatMessages.mockResolvedValue([]);
    libApi.streamComplete.mockImplementation(async (_s: any, _m: any, opts: any) => {
      opts.onDelta('收到', '收到');
      return '收到';
    });

    app = mount(MobileIceDrawerContent as never, { target: document.body, props: {} });
    flushSync();
    await settle();
    expect(document.querySelector('[data-empty-history-session="true"]')).toBeNull();

    document.querySelector<HTMLButtonElement>('[data-action="ice-history"]')!.click();
    await settle();
    await vi.waitFor(() => {
      flushSync();
      expect(document.body.textContent).toContain('空会话');
    });
    document.querySelector<HTMLButtonElement>('[data-history-session="s-empty"]')!.click();
    await vi.waitFor(() => {
      flushSync();
      const hint = document.querySelector('[data-empty-history-session="true"]');
      expect(hint).toBeTruthy();
      expect(hint!.textContent).toContain('这个会话还没有消息');
    });

    const textarea = document.querySelector<HTMLTextAreaElement>('textarea')!;
    textarea.value = '继续这段会话';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    document.querySelector<HTMLButtonElement>('.composer-send')!.click();
    flushSync();
    await settle();
    await vi.waitFor(() => {
      flushSync();
      expect(document.body.textContent).toContain('收到');
    });
    expect(document.body.textContent).not.toContain('这个会话还没有消息');
    expect(document.querySelector('[data-empty-history-session="true"]')).toBeNull();
  });

  it('新对话清空当前会话并记住新建的会话', async () => {
    libApi.aiConfigured.mockReturnValue(true);
    libApi.getAiSettings.mockReturnValue(SETTINGS);
    libApi.streamComplete.mockImplementation(async (_s: any, _m: any, opts: any) => {
      opts.onDelta('回答', '回答');
      return '回答';
    });

    app = mount(MobileIceDrawerContent as never, { target: document.body, props: {} });
    flushSync();
    await settle();

    const textarea = document.querySelector<HTMLTextAreaElement>('textarea')!;
    textarea.value = '第一轮';
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    document.querySelector<HTMLButtonElement>('.composer-send')!.click();
    flushSync();
    await settle();
    await vi.waitFor(() =>
      expect(localStorage.getItem(MOBILE_CHAT_SESSION_STORAGE_KEY)).toBe('mobile-session-default')
    );

    document.querySelector<HTMLButtonElement>('[data-action="ice-new-chat"]')!.click();
    flushSync();
    expect(localStorage.getItem(MOBILE_CHAT_SESSION_STORAGE_KEY)).toBeNull();
    expect(document.body.textContent).not.toContain('第一轮');
  });

  it('历史会话需要二次确认后才删除', async () => {
    const now = Date.now();
    const s1 = { id: 's1', title: '待删除的会话', client: 'mobile', createdAt: now - 1000, updatedAt: now };
    const s2 = { id: 's2', title: '保留的会话', client: 'mobile', createdAt: now - 2000, updatedAt: now - 1000 };
    libApi.listChatSessions.mockResolvedValue([s1, s2]);
    libApi.deleteChatSession.mockImplementation(async () => {
      libApi.listChatSessions.mockResolvedValue([s2]);
    });

    app = mount(MobileIceDrawerContent as never, { target: document.body, props: {} });
    flushSync();
    await settle();
    document.querySelector<HTMLButtonElement>('[data-action="ice-history"]')!.click();
    await settle();
    await vi.waitFor(() => {
      flushSync();
      expect(document.body.textContent).toContain('待删除的会话');
    });

    document.querySelector<HTMLButtonElement>('[data-history-delete="s1"]')!.click();
    flushSync();
    expect(libApi.deleteChatSession).not.toHaveBeenCalled();
    const confirmButton = document.querySelector<HTMLButtonElement>('[data-history-confirm-delete="s1"]');
    expect(confirmButton).toBeTruthy();
    confirmButton!.click();
    await vi.waitFor(() =>
      expect(libApi.deleteChatSession).toHaveBeenCalledWith('s1')
    );
    await vi.waitFor(() => {
      flushSync();
      expect(document.body.textContent).not.toContain('待删除的会话');
      expect(document.body.textContent).toContain('保留的会话');
    });
  });
});
