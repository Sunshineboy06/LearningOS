import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from './db';
import {
  AI_PRESETS,
  aiConfigured,
  complete,
  getAiSettings,
  setAiSettings,
  streamComplete,
  testAiConnection
} from './ai';
import {
  applyHfutHelperProbe,
  deleteAiProvider,
  getAiBudget,
  getHfutHelperState,
  getMonthlyAiUsage,
  HFUT_HELPER_PROVIDER_ID,
  HFUT_HELPER_PROVIDER_LABEL,
  listAiProviders,
  onProvidersChanged,
  recordAiUsage,
  resetHfutHelperSyncState,
  resolveAiProvider,
  saveAiProvider,
  setAiBudget,
  setDefaultAiProvider,
  syncHfutAi4sHelper
} from './ai-providers';
import { AiError } from './types';

const fetchMock = vi.fn<typeof fetch>();

function sseResponse(chunks: string[], status = 200): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    }
  });
  return new Response(stream, {
    status,
    headers: { 'Content-Type': 'text/event-stream' }
  });
}

beforeEach(async () => {
  localStorage.clear();
  resetHfutHelperSyncState();
  await db.aiUsageLogs.clear();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe('multi-AI providers and legacy sync', () => {
  it('saves, lists, switches default, resolves by priority and deletes providers', () => {
    const events = vi.fn();
    const unsub = onProvidersChanged(events);

    const p1 = saveAiProvider({
      label: 'DeepSeek 主力',
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: 'sk-ds-1',
      model: 'deepseek-chat',
      inputPricePerMillion: 0.27,
      outputPricePerMillion: 1.1
    });
    expect(p1.isDefault).toBe(true);
    expect(getAiSettings()).toEqual({
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: 'sk-ds-1',
      model: 'deepseek-chat'
    });
    expect(aiConfigured()).toBe(true);

    const p2 = saveAiProvider({
      label: 'OpenAI 翻译',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'sk-oa-2',
      model: 'gpt-4o-mini',
      preferredFor: ['bilingual', 'translate']
    });
    expect(p2.isDefault).toBe(false);
    expect(listAiProviders()).toHaveLength(2);

    // Resolve by preferredId, then by feature, then by default.
    expect(resolveAiProvider(p2.id)?.id).toBe(p2.id);
    expect(resolveAiProvider(undefined, 'bilingual')?.id).toBe(p2.id);
    expect(resolveAiProvider(undefined, 'chat')?.id).toBe(p1.id);

    // Switch default and verify legacy lo.ai follows.
    setDefaultAiProvider(p2.id);
    expect(getAiSettings()?.model).toBe('gpt-4o-mini');
    expect(resolveAiProvider()?.id).toBe(p2.id);

    // Legacy setAiSettings updates the active default provider too.
    setAiSettings({
      baseUrl: 'https://relay.example.test/v1',
      apiKey: 'sk-relay',
      model: 'custom-v2'
    });
    const refreshed = listAiProviders().find((p) => p.isDefault);
    expect(refreshed?.model).toBe('custom-v2');
    expect(refreshed?.apiKey).toBe('sk-relay');

    // Delete current default promotes the remaining enabled provider.
    expect(deleteAiProvider(p2.id)).toBe(true);
    expect(listAiProviders()).toHaveLength(1);
    expect(listAiProviders()[0].isDefault).toBe(true);
    expect(getAiSettings()?.apiKey).toBe('sk-ds-1');

    expect(deleteAiProvider(p1.id)).toBe(true);
    expect(listAiProviders()).toHaveLength(0);
    expect(getAiSettings()).toBeNull();
    expect(events).toHaveBeenCalled();
    unsub();
  });

  it('falls back to configured multi-provider when legacy lo.ai key is absent', () => {
    saveAiProvider({
      label: 'Backup Provider',
      baseUrl: 'https://api.example.test/v1',
      apiKey: 'sk-multi-only',
      model: 'model-a',
      isDefault: true
    });
    localStorage.removeItem('lo.ai');
    expect(getAiSettings()).toEqual({
      baseUrl: 'https://api.example.test/v1',
      apiKey: 'sk-multi-only',
      model: 'model-a'
    });
  });

  it('offers the HFUT AI4S platform preset and normalizes pasted platform links', () => {
    const preset = AI_PRESETS.find((item) => item.id === 'hfut-ai4s');
    expect(preset).toMatchObject({
      label: '合肥工业大学 AI4S 平台',
      baseUrl: 'http://172.31.243.207/v1',
      model: 'DeepSeek-V4.1-Flash'
    });
    const saved = saveAiProvider({
      baseUrl: 'http://172.31.243.207/#/research/help?doc=user-models-playground',
      apiKey: 'sk-hfut',
      model: 'DeepSeek-V4.1-Flash'
    });
    expect(saved.baseUrl).toBe('http://172.31.243.207/v1');
    expect(saved.label).toBe('合肥工业大学 AI4S 平台');
    const bare = saveAiProvider({
      baseUrl: 'http://172.31.243.207',
      apiKey: 'sk-hfut',
      model: 'DeepSeek-V4.1-Flash'
    });
    expect(bare.baseUrl).toBe('http://172.31.243.207/v1');
  });
});

describe('HFUT AI4S helper auto discovery and sync', () => {
  const readyProbe = {
    app: 'hfut-ai4s-helper',
    name: '合肥工业大学AI4S使用助手',
    version: '1.1.0',
    ready: true,
    sessionState: 'connected',
    baseUrl: 'http://127.0.0.1:8787/v1',
    apiKey: 'sk-helper-1',
    hasApiKey: true,
    defaultModel: 'DeepSeek-V4.1-Flash',
    models: ['DeepSeek-V4.1-Flash', 'GLM-5.3'],
    port: 8787
  };

  it('creates the helper provider, stays idempotent and updates in place when the port changes', () => {
    const events = vi.fn();
    const unsub = onProvidersChanged(events);

    const first = applyHfutHelperProbe(readyProbe, 1000);
    expect(first).toMatchObject({ action: 'created', changed: true });
    expect(events).toHaveBeenCalledTimes(1);
    const created = listAiProviders().find((p) => p.id === HFUT_HELPER_PROVIDER_ID);
    expect(created).toMatchObject({
      id: HFUT_HELPER_PROVIDER_ID,
      label: HFUT_HELPER_PROVIDER_LABEL,
      baseUrl: 'http://127.0.0.1:8787/v1',
      apiKey: 'sk-helper-1',
      model: 'DeepSeek-V4.1-Flash',
      models: ['DeepSeek-V4.1-Flash', 'GLM-5.3'],
      enabled: true,
      isDefault: true,
      createdAt: 1000
    });
    expect(getHfutHelperState()).toMatchObject({
      online: true,
      ready: true,
      sessionState: 'connected',
      hasApiKey: true,
      baseUrl: 'http://127.0.0.1:8787/v1',
      port: 8787,
      model: 'DeepSeek-V4.1-Flash',
      synced: true
    });

    const same = applyHfutHelperProbe(readyProbe, 2000);
    expect(same).toMatchObject({ action: 'unchanged', changed: false });
    expect(events).toHaveBeenCalledTimes(1);
    expect(listAiProviders().filter((p) => p.id === HFUT_HELPER_PROVIDER_ID)).toHaveLength(1);

    const moved = applyHfutHelperProbe(
      {
        ...readyProbe,
        baseUrl: 'http://127.0.0.1:8789/v1',
        apiKey: 'sk-helper-2',
        defaultModel: 'GLM-5.3',
        models: ['GLM-5.3', 'Qwen3.8-Flash'],
        port: 8789
      },
      3000
    );
    expect(moved).toMatchObject({ action: 'updated', changed: true });
    expect(events).toHaveBeenCalledTimes(2);
    const updated = listAiProviders().find((p) => p.id === HFUT_HELPER_PROVIDER_ID);
    expect(updated).toMatchObject({
      baseUrl: 'http://127.0.0.1:8789/v1',
      apiKey: 'sk-helper-2',
      model: 'GLM-5.3',
      models: ['GLM-5.3', 'Qwen3.8-Flash'],
      isDefault: true,
      createdAt: created?.createdAt,
      updatedAt: 3000
    });
    expect(listAiProviders()).toHaveLength(1);
    expect(getHfutHelperState()).toMatchObject({ port: 8789, baseUrl: 'http://127.0.0.1:8789/v1', model: 'GLM-5.3' });
    expect(getAiSettings()).toEqual({
      baseUrl: 'http://127.0.0.1:8789/v1',
      apiKey: 'sk-helper-2',
      model: 'GLM-5.3'
    });
    unsub();
  });

  it('does not steal the default from an existing usable provider', () => {
    const existing = saveAiProvider({
      label: 'DeepSeek 主力',
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: 'sk-ds',
      model: 'deepseek-chat'
    });
    const result = applyHfutHelperProbe(readyProbe, 5000);
    expect(result.action).toBe('created');
    expect(listAiProviders().find((p) => p.id === HFUT_HELPER_PROVIDER_ID)?.isDefault).toBe(false);
    expect(listAiProviders().find((p) => p.id === existing.id)?.isDefault).toBe(true);
    expect(listAiProviders().filter((p) => p.isDefault)).toHaveLength(1);

    const events = vi.fn();
    const unsub = onProvidersChanged(events);
    const second = applyHfutHelperProbe({ ...readyProbe, port: 8791, baseUrl: 'http://127.0.0.1:8791/v1' }, 6000);
    expect(second.action).toBe('updated');
    expect(listAiProviders().find((p) => p.id === HFUT_HELPER_PROVIDER_ID)?.isDefault).toBe(false);
    expect(listAiProviders().find((p) => p.id === existing.id)?.isDefault).toBe(true);
    expect(events).toHaveBeenCalledTimes(1);
    unsub();
  });

  it('becomes default when existing providers are not usable yet', () => {
    saveAiProvider({
      label: '未填 Key 的服务商',
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: '',
      model: 'deepseek-chat'
    });
    applyHfutHelperProbe(readyProbe, 7000);
    const providers = listAiProviders();
    expect(providers.find((p) => p.id === HFUT_HELPER_PROVIDER_ID)?.isDefault).toBe(true);
    expect(providers.filter((p) => p.isDefault)).toHaveLength(1);
  });

  it('shows a pending state without touching providers when the helper is not ready', () => {
    const events = vi.fn();
    const unsub = onProvidersChanged(events);
    const result = applyHfutHelperProbe({
      ...readyProbe,
      ready: false,
      sessionState: 'disconnected',
      apiKey: '',
      hasApiKey: false,
      defaultModel: ''
    });
    expect(result).toMatchObject({ action: 'skipped', changed: false });
    expect(events).not.toHaveBeenCalled();
    expect(listAiProviders()).toHaveLength(0);
    expect(getHfutHelperState()).toMatchObject({
      online: true,
      ready: false,
      sessionState: 'disconnected',
      hasApiKey: false,
      synced: false
    });
    unsub();
  });

  it('skips silently when the helper is absent and throttles focus probes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 0, 1, 10, 0, 0));
    const probe = vi.fn(async () => null);
    const first = await syncHfutAi4sHelper({ probe });
    expect(first).toMatchObject({ action: 'skipped', changed: false });
    expect(first.state.online).toBe(false);
    expect(probe).toHaveBeenCalledTimes(1);
    expect(listAiProviders()).toHaveLength(0);

    await syncHfutAi4sHelper({ probe });
    expect(probe).toHaveBeenCalledTimes(1);

    vi.setSystemTime(new Date(2026, 0, 1, 10, 0, 15));
    await syncHfutAi4sHelper({ probe });
    expect(probe).toHaveBeenCalledTimes(2);

    await syncHfutAi4sHelper({ probe, force: true });
    expect(probe).toHaveBeenCalledTimes(3);
    expect(getHfutHelperState().online).toBe(false);
  });

  it('does nothing outside the desktop shell without a probe override', async () => {
    const result = await syncHfutAi4sHelper();
    expect(result).toMatchObject({ action: 'skipped', changed: false });
    expect(listAiProviders()).toHaveLength(0);
    expect(getHfutHelperState().online).toBe(false);
  });
});

describe('AI budget & usage accounting', () => {
  it('computes monthly tokens, estimated cost, 80% warning and 100% hard block', async () => {
    const provider = saveAiProvider({
      label: 'Priced Model',
      baseUrl: 'https://ai.example.test/v1',
      apiKey: 'sk-123',
      model: 'priced-v1',
      inputPricePerMillion: 1,
      outputPricePerMillion: 2
    });
    setAiBudget({ enabled: true, monthlyTokenLimit: 1000, warnThreshold: 0.8, hardStop: true });
    expect(getAiBudget().monthlyTokenLimit).toBe(1000);

    const now = new Date(2026, 4, 15, 10, 0, 0).getTime();
    await recordAiUsage({
      providerId: provider.id,
      model: 'priced-v1',
      feature: 'chat',
      promptTokens: 500,
      completionTokens: 350,
      success: true,
      createdAt: now
    });

    const warnUsage = await getMonthlyAiUsage('2026-05', now);
    expect(warnUsage.totalTokens).toBe(850);
    expect(warnUsage.promptTokens).toBe(500);
    expect(warnUsage.completionTokens).toBe(350);
    expect(warnUsage.calls).toBe(1);
    expect(warnUsage.estimatedCostUsd).toBeCloseTo(0.0012, 6);
    expect(warnUsage.warning).toBe(true);
    expect(warnUsage.blocked).toBe(false);

    await recordAiUsage({
      providerId: provider.id,
      model: 'priced-v1',
      feature: 'bilingual',
      promptTokens: 100,
      completionTokens: 100,
      success: true,
      createdAt: now + 1000
    });

    const blockedUsage = await getMonthlyAiUsage('2026-05', now + 2000);
    expect(blockedUsage.totalTokens).toBe(1050);
    expect(blockedUsage.warning).toBe(true);
    expect(blockedUsage.blocked).toBe(true);
  });
});

describe('streamComplete and budget enforcement', () => {
  const settings = { baseUrl: 'https://ai.example.test/v1', apiKey: 'sk-stream', model: 'deepseek-chat' };

  it('streams SSE chunks incrementally, parses usage and records log', async () => {
    fetchMock.mockResolvedValue(sseResponse([
      'data: {"choices":[{"delta":{"content":"你好"}}]}\n\n',
      'data: {"choices":[{"delta":{"content":"，世界"}}]}\n',
      'data: {"choices":[],"usage":{"prompt_tokens":12,"completion_tokens":8,"total_tokens":20}}\n\n',
      'data: [DONE]\n\n'
    ]));

    const deltas: Array<[string, string]> = [];
    const text = await streamComplete(
      settings,
      [{ role: 'user', content: 'Say hi' }],
      {
        feature: 'chat',
        spaceId: 'sp-1',
        onDelta: (delta, full) => deltas.push([delta, full])
      }
    );

    expect(text).toBe('你好，世界');
    expect(deltas).toEqual([
      ['你好', '你好'],
      ['，世界', '你好，世界']
    ]);

    const logs = await db.aiUsageLogs.toArray();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      model: 'deepseek-chat',
      feature: 'chat',
      spaceId: 'sp-1',
      promptTokens: 12,
      completionTokens: 8,
      totalTokens: 20,
      success: true
    });
  });

  it('gracefully falls back to non-streaming JSON responses', async () => {
    fetchMock.mockResolvedValue(Response.json({
      choices: [{ message: { content: '非流式兜底内容' } }],
      usage: { prompt_tokens: 5, completion_tokens: 7, total_tokens: 12 }
    }));

    const onDelta = vi.fn();
    const result = await streamComplete(
      settings,
      [{ role: 'user', content: 'hi' }],
      { feature: 'bilingual', onDelta }
    );
    expect(result).toBe('非流式兜底内容');
    expect(onDelta).toHaveBeenCalledWith('非流式兜底内容', '非流式兜底内容');

    const logs = await db.aiUsageLogs.toArray();
    expect(logs[0].totalTokens).toBe(12);
  });

  it('blocks requests before fetching when monthly token limit is exceeded', async () => {
    setAiBudget({ enabled: true, monthlyTokenLimit: 100, hardStop: true });
    await recordAiUsage({
      model: settings.model,
      feature: 'chat',
      promptTokens: 60,
      completionTokens: 50,
      success: true
    });

    await expect(streamComplete(settings, [{ role: 'user', content: 'test' }]))
      .rejects.toMatchObject({
        code: 'http',
        message: expect.stringContaining('本月 AI Token 用量已达到你在设置中配置的上限')
      });
    await expect(complete(settings, [{ role: 'user', content: 'test' }], 64))
      .rejects.toBeInstanceOf(AiError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('records failed SSE HTTP responses as error logs', async () => {
    fetchMock.mockResolvedValue(Response.json({ error: { message: 'bad key' } }, { status: 401 }));
    await expect(streamComplete(settings, [{ role: 'user', content: 'test' }], { feature: 'chat' }))
      .rejects.toMatchObject({ code: 'http', status: 401 });

    const logs = await db.aiUsageLogs.toArray();
    expect(logs).toHaveLength(1);
    expect(logs[0].success).toBe(false);
    expect(logs[0].errorCode).toBe('http_401');
  });

  it('handles >64KB non-streaming JSON fallback without truncation and cancels stream on early [DONE]', async () => {
    const bigContent = 'A'.repeat(80_000);
    const jsonBytes = new TextEncoder().encode(JSON.stringify({
      choices: [{ message: { content: bigContent } }]
    }));
    const bigStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(jsonBytes.subarray(0, 40_000));
        controller.enqueue(jsonBytes.subarray(40_000));
        controller.close();
      }
    });
    fetchMock.mockResolvedValueOnce(new Response(bigStream, {
      status: 200,
      headers: { 'Content-Type': 'text/plain' }
    }));

    const bigResult = await streamComplete(settings, [{ role: 'user', content: 'big' }]);
    expect(bigResult.length).toBe(80_000);

    // Stream that never closes after [DONE] must be cancelled in finally.
    let cancelled = false;
    const hangingStream = new ReadableStream<Uint8Array>({
      start(controller) {
        const enc = new TextEncoder();
        controller.enqueue(enc.encode('data: {"choices":[{"delta":{"content":"完成"}}]}\n\ndata: [DONE]\n\n'));
      },
      cancel() {
        cancelled = true;
      }
    });
    fetchMock.mockResolvedValueOnce(new Response(hangingStream, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' }
    }));

    const doneText = await streamComplete(settings, [{ role: 'user', content: 'early done' }]);
    expect(doneText).toBe('完成');
    expect(cancelled).toBe(true);
  });
});

