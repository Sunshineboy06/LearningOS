import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { explainInContext, setAiSettings, testAiConnection } from './ai';
import { AiError } from './types';

const settings = { baseUrl: 'https://ai.example.test/v1///', apiKey: 'fixture-secret', model: 'fixture-model' };
const fetchMock = vi.fn<typeof fetch>();

function completion(content: string): Response {
  return Response.json({ choices: [{ message: { content } }] });
}

beforeEach(() => {
  localStorage.clear();
  setAiSettings(settings);
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe('AI completions', () => {
  it('uses the configured endpoint and parses a fenced Chinese gloss', async () => {
    fetchMock.mockResolvedValue(completion('```json\n{"meaning":"巩固","pos":"v.","note":"常用于记忆"}\n```'));
    const signal = new AbortController().signal;
    await expect(explainInContext('consolidate', 'Sleep helps consolidate memories.', signal)).resolves.toEqual({
      meaning: '巩固', pos: 'v.', note: '常用于记忆'
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://ai.example.test/v1/chat/completions');
    expect(init).toMatchObject({ method: 'POST', headers: { Authorization: 'Bearer fixture-secret' }, signal });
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
});
