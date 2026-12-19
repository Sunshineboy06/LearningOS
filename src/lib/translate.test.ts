import Dexie from 'dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAiSettings } from './ai';

const settings = { baseUrl: 'https://ai.example.test/v1', apiKey: 'fixture-key', model: 'fixture-model' };
const selection = 'Sleep helps consolidate memories.';
const translation = '睡眠有助于巩固记忆。';
const languages = { sourceLanguage: 'en', targetLanguage: 'zh' };
const fetchMock = vi.fn<typeof fetch>();
const neverCompletes = () => new Promise<never>(() => {});
let db: typeof import('./db').db;
let translateText: typeof import('./translate').translateText;
let translationEngines: typeof import('./translate').translationEngines;

function completion(content = JSON.stringify({ translation, notes: [] })): Response {
  return Response.json({ choices: [{ message: { content } }] });
}

function mockTranslator(status = 'available') {
  const session = {
    translate: vi.fn<(text: string, options?: { signal?: AbortSignal }) => Promise<string>>()
      .mockResolvedValue(translation),
    destroy: vi.fn()
  };
  const availability = vi.fn<(options: typeof languages) => Promise<string>>().mockResolvedValue(status);
  const create = vi.fn<(options: typeof languages & { signal?: AbortSignal }) => Promise<typeof session>>()
    .mockResolvedValue(session);
  vi.stubGlobal('Translator', { availability, create });
  return { availability, create, ...session };
}

