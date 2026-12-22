import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DICTIONARY_CACHE_FILES,
  DICTIONARY_CACHE_TOTAL,
  countCachedDictionaryFiles,
  isCompleteDictionaryGeneration
} from './offline-dict-files';
import { downloadDictionary, offline, refreshDictionaryStatus } from './offline.svelte';

const BASE = document.baseURI;
const DICT_URLS = (files: string[]) => files.map((file) => new URL(`dict/${file}`, BASE).href);

function mockCaches(input: {
  generations: Record<string, string[]>;
  pointer?: string;
}) {
  const stores = new Map<string, Set<string>>(
    Object.entries(input.generations).map(([name, urls]) => [name, new Set(urls)])
  );
  const api = {
    has: vi.fn(async (name: string) => stores.has(name)),
    open: vi.fn(async (name: string) => {
      const store = stores.get(name);
      if (!store) throw new Error(`missing cache ${name}`);
      return { keys: async () => [...store].map((url) => ({ url })) };
    }),
    match: vi.fn(async (request: RequestInfo | URL, options?: { cacheName?: string }) => {
      if (!input.pointer) return undefined;
      const cacheName = options?.cacheName ?? '';
      const url = typeof request === 'string' ? request : request instanceof URL ? request.href : request.url;
      if (cacheName !== 'lo-dict' || !stores.has('lo-dict') || !url.endsWith('/dict/.active')) return undefined;
      return { text: async () => input.pointer! };
    })
  };
  vi.stubGlobal('caches', api);
  return api;
}

afterEach(() => {
  vi.unstubAllGlobals();
  offline.dictCached = 0;
});

describe('offline dictionary status', () => {
  it('counts base metadata, 26 base shards, ranked index, ext metadata and 26 ext shards', () => {
    expect(DICTIONARY_CACHE_TOTAL).toBe(55);
    expect(DICTIONARY_CACHE_FILES).toContain('meta.json');
    expect(DICTIONARY_CACHE_FILES).toContain('ranked.txt');
    expect(DICTIONARY_CACHE_FILES).toContain('ext/meta.json');
    expect(DICTIONARY_CACHE_FILES).toContain('z.json');
    expect(DICTIONARY_CACHE_FILES).toContain('ext/z.json');
    expect(new Set(DICTIONARY_CACHE_FILES).size).toBe(55);
    expect(offline.dictTotal).toBe(55);
  });

  it('counts same-named base and extension shards separately and ignores unrelated cache keys', () => {
    const baseUrl = new URL('dict/', BASE).href;
    const urls = [
      ...DICT_URLS(DICTIONARY_CACHE_FILES),
      new URL('dict/.version', BASE).href,
      new URL('dict/.active', BASE).href,
      new URL('dict/LICENSE', BASE).href,
      `${baseUrl}a.json?cache=bust`
    ];
    expect(countCachedDictionaryFiles(urls, BASE)).toBe(55);
    expect(countCachedDictionaryFiles(DICT_URLS(['a.json', 'ext/a.json', 'ranked.txt']), BASE)).toBe(3);
    expect(countCachedDictionaryFiles(DICT_URLS(['a.json']), BASE)).toBe(1);
    expect(countCachedDictionaryFiles(['not a url', ...DICT_URLS(['meta.json'])], BASE)).toBe(1);
    expect(isCompleteDictionaryGeneration(55)).toBe(true);
    expect(isCompleteDictionaryGeneration(54)).toBe(false);
  });

  it('reports 0 when no dictionary cache exists and resets stale counts', async () => {
    offline.dictCached = 26;
    mockCaches({ generations: {} });
    await refreshDictionaryStatus();
    expect(offline.dictCached).toBe(0);
  });

  it('reports a partial legacy cache without counting extension shards yet', async () => {
    mockCaches({
      generations: {
        'lo-dict': DICT_URLS(['meta.json', ...'abcdefghijklmnopqrstuvwxyz'.split('').map((s) => `${s}.json`)])
      }
    });
    await refreshDictionaryStatus();
    expect(offline.dictCached).toBe(27);
  });

  it('reports a complete active generation as 55 including meta, ranked and extension files', async () => {
    const generation = 'lo-dict-test-generation';
    mockCaches({
      generations: {
        'lo-dict': [new URL('dict/.active', BASE).href],
        [generation]: [
          ...DICT_URLS(DICTIONARY_CACHE_FILES.filter((file) => file.startsWith('a.json'))),
          ...DICT_URLS(DICTIONARY_CACHE_FILES.filter((file) => !file.startsWith('a.json'))),
          new URL('dict/.version', BASE).href
        ]
      },
      pointer: generation
    });
    await refreshDictionaryStatus();
    expect(offline.dictCached).toBe(55);
    expect(offline.dictCached).toBe(offline.dictTotal);
  });

  it('falls back to the legacy cache when the pointer names a missing generation', async () => {
    mockCaches({
      generations: {
        'lo-dict': DICT_URLS(['meta.json', 'a.json', 'ext/meta.json'])
      },
      pointer: 'lo-dict-missing'
    });
    await refreshDictionaryStatus();
    expect(offline.dictCached).toBe(3);
  });

  it('ignores an orphan generation cache when the legacy pointer cache is absent', async () => {
    mockCaches({
      generations: { 'lo-dict-other': DICT_URLS(DICTIONARY_CACHE_FILES) },
      pointer: 'lo-dict-other'
    });
    await refreshDictionaryStatus();
    expect(offline.dictCached).toBe(0);
  });

  it('reports 0 when the pointer names a missing generation and the legacy cache holds only the pointer', async () => {
    mockCaches({
      generations: { 'lo-dict': [new URL('dict/.active', BASE).href] },
      pointer: 'lo-dict-missing'
    });
    await refreshDictionaryStatus();
    expect(offline.dictCached).toBe(0);
  });

  it('uses the bundled desktop dictionary instead of browser cache storage', async () => {
    const desktopWindow = window as Window & { __TAURI_INTERNALS__?: unknown };
    desktopWindow.__TAURI_INTERNALS__ = {};
    try {
      const caches = mockCaches({ generations: { 'lo-dict': DICT_URLS(DICTIONARY_CACHE_FILES) } });
      offline.dictCached = 26;
      await refreshDictionaryStatus();
      expect(offline.dictCached).toBe(26);
      expect(caches.open).not.toHaveBeenCalled();
      await downloadDictionary();
      expect(offline.dictDownloading).toBe(false);
    } finally {
      delete desktopWindow.__TAURI_INTERNALS__;
    }
  });
});