describe('OpenAI-compatible proxy and reasoning model resilience', () => {
  const localSettings = {
    baseUrl: 'http://127.0.0.1:7863/v1',
    apiKey: 'sk-local-secret',
    model: 'deepseek-reasoner'
  };

  it('passes testAiConnection when a reasoning model returns reasoning_content with empty content', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({
      choices: [{
        message: { content: '', reasoning_content: 'thinking' },
        finish_reason: 'length'
      }]
    }));

    await expect(testAiConnection(localSettings)).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0];
    expect(JSON.parse(String(init?.body))).toMatchObject({ max_tokens: 8 });
  });

  it('retries testAiConnection with max_tokens=128 when length-truncated without reasoning_content', async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json({
        choices: [{
          message: { content: '' },
          finish_reason: 'length'
        }]
      }))
      .mockResolvedValueOnce(Response.json({
        choices: [{
          message: { content: 'OK' },
          finish_reason: 'stop'
        }]
      }));

    await expect(testAiConnection(localSettings)).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({ max_tokens: 8 });
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toMatchObject({ max_tokens: 128 });
  });

  it('parses SSE responses returned by local proxies for complete() and testAiConnection()', async () => {
    const sseText = [
      'data: {"choices":[{"delta":{"content":"O"}}]}',
      '',
      'data: {"choices":[{"delta":{"content":"K"}}],"usage":{"prompt_tokens":4,"completion_tokens":2,"total_tokens":6}}',
      '',
      'data: [DONE]',
      ''
    ].join('\n');

    fetchMock
      .mockResolvedValueOnce(new Response(sseText, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' }
      }))
      .mockResolvedValueOnce(new Response('data: {"choices":[{"delta":{"content":"OK"}}]}\n\ndata: [DONE]\n\n', {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' }
      }));

    const reply = await complete(localSettings, [{ role: 'user', content: 'hi' }], 32, undefined, { feature: 'chat' });
    expect(reply).toBe('OK');

    const logs = await db.aiUsageLogs.toArray();
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ promptTokens: 4, completionTokens: 2, totalTokens: 6, success: true });

    await expect(testAiConnection(localSettings)).resolves.toBeUndefined();
  });

  it('extracts multimodal content arrays and alternative response schemas in complete()', async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json({
        choices: [{ message: { content: [{ type: 'text', text: 'OK' }] } }]
      }))
      .mockResolvedValueOnce(Response.json({
        choices: [{ text: 'legacy-text' }]
      }))
      .mockResolvedValueOnce(Response.json({
        output_text: 'responses-api-text'
      }))
      .mockResolvedValueOnce(Response.json({
        content: [{ type: 'thinking', thinking: 'internal' }, { type: 'text', text: 'anthropic-text' }]
      }))
      .mockResolvedValueOnce(Response.json({
        message: { role: 'assistant', content: 'ollama-chat-text' }
      }))
      .mockResolvedValueOnce(Response.json({
        response: 'ollama-generate-text'
      }));

    await expect(complete(localSettings, [{ role: 'user', content: '1' }], 32)).resolves.toBe('OK');
    await expect(complete(localSettings, [{ role: 'user', content: '2' }], 32)).resolves.toBe('legacy-text');
    await expect(complete(localSettings, [{ role: 'user', content: '3' }], 32)).resolves.toBe('responses-api-text');
    await expect(complete(localSettings, [{ role: 'user', content: '4' }], 32)).resolves.toBe('anthropic-text');
    await expect(complete(localSettings, [{ role: 'user', content: '5' }], 32)).resolves.toBe('ollama-chat-text');
    await expect(complete(localSettings, [{ role: 'user', content: '6' }], 32)).resolves.toBe('ollama-generate-text');
  });

  it('reports a clear /v1 hint with code=parse when HTTP 200 returns HTML', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<!DOCTYPE html><html><body>Dashboard</body></html>', {
      status: 200,
      headers: { 'Content-Type': 'text/html' }
    }));

    await expect(complete(localSettings, [{ role: 'user', content: 'hi' }], 32)).rejects.toMatchObject({
      code: 'parse',
      message: expect.stringContaining('/v1')
    });
  });

  it('explains WebVPN login failures from the HFUT AI4S helper', async () => {
    const helperSettings = {
      baseUrl: 'http://127.0.0.1:8787/v1',
      apiKey: 'sk-helper-secret',
      model: 'DeepSeek-V4.1-Flash'
    };
    fetchMock
      .mockResolvedValueOnce(Response.json(
        { error: { code: 'webvpn_not_logged_in', message: '请先登录 WebVPN' } },
        { status: 401 }
      ))
      .mockResolvedValueOnce(Response.json(
        { code: 'webvpn_session_expired', message: '会话已过期' },
        { status: 401 }
      ));

    await expect(complete(helperSettings, [{ role: 'user', content: 'hi' }], 32)).rejects.toMatchObject({
      code: 'http',
      status: 401,
      message: expect.stringContaining('尚未登录 WebVPN')
    });
    await expect(streamComplete(helperSettings, [{ role: 'user', content: 'hi' }])).rejects.toMatchObject({
      code: 'http',
      status: 401,
      message: expect.stringContaining('WebVPN 登录已过期')
    });
  });

  it('surfaces real redacted provider errors wrapped in HTTP 200 JSON responses', async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json({ error: { message: 'model not found for key sk-local-secret' } }))
      .mockResolvedValueOnce(Response.json({ success: false, msg: '无效令牌' }))
      .mockResolvedValueOnce(Response.json({ detail: 'Route not enabled' }));

    await expect(complete(localSettings, [{ role: 'user', content: 'hi' }], 32)).rejects.toMatchObject({
      code: 'http',
      status: 200,
      message: expect.stringContaining('model not found for key [已隐藏]')
    });
    await expect(complete(localSettings, [{ role: 'user', content: 'hi' }], 32)).rejects.toMatchObject({
      code: 'http',
      status: 200,
      message: expect.stringContaining('无效令牌')
    });
    await expect(complete(localSettings, [{ role: 'user', content: 'hi' }], 32)).rejects.toMatchObject({
      code: 'http',
      status: 200,
      message: expect.stringContaining('Route not enabled')
    });
  });

  it('explains length truncation in complete() when a reasoning model produces no content', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({
      choices: [{
        message: { content: '', reasoning_content: 'long thought chain' },
        finish_reason: 'length'
      }]
    }));

    await expect(complete(localSettings, [{ role: 'user', content: 'hi' }], 8)).rejects.toMatchObject({
      code: 'parse',
      message: expect.stringContaining('长度限制截断')
    });
  });

  it('supports multimodal SSE chunks, embedded SSE errors and HTML fallback in streamComplete()', async () => {
    fetchMock
      .mockResolvedValueOnce(sseResponse([
        'data: {"choices":[{"delta":{"content":[{"type":"text","text":"你好"}]}}]}\n\n',
        'data: {"choices":[{"text":"！"}]}\n\n',
        'data: [DONE]\n\n'
      ]))
      .mockResolvedValueOnce(Response.json({ output_text: 'fallback-output-text' }))
      .mockResolvedValueOnce(sseResponse([
        'data: {"error":{"message":"upstream overloaded"}}\n\n'
      ]))
      .mockResolvedValueOnce(new Response('<html><body>Not API</body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' }
      }));

    await expect(streamComplete(localSettings, [{ role: 'user', content: '1' }])).resolves.toBe('你好！');
    await expect(streamComplete(localSettings, [{ role: 'user', content: '2' }])).resolves.toBe('fallback-output-text');
    await expect(streamComplete(localSettings, [{ role: 'user', content: '3' }])).rejects.toMatchObject({
      code: 'http',
      status: 200,
      message: expect.stringContaining('upstream overloaded')
    });
    await expect(streamComplete(localSettings, [{ role: 'user', content: '4' }])).rejects.toMatchObject({
      code: 'parse',
      message: expect.stringContaining('/v1')
    });
  });
});