beforeEach(async () => {
  vi.resetModules();
  ({ db } = await import('./db'));
  ({ translateText, translationEngines } = await import('./translate'));
  localStorage.clear();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(async () => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
  localStorage.clear();
  await db.delete({ disableAutoOpen: false });
});

describe('AI translation', () => {
  beforeEach(() => setAiSettings(settings));

  it('prefers AI, sends paragraph context separately, and returns at most three meaningful notes', async () => {
    const translator = mockTranslator();
    const context = `Memory is useful. ${selection}`;
    fetchMock.mockResolvedValue(completion(JSON.stringify({
      translation: ` ${translation} `,
      notes: [' consolidate：巩固 ', '', false, 'memories：记忆', 'sleep：睡眠', 'extra：多余']
    })));

    await expect(translationEngines()).resolves.toEqual({ ai: true, browser: true });
    await expect(translateText(selection, context)).resolves.toEqual({
      text: translation, engine: 'ai', notes: ['consolidate：巩固', 'memories：记忆', 'sleep：睡眠']
    });
    expect(translator.create).not.toHaveBeenCalled();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://ai.example.test/v1/chat/completions');
    expect(JSON.parse(String(init?.body))).toMatchObject({
      model: 'fixture-model',
      max_tokens: 200,
      messages: [
        { role: 'system', content: expect.stringContaining('不要翻译上下文') },
        { role: 'user', content: JSON.stringify({ text: selection, context }) }
      ]
    });
  });

  it('accepts fenced JSON with no notes', async () => {
    fetchMock.mockResolvedValue(completion('```json\n{"translation":"译文"}\n```'));
    await expect(translateText(selection)).resolves.toEqual({ text: '译文', engine: 'ai', notes: [] });
  });

  it.each(['ordinary prose', '{"translation":" "}', '{"notes":[]}'])('classifies an invalid translation %s', async (content) => {
    fetchMock.mockResolvedValue(completion(content));
    await expect(translateText(selection)).rejects.toMatchObject({ code: 'parse' });
    expect(await db.translations.count()).toBe(0);
  });

  it.each([[301, 452], [2000, 1500]])('sizes the token budget for a %s-character selection', async (length, maxTokens) => {
    fetchMock.mockResolvedValue(completion());
    await translateText('x'.repeat(length));
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({ max_tokens: maxTokens });
  });

  it('falls back on an AI HTTP error and keeps the localized AI error if the browser fails too', async () => {
    const browser = mockTranslator();
    fetchMock.mockImplementation(async () => new Response('Invalid key fixture-key', { status: 401 }));
    await expect(translateText(selection)).resolves.toEqual({ text: translation, engine: 'browser' });
    browser.create.mockRejectedValue(new DOMException('No language model', 'NotSupportedError'));
    await expect(translateText('Another sentence.')).rejects.toMatchObject({
      code: 'http', status: 401, message: 'API 密钥无效或没有权限，请到设置里检查（Invalid key [已隐藏]）'
    });
  });

  it('passes cancellation to fetch and skips fallback and caching after cancellation', async () => {
    const browser = mockTranslator();
    const controller = new AbortController();
    fetchMock.mockImplementation(async (_url, init) => {
      expect(init?.signal?.aborted).toBe(false);
      controller.abort();
      expect(init?.signal?.aborted).toBe(true);
      throw new DOMException('Cancelled in flight', 'AbortError');
    });

    await expect(translateText(selection, undefined, controller.signal)).rejects.toMatchObject({ code: 'aborted' });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(browser.availability).not.toHaveBeenCalled();
    expect(await db.translations.count()).toBe(0);
  });
});

describe('browser translation', () => {
  it.each(['available', 'downloadable', 'downloading'])('uses an %s engine only after a translation request', async (status) => {
    const browser = mockTranslator(status);
    const controller = new AbortController();
    await expect(translationEngines()).resolves.toEqual({ ai: false, browser: status === 'available' });
    expect(browser.availability).toHaveBeenCalledWith(languages);
    expect(browser.create).not.toHaveBeenCalled();

    await expect(translateText(selection, 'Whole paragraph.', controller.signal)).resolves.toEqual({ text: translation, engine: 'browser' });
    const operationSignal = browser.create.mock.calls[0][0].signal;
    expect(operationSignal).toBeInstanceOf(AbortSignal);
    expect(operationSignal?.aborted).toBe(false);
    expect(browser.create).toHaveBeenCalledWith({ ...languages, signal: operationSignal });
    expect(browser.translate).toHaveBeenCalledWith(selection, { signal: operationSignal });
    expect(browser.destroy).toHaveBeenCalledOnce();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('waits for the language pack before translating', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const browser = mockTranslator('downloading');
    let finishDownload!: () => void;
    const download = new Promise<void>((resolve) => { finishDownload = resolve; });
    browser.create.mockImplementation(async () => {
      await download;
      return browser;
    });
    const result = translateText(selection);
    await vi.waitFor(() => expect(browser.create).toHaveBeenCalledOnce());
    await vi.advanceTimersByTimeAsync(18_000);
    expect(browser.translate).not.toHaveBeenCalled();

    finishDownload();
    await expect(result).resolves.toEqual({ text: translation, engine: 'browser' });
    await vi.advanceTimersByTimeAsync(2_000);
    expect(browser.create.mock.calls[0][0].signal?.aborted).toBe(false);
    expect(browser.destroy).toHaveBeenCalledOnce();
    await expect(translationEngines()).resolves.toEqual({ ai: false, browser: false });
    expect(browser.availability).toHaveBeenCalledTimes(2);
  });

  it.each(['status', 'text'] as const)('times out a hanging availability check requested for %s', async (entry) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const browser = mockTranslator();
    browser.availability.mockImplementation(neverCompletes);

    const result = entry === 'status'
      ? expect(translationEngines()).resolves.toEqual({ ai: false, browser: false })
      : expect(translateText(selection)).rejects.toMatchObject({ code: 'no-key' });
    await vi.advanceTimersByTimeAsync(1500);
    await result;
    await expect(translationEngines()).resolves.toEqual({ ai: false, browser: false });
    await expect(translateText(selection)).rejects.toMatchObject({ code: 'no-key' });
    expect(browser.availability).toHaveBeenCalledOnce();
    expect(browser.create).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('times out a hanging create and skips the browser for later requests', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const browser = mockTranslator();
    browser.create.mockImplementation(neverCompletes);

    const result = expect(translateText(selection)).rejects.toMatchObject({ code: 'no-key' });
    await vi.waitFor(() => expect(browser.create).toHaveBeenCalledOnce());
    const signal = browser.create.mock.calls[0][0].signal;
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(20_000);
    await result;
    expect(signal?.aborted).toBe(true);
    expect(browser.translate).not.toHaveBeenCalled();
    await expect(translationEngines()).resolves.toEqual({ ai: false, browser: false });
    await expect(translateText('Try again.')).rejects.toMatchObject({ code: 'no-key' });
    expect(browser.availability).toHaveBeenCalledOnce();
    expect(browser.create).toHaveBeenCalledOnce();
  });

  it('counts download time against the translation deadline, destroys a stalled session, and keeps the AI error', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const browser = mockTranslator('downloading');
    browser.create.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve(browser), 15_000)));
    browser.translate.mockImplementation(neverCompletes);
    setAiSettings(settings);
    fetchMock.mockImplementation(async () => new Response('Bad key', { status: 401 }));

    const result = expect(translateText(selection)).rejects.toMatchObject({ code: 'http', status: 401 });
    await vi.waitFor(() => expect(browser.create).toHaveBeenCalledOnce());
    await vi.advanceTimersByTimeAsync(15_000);
    expect(browser.translate).toHaveBeenCalledOnce();
    const signal = browser.translate.mock.calls[0][1]?.signal;
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(5_000);
    await result;
    expect(signal?.aborted).toBe(true);
    expect(browser.destroy).toHaveBeenCalledOnce();
    await expect(translationEngines()).resolves.toEqual({ ai: true, browser: false });
    expect(browser.availability).toHaveBeenCalledOnce();
  });

  it('destroys a session returned after the creation deadline', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const browser = mockTranslator('downloadable');
    browser.create.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve(browser), 21_000)));

    const result = expect(translateText(selection)).rejects.toMatchObject({ code: 'no-key' });
    await vi.waitFor(() => expect(browser.create).toHaveBeenCalledOnce());
    await vi.advanceTimersByTimeAsync(20_000);
    await result;
    expect(browser.destroy).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(browser.destroy).toHaveBeenCalledOnce();
    expect(browser.translate).not.toHaveBeenCalled();
  });

  it('returns the no-key error when neither engine exists', async () => {
    await expect(translationEngines()).resolves.toEqual({ ai: false, browser: false });
    await expect(translateText(selection)).rejects.toMatchObject({ code: 'no-key', message: '还没有设置 AI，暂时无法翻译' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not create a session for an unavailable language pair', async () => {
    const browser = mockTranslator('unavailable');
    await expect(translationEngines()).resolves.toEqual({ ai: false, browser: false });
    await expect(translateText(selection)).rejects.toMatchObject({ code: 'no-key' });
    expect(browser.availability).toHaveBeenCalledOnce();
    expect(browser.create).not.toHaveBeenCalled();
  });

  it.each(['availability', 'create', 'translate'] as const)('treats a rejection from %s as unavailable', async (method) => {
    const browser = mockTranslator();
    browser[method].mockRejectedValue(new DOMException('Failure in browser API', 'NotSupportedError'));
    if (method === 'availability') {
      await expect(translationEngines()).resolves.toEqual({ ai: false, browser: false });
    }
    await expect(translateText(selection)).rejects.toMatchObject({ code: 'no-key' });
    await expect(translationEngines()).resolves.toEqual({ ai: false, browser: false });
    await expect(translateText('Try again.')).rejects.toMatchObject({ code: 'no-key' });
    expect(browser.availability).toHaveBeenCalledOnce();
    expect(browser[method]).toHaveBeenCalledOnce();
    expect(await db.translations.count()).toBe(0);
  });

  it('treats a browser AbortError without user cancellation as unavailable', async () => {
    const browser = mockTranslator();
    browser.create.mockRejectedValue(new DOMException('Browser stopped the download', 'AbortError'));
    await expect(translateText(selection)).rejects.toMatchObject({ code: 'no-key' });
  });

  it.each(['availability', 'create', 'translate'] as const)('cancels a hanging browser %s without disabling later requests', async (method) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const browser = mockTranslator();
    const controller = new AbortController();
    browser[method].mockImplementationOnce(neverCompletes);

    const result = expect(translateText(selection, undefined, controller.signal)).rejects.toMatchObject({ code: 'aborted' });
    await vi.waitFor(() => expect(browser[method]).toHaveBeenCalledOnce());
    const operationSignal = method === 'create' ? browser.create.mock.calls[0][0].signal
      : browser.translate.mock.calls[0]?.[1]?.signal;
    controller.abort();
    await result;
    if (method !== 'availability') expect(operationSignal?.aborted).toBe(true);
    if (method === 'translate') expect(browser.destroy).toHaveBeenCalledOnce();
    expect(await db.translations.count()).toBe(0);
    await expect(translateText(selection)).resolves.toEqual({ text: translation, engine: 'browser' });
  });
});

