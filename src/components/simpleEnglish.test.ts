import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cleanSimpleEnglish,
  clearSimpleEnglishCache,
  fetchSimpleEnglish,
  getCachedSimpleEnglish,
  getSimpleEnEnabled,
  hasSimpleEnglishAi,
  setSimpleEnEnabled,
  SIMPLE_EN_CACHE_KEY,
  SIMPLE_EN_ENABLED_KEY
} from './simpleEnglish';
import {
  getCachedEnSenses,
  getSavedWord,
  saveCachedEnSenses,
  saveWord,
  setAiSettings
} from '../lib';
import { db } from '../lib/db';

describe('simpleEnglish helper', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(async () => {
    localStorage.clear();
    clearSimpleEnglishCache();
    setAiSettings(null);
    await db.dictEnCache.clear();
    await db.words.clear();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('persists visibility preference with default true', () => {
    expect(getSimpleEnEnabled()).toBe(true);
    setSimpleEnEnabled(false);
    expect(localStorage.getItem(SIMPLE_EN_ENABLED_KEY)).toBe('0');
    expect(getSimpleEnEnabled()).toBe(false);
    setSimpleEnEnabled(true);
    expect(getSimpleEnEnabled()).toBe(true);
  });

  it('cleans markdown fences, bullets, quotes, headword prefixes and caps lines', () => {
    expect(
      cleanSimpleEnglish(
        '```text\n- **Consolidate**: "to join things together to make them stronger."\n- to make a position safer\n- extra third line\n```',
        'consolidate'
      )
    ).toBe('to join things together to make them stronger.\nto make a position safer');
  });

  it('stores entries in IndexedDB case-insensitively as plain sense lines', async () => {
    await saveCachedEnSenses('Abandon', 'to leave something behind forever', 'model-a');
    const stored = await getCachedEnSenses('  ABANDON  ');
    expect(stored).toMatchObject({
      word: 'abandon',
      source: 'ai',
      model: 'model-a',
      enSenses: [{ pos: '', meaning: 'to leave something behind forever' }]
    });
    expect(await db.dictEnCache.get('abandon')).toEqual(stored);
    expect(await getCachedEnSenses('abandon')).toEqual(stored);

    await saveCachedEnSenses('apple', [{ pos: 'n.', meaning: 'a round fruit' }]);
    expect((await getCachedEnSenses('apple'))?.enSenses).toEqual([
      { pos: 'n.', meaning: 'a round fruit' }
    ]);
  });

  it('migrates legacy localStorage cache entries into IndexedDB without overwriting newer ones', async () => {
    localStorage.setItem(
      SIMPLE_EN_CACHE_KEY,
      JSON.stringify({
        Legacy: { text: 'old and simple\nsecond line', updatedAt: 123 },
        newer: { text: 'stale entry', updatedAt: 500 }
      })
    );
    await saveCachedEnSenses('newer', 'existing newer text', 'model-x');

    const migrated = await getCachedEnSenses('legacy');
    expect(migrated).toMatchObject({
      word: 'legacy',
      source: 'ai',
      updatedAt: 123,
      enSenses: [
        { pos: '', meaning: 'old and simple' },
        { pos: '', meaning: 'second line' }
      ]
    });
    expect((await getCachedEnSenses('newer'))?.enSenses).toEqual([
      { pos: '', meaning: 'existing newer text' }
    ]);
    expect(localStorage.getItem(SIMPLE_EN_CACHE_KEY)).toBeNull();
  });

  it('returns cached text immediately without AI key or network calls', async () => {
    await saveCachedEnSenses('ephemeral', 'lasting for only a very short time');
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const result = await fetchSimpleEnglish({ word: 'ephemeral' });
    expect(result).toEqual({
      text: 'lasting for only a very short time',
      cached: true
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(getCachedSimpleEnglish('ephemeral')).toBe('lasting for only a very short time');
  });

  it('hydrates the synchronous memory cache from a migrated legacy entry', async () => {
    localStorage.setItem(
      SIMPLE_EN_CACHE_KEY,
      JSON.stringify({ migrated: { text: 'brought over from storage', updatedAt: 10 } })
    );
    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const result = await fetchSimpleEnglish({ word: 'migrated' });
    expect(result).toEqual({ text: 'brought over from storage', cached: true });
    expect(getCachedSimpleEnglish('migrated')).toBe('brought over from storage');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('throws no-key AiError when AI is not configured and cache misses', async () => {
    expect(hasSimpleEnglishAi()).toBe(false);
    await expect(fetchSimpleEnglish({ word: 'resilient' })).rejects.toMatchObject({
      code: 'no-key'
    });
  });

  it('streams AI response, writes IndexedDB, reads it back without network, and overwrites on forceRefresh', async () => {
    setAiSettings({
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-test-123',
      model: 'test-model'
    });
    expect(hasSimpleEnglishAi()).toBe(true);

    const sseBody = (text: string) =>
      [
        `data: {"choices":[{"delta":{"content":${JSON.stringify(text)}}}]}`,
        'data: [DONE]'
      ].join('\n');

    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(sseBody('to bounce back quickly after hard times'), {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' }
        })
      )
      .mockResolvedValueOnce(
        new Response(sseBody('able to recover fast from difficult events'), {
          status: 200,
          headers: { 'Content-Type': 'text/event-stream' }
        })
      );
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const deltas: string[] = [];
    const first = await fetchSimpleEnglish({
      word: 'resilient',
      sentence: 'Kids are often more resilient than adults think.',
      senses: [{ pos: 'adj.', meaning: '有韧性的；能迅速恢复的' }],
      articleId: 'art-1',
      onDelta: (partial) => deltas.push(partial)
    });

    expect(first).toEqual({
      text: 'to bounce back quickly after hard times',
      cached: false
    });
    expect(deltas.length).toBeGreaterThanOrEqual(1);
    expect(deltas[deltas.length - 1]).toBe('to bounce back quickly after hard times');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(await db.dictEnCache.get('resilient')).toMatchObject({
      word: 'resilient',
      source: 'ai',
      model: 'test-model',
      enSenses: [{ pos: '', meaning: 'to bounce back quickly after hard times' }]
    });

    // Second lookup hits IndexedDB without calling fetch again, even after memory is cleared.
    clearSimpleEnglishCache();
    const second = await fetchSimpleEnglish({ word: 'Resilient' });
    expect(second).toEqual({
      text: 'to bounce back quickly after hard times',
      cached: true
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // forceRefresh bypasses cache, requests again and overwrites the stored record.
    const third = await fetchSimpleEnglish({ word: 'resilient', forceRefresh: true });
    expect(third).toEqual({
      text: 'able to recover fast from difficult events',
      cached: false
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect((await getCachedEnSenses('resilient'))?.enSenses).toEqual([
      { pos: '', meaning: 'able to recover fast from difficult events' }
    ]);
  });

  it('backfills enSenses into an existing saved word that has none', async () => {
    await saveWord(
      {
        word: 'resilient',
        senses: [{ pos: 'adj.', meaning: '有韧性的' }],
        tags: [],
        collins: 0,
        oxford: false,
        forms: ['resilient']
      },
      { articleId: 'art-1', articleTitle: 'Article', sentence: 'Kids are resilient.' }
    );

    await saveCachedEnSenses('resilient', 'able to recover quickly', 'model-z');
    const saved = await getSavedWord('resilient');
    expect(saved?.entry.enSenses).toEqual([{ pos: '', meaning: 'able to recover quickly' }]);
    expect(saved?.entry.enSource).toBe('ai');
  });
});
