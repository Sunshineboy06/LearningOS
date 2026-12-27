import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { complete, streamComplete, explainInContext, parseAiJson, setAiSettings, testAiConnection } from './ai';
import * as aiProviders from './ai-providers';
import { withImages } from './study-ai';
import { AiError } from './types';

const settings = { baseUrl: 'https://ai.example.test/v1///', apiKey: 'fixture-secret', model: 'fixture-model' };
const fetchMock = vi.fn<typeof fetch>();
const timeout = { code: 'network', message: 'AI 服务响应超时，请稍后再试或检查服务地址' };

function completion(content: string): Response {
  return Response.json({ choices: [{ message: { content } }] });
}

function waitForAbort(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
}

beforeEach(() => {
  localStorage.clear();
  setAiSettings(settings);
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe('AI completions', () => {
  it('masks credentials in text and multimodal content without mutating originals or following redirects', async () => {
    fetchMock.mockResolvedValueOnce(completion('ok')).mockResolvedValueOnce(completion('ok'));
    const original = '微积分 ' + settings.apiKey + ' API_KEY=test-key-123 Bearer test-token-abc 密码：test-only';
    const message = { role: 'user' as const, content: original };
    const image = 'data:image/png;base64,YWJj';
    await complete(settings, [message], 20);
    await streamComplete(settings, [withImages(original, [image])]);
    for (const [, init] of fetchMock.mock.calls) {
      expect(init?.redirect).toBe('error');
      expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer ' + settings.apiKey);
      expect(String(init?.body)).toContain('微积分');
      expect(String(init?.body)).not.toMatch(/fixture-secret|test-key-123|test-token-abc|test-only/);
    }
    expect(String(fetchMock.mock.calls[1][1]?.body)).toContain(image);
    expect(message.content).toBe(original);
  });

  it('returns streamed completions without waiting for background usage logging', async () => {
    const pending = new Promise<never>(() => {});
    const spy = vi.spyOn(aiProviders, 'recordAiUsage').mockReturnValue(pending);
    try {
      fetchMock.mockResolvedValueOnce(completion('完成'));
      await expect(streamComplete(settings, [{ role: 'user', content: '记录用量测试' }])).resolves.toBe('完成');
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });

  it('uses the configured endpoint and parses a fenced Chinese gloss', async () => {
    fetchMock.mockResolvedValue(completion('```json\n{"meaning":"巩固","pos":"v.","note":"常用于记忆"}\n```'));
    const signal = new AbortController().signal;
    await expect(explainInContext('consolidate', 'Sleep helps consolidate memories.', signal)).resolves.toEqual({
      meaning: '巩固', pos: 'v.', note: '常用于记忆'
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://ai.example.test/v1/chat/completions');
    expect(init).toMatchObject({
      method: 'POST', headers: { Authorization: 'Bearer fixture-secret' }, signal: expect.any(AbortSignal)
    });
    expect(init?.signal).not.toBe(signal);
    expect(JSON.parse(String(init?.body))).toMatchObject({
      model: 'fixture-model', temperature: 0.2, max_tokens: 200,
      messages: [
        { role: 'system', content: expect.stringContaining('简体中文') },
        { role: 'user', content: JSON.stringify({ word: 'consolidate', sentence: 'Sleep helps consolidate memories.' }) }
      ]
    });
  });

  it('tests the supplied settings with a minimal completion', async () => {
    fetchMock.mockResolvedValue(completion('OK'));
    await expect(testAiConnection({ ...settings, apiKey: 'draft-key' })).resolves.toBeUndefined();
    const [, init] = fetchMock.mock.calls[0];
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer draft-key' });
    expect(JSON.parse(String(init?.body))).toMatchObject({ max_tokens: 8 });
  });

  it('does not fetch if the key is missing', async () => {
    setAiSettings(null);
    await expect(explainInContext('read', 'I read.')).rejects.toMatchObject({ code: 'no-key' });
    await expect(testAiConnection({ ...settings, apiKey: ' ' })).rejects.toMatchObject({ code: 'no-key' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    'mistyped-provider/v1', '//ai.example.test/v1', 'ftp://ai.example.test/v1', 'https://',
    'https://user:pass@ai.example.test/v1', 'https://ai.example.test/v1?token=draft', 'https://ai.example.test/v1#guide'
  ])('rejects invalid API base URL %s before fetching', async (baseUrl) => {
    const invalid = { ...settings, apiKey: 'test-key', baseUrl };
    await expect(testAiConnection(invalid)).rejects.toMatchObject({ code: 'network', message: expect.stringContaining('HTTP') });
    setAiSettings(invalid);
    await expect(explainInContext('read', 'I read.')).rejects.toMatchObject({ code: 'network' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([[true, 'cors'], [false, 'network']])('classifies a fetch TypeError with onLine=%s', async (onLine, code) => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(onLine);
    fetchMock.mockRejectedValue(new TypeError('Fetch failed'));
    await expect(testAiConnection(settings)).rejects.toMatchObject({ code });
  });

  it('keeps the HTTP status and localizes a 401 with the redacted provider detail limited to 120 characters', async () => {
    const message = `Invalid key fixture-secret ${'x'.repeat(160)} fixture-secret`;
    fetchMock.mockResolvedValue(Response.json({ error: { message } }, { status: 401 }));
    const request = testAiConnection(settings);
    await expect(request).rejects.toBeInstanceOf(AiError);
    const detail = message.replaceAll(settings.apiKey, '[已隐藏]').slice(0, 120);
    await expect(request).rejects.toMatchObject({
      code: 'http', status: 401, message: `API 密钥无效或没有权限，请到设置里检查（${detail}）`
    });
  });

  it.each([
    [403, 'Forbidden', 'API 密钥无效或没有权限，请到设置里检查'],
    [402, 'Payment required', '账户余额不足或额度已用完'],
    [400, 'Insufficient Balance', '账户余额不足或额度已用完'],
    [429, 'Rate limit reached', '请求太频繁或额度暂时用完，请稍后再试'],
    [503, 'Unavailable', 'AI 服务暂时不可用，请稍后再试'],
    [422, 'Unprocessable request', 'AI 服务返回错误（HTTP 422）'],
    [500, '', 'AI 服务暂时不可用，请稍后再试']
  ])('localizes HTTP %s and retains its provider detail', async (status, detail, hint) => {
    fetchMock.mockResolvedValue(new Response(detail, { status }));
    await expect(testAiConnection(settings)).rejects.toMatchObject({
      code: 'http', status, message: detail ? `${hint}（${detail}）` : hint
    });
  });

  it('recognizes a depleted quota separately from a 429 rate limit', async () => {
    fetchMock.mockResolvedValue(Response.json({
      error: { code: 'insufficient_quota', message: 'Check your plan.' }
    }, { status: 429 }));
    await expect(testAiConnection(settings)).rejects.toMatchObject({
      code: 'http', status: 429, message: '账户余额不足或额度已用完（Check your plan.）'
    });
  });

  it.each(['not json', '{"pos":"v."}', '{"meaning":" " }'])('rejects an invalid gloss %s', async (body) => {
    fetchMock.mockResolvedValue(completion(body));
    await expect(explainInContext('read', 'I read.')).rejects.toMatchObject({ code: 'parse' });
  });

  it('rejects an HTTP 200 without a completion', async () => {
    fetchMock.mockResolvedValue(new Response('<html>Proxy login</html>'));
    await expect(testAiConnection(settings)).rejects.toMatchObject({ code: 'parse' });
  });

  it('recognizes aborted requests, including a signal already aborted before fetch', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(testAiConnection(settings, controller.signal)).rejects.toMatchObject({ code: 'aborted' });
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockRejectedValue(new DOMException('Request stopped', 'AbortError'));
    await expect(testAiConnection(settings)).rejects.toMatchObject({ code: 'aborted' });
  });

  it('times out a service that never sends headers and retries with a fresh deadline', async () => {
    vi.useFakeTimers();
    const caller = new AbortController();
    fetchMock.mockImplementationOnce((_url, init) => waitForAbort(init!.signal!))
      .mockResolvedValueOnce(completion('OK'));

    const request = testAiConnection(settings, caller.signal);
    const rejection = expect(request).rejects.toMatchObject(timeout);
    const firstSignal = fetchMock.mock.calls[0][1]?.signal;
    await vi.advanceTimersByTimeAsync(29_999);
    expect(firstSignal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await rejection;
    expect(firstSignal?.aborted).toBe(true);
    expect(caller.signal.aborted).toBe(false);

    await expect(testAiConnection(settings, caller.signal)).resolves.toBeUndefined();
    const retrySignal = fetchMock.mock.calls[1][1]?.signal;
    expect(retrySignal).not.toBe(firstSignal);
    expect(vi.getTimerCount()).toBe(0);
    caller.abort();
    expect(retrySignal?.aborted).toBe(false);
  });

  it('uses the same deadline while waiting for the response body', async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(async (_url, init) => {
      const response = completion('OK');
      vi.spyOn(response, 'text').mockImplementation(() => waitForAbort(init!.signal!));
      return response;
    });
    const request = expect(testAiConnection(settings)).rejects.toMatchObject(timeout);
    await vi.advanceTimersByTimeAsync(30_000);
    await request;
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });

  it.each(['cancel', 'timeout'])('preserves the first abort when %s wins on the same tick', async (first) => {
    vi.useFakeTimers();
    const caller = new AbortController();
    const scheduleCancel = () => setTimeout(() => caller.abort(new DOMException('User clicked close', 'AbortError')), 30_000);
    fetchMock.mockImplementation((_url, init) => waitForAbort(init!.signal!));
    if (first === 'cancel') scheduleCancel();
    const request = testAiConnection(settings, caller.signal);
    if (first === 'timeout') scheduleCancel();
    const result = expect(request).rejects.toMatchObject(first === 'cancel' ? { code: 'aborted' } : timeout);
    vi.advanceTimersByTime(30_000);
    await result;
    expect(caller.signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('extracts JSON objects from fenced blocks, think tags, and surrounding prose while rejecting non-objects', () => {
    expect(parseAiJson('{"ok":true}')).toEqual({ ok: true });
    expect(parseAiJson('好的，结果如下：\n```json\n{"meaning":"巩固"}\n```\n请查收')).toEqual({ meaning: '巩固' });
    expect(parseAiJson('<think>reasoning {not json}</think>\n{"exercises":[1,2]}')).toEqual({ exercises: [1, 2] });
    expect(parseAiJson('Here is JSON: {"note":"brace } in string","ok":1} thanks.')).toEqual({ note: 'brace } in string', ok: 1 });
    expect(parseAiJson('[1, 2, 3]')).toBeUndefined();
    expect(parseAiJson('not JSON')).toBeUndefined();
    expect(parseAiJson('broken {')).toBeUndefined();
  });
});