describe('translation input and cache', () => {
  it('rejects oversize, empty and pre-cancelled selections before calling either engine', async () => {
    setAiSettings(settings);
    const browser = mockTranslator();
    const controller = new AbortController();
    controller.abort();

    await expect(translateText('x'.repeat(2001))).rejects.toMatchObject({ code: 'parse', message: '选中的内容太长，请分段翻译' });
    await expect(translateText(' \n ')).rejects.toMatchObject({ code: 'parse', message: '没有选中要翻译的文字' });
    await expect(translateText(selection, undefined, controller.signal)).rejects.toMatchObject({ code: 'aborted' });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(browser.availability).not.toHaveBeenCalled();
  });

  it('reuses normalized text after the database reopens and keeps the two engines separate', async () => {
    setAiSettings(settings);
    const browser = mockTranslator();
    browser.translate.mockResolvedValue('浏览器译文');
    fetchMock.mockResolvedValue(completion());

    await expect(translateText('  Sleep helps\n consolidate memories.  ', 'First context')).resolves.toEqual({
      text: translation, engine: 'ai', notes: []
    });
    db.close();
    await db.open();
    await expect(translateText(selection, 'Different context')).resolves.toEqual({
      text: translation, engine: 'ai', notes: [], cached: true
    });
    expect(fetchMock).toHaveBeenCalledOnce();

    setAiSettings(null);
    await expect(translateText(selection)).resolves.toEqual({ text: '浏览器译文', engine: 'browser' });
    await expect(translateText(selection)).resolves.toEqual({ text: '浏览器译文', engine: 'browser', cached: true });
    expect(browser.create).toHaveBeenCalledOnce();
    expect(browser.translate).toHaveBeenCalledOnce();
    expect(await db.translations.count()).toBe(2);
  });

  it('keeps a hit and evicts the two least recently used rows on concurrent writes past 2000 entries', async () => {
    setAiSettings(settings);
    await db.translations.bulkAdd(Array.from({ length: 2000 }, (_, i) => ({
      source: `source-${i}`, engine: i % 2 === 0 ? 'ai' : 'browser', text: `译文 ${i}`, lastUsed: i + 1
    })));
    await expect(translateText('source-0')).resolves.toMatchObject({ text: '译文 0', cached: true });
    fetchMock.mockImplementation(async () => completion());

    await Promise.all([translateText('New text one.'), translateText('New text two.')]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(await db.translations.count()).toBe(2000);
    expect(await db.translations.get(['source-0', 'ai'])).toBeDefined();
    expect(await db.translations.get(['source-1', 'browser'])).toBeUndefined();
    expect(await db.translations.get(['source-2', 'ai'])).toBeUndefined();
    expect(await db.translations.get(['source-3', 'browser'])).toBeDefined();
  });

  it('upgrades v2 through v13 with the existing data intact', async () => {
    const oldDb = new Dexie(db.name);
    oldDb.version(1).stores({
      articles: 'id', articleSummaries: 'id, createdAt', words: 'word, savedAt, srs.due', metadata: 'key'
    });
    oldDb.version(2).stores({ readingRecords: '[date+articleId], articleId', readingDays: 'date' });
    const fixtures = {
      articles: { id: 'v2-article', blocks: [{ type: 'p', text: selection }] },
      articleSummaries: {
        id: 'v2-article', kind: 'text', title: 'V2 article', wordCount: 4, progress: 0.5, createdAt: 10, updatedAt: 20
      },
      words: {
        word: 'sleep', entry: { word: 'sleep', senses: [{ pos: 'v.', meaning: '睡眠' }], tags: [], collins: 0, oxford: false, forms: ['sleep'] },
        contexts: [{ articleId: 'v2-article', articleTitle: 'V2 article', sentence: selection, addedAt: 15 }],
        savedAt: 15,
        srs: { due: 30, stability: 1, difficulty: 4, elapsedDays: 0, scheduledDays: 1, reps: 1, lapses: 0, state: 1 }
      },
      metadata: { key: 'reading-log-migrated' },
      readingRecords: { date: '2026-11-17', articleId: 'v2-article', words: 2 },
      readingDays: { date: '2026-11-17', words: 2 }
    };
    try {
      await oldDb.open();
      expect(oldDb.backendDB().version).toBe(20);
      for (const [name, record] of Object.entries(fixtures)) await oldDb.table(name).add(record);
    } finally {
      oldDb.close();
    }

    await db.open();
    expect(db.backendDB().version).toBe(130);
    for (const [name, record] of Object.entries(fixtures)) {
      const expected = name === 'words' ? { ...record, lastMarkedAt:15, updatedAt: fixtures.words.savedAt } : record;
      if (name === 'metadata') expect(await db.metadata.get(fixtures.metadata.key)).toEqual(expected);
      else expect(await db.table(name).toArray()).toEqual([expected]);
    }
    expect(await db.translations.count()).toBe(0);
    setAiSettings(settings);
    fetchMock.mockResolvedValue(completion());
    await translateText(selection);
    expect(await db.translations.get([selection, 'ai'])).toMatchObject({ text: translation });
  });
});
