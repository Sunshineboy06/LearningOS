import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lookupWithLearnerDetails, matchContextSense } from './context-sense';
import { clearLearnerExtCache, getDictLearnerMeta, lookupLearnerExtension } from './learner-ext';

function createMemoryCacheStorage() {
  const stores = new Map<string, Map<string, Response>>();
  return {
    async open(name: string) {
      let bucket = stores.get(name);
      if (!bucket) {
        bucket = new Map();
        stores.set(name, bucket);
      }
      return {
        async match(url: string) {
          const hit = bucket!.get(url);
          return hit ? hit.clone() : undefined;
        },
        async put(url: string, res: Response) {
          bucket!.set(url, res.clone());
        }
      };
    }
  };
}

function loadBuiltBaseShard(ch: string) {
  return JSON.parse(readFileSync(resolve('public/dict', `${ch}.json`), 'utf8'));
}

function loadBuiltExtShard(ch: string) {
  return JSON.parse(readFileSync(resolve('public/dict/ext', `${ch}.json`), 'utf8'));
}

function loadBuiltExtMeta() {
  return JSON.parse(readFileSync(resolve('public/dict/ext/meta.json'), 'utf8'));
}

let origFetch: typeof globalThis.fetch;
let origCaches: unknown;

beforeEach(() => {
  localStorage.clear();
  clearLearnerExtCache();
  origFetch = globalThis.fetch;
  origCaches = (globalThis as { caches?: unknown }).caches;
});

afterEach(() => {
  globalThis.fetch = origFetch;
  (globalThis as { caches?: unknown }).caches = origCaches;
  clearLearnerExtCache();
  vi.restoreAllMocks();
});

describe('learner extension on-demand loading & offline cache (J05)', () => {
  it('lazily loads only the requested letter shard and reuses memory cache', async () => {
    const requestedUrls: string[] = [];
    (globalThis as { caches?: unknown }).caches = createMemoryCacheStorage();
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      requestedUrls.push(url);
      if (url.endsWith('/dict/ext/meta.json')) {
        return Response.json(loadBuiltExtMeta());
      }
      const m = url.match(/\/dict\/ext\/([a-z])\.json$/);
      if (m) return Response.json(loadBuiltExtShard(m[1]));
      return new Response(null, { status: 404 });
    }) as typeof fetch;

    const extA = await lookupLearnerExtension('address');
    expect(extA?.collocations?.some((c) => c.phrase.includes('address'))).toBe(true);
    expect(requestedUrls.some((u) => u.endsWith('/dict/ext/a.json'))).toBe(true);
    expect(requestedUrls.some((u) => u.endsWith('/dict/ext/r.json'))).toBe(false);

    // Second lookup in 'a' shard must hit memory cache without extra network fetch
    const countBefore = requestedUrls.length;
    const extA2 = await lookupLearnerExtension('accurate');
    expect(extA2?.collocations?.length).toBeGreaterThan(0);
    expect(requestedUrls.length).toBe(countBefore);

    const meta = await getDictLearnerMeta();
    expect(meta?.version).toMatch(/^ext-[0-9a-f]{12}$/);
    expect(meta?.coverage?.highFreq889Covered).toBeGreaterThanOrEqual(870);
  });

  it('falls back to Cache API when offline and gracefully returns null for uncached shards', async () => {
    (globalThis as { caches?: unknown }).caches = createMemoryCacheStorage();
    let online = true;

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      if (!online) throw new TypeError('NetworkError when attempting to fetch resource');
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith('/dict/ext/a.json')) return Response.json(loadBuiltExtShard('a'));
      const baseMatch = url.match(/\/dict\/([a-z])\.json$/);
      if (baseMatch) return Response.json(loadBuiltBaseShard(baseMatch[1]));
      return new Response(null, { status: 404 });
    }) as typeof fetch;

    // Warm 'a' extension shard while online
    const warmed = await lookupLearnerExtension('approach');
    expect(warmed?.collocations?.length).toBeGreaterThan(0);

    // Simulate page reload (in-memory shards cleared) + network offline
    clearLearnerExtCache();
    online = false;

    const cachedAfterOffline = await lookupLearnerExtension('address');
    expect(cachedAfterOffline?.collocations?.length).toBeGreaterThan(0);

    // Uncached 'r' extension shard returns null without throwing
    const uncached = await lookupLearnerExtension('record');
    expect(uncached).toBeNull();
  });

  it('matches context senses accurately for collocations, slash variants, heteronyms, and case distinctions', async () => {
    (globalThis as { caches?: unknown }).caches = createMemoryCacheStorage();
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const extMatch = url.match(/\/dict\/ext\/([a-z])\.json$/);
      if (extMatch) return Response.json(loadBuiltExtShard(extMatch[1]));
      const baseMatch = url.match(/\/dict\/([a-z])\.json$/);
      if (baseMatch) return Response.json(loadBuiltBaseShard(baseMatch[1]));
      if (url.endsWith('/dict/ext/meta.json')) return Response.json(loadBuiltExtMeta());
      return new Response(null, { status: 404 });
    }) as typeof fetch;

    // 1. 'address' verb vs noun collocation
    const addrVerb = await lookupWithLearnerDetails('address', {
      sentence: 'We need to address a problem before finals week.',
      includeAiContext: false
    });
    expect(addrVerb.entry?.word).toBe('address');
    expect(addrVerb.contextMatch?.sense.pos).toMatch(/^v/);
    expect(addrVerb.contextMatch?.confidence).toBe('high');

    const addrNoun = await lookupWithLearnerDetails('address', {
      sentence: 'Please double-check your postal address.',
      includeAiContext: false
    });
    expect(addrNoun.contextMatch?.sense.pos).toMatch(/^n/);

    // 2. Slash-expanded collocations ('accurate data / prediction', 'alleviate poverty / traffic congestion')
    const acc = await lookupWithLearnerDetails('accurate', {
      sentence: 'Clean instruments gave an accurate prediction of rainfall.',
      includeAiContext: false
    });
    expect(acc.contextMatch?.matchedCollocation?.phrase).toContain('accurate');
    expect(acc.contextMatch?.confidence).toBe('high');

    const allev = await lookupWithLearnerDetails('alleviate', {
      sentence: 'Subway expansion helps alleviate traffic congestion downtown.',
      includeAiContext: false
    });
    expect(allev.contextMatch?.matchedCollocation?.phrase).toContain('alleviate');

    // 3. Heteronym POS pronunciation matching ('record' noun vs verb)
    const recNoun = await lookupWithLearnerDetails('record', {
      sentence: 'She set a record in the regional competition.',
      includeAiContext: false
    });
    expect(recNoun.contextMatch?.sense.pos).toMatch(/^n/);
    expect(recNoun.contextMatch?.matchedPronunciation?.ipa).toMatch(/ˈrek/);

    const recVerb = await lookupWithLearnerDetails('record', {
      sentence: 'Students often record a lecture to review details later.',
      includeAiContext: false
    });
    expect(recVerb.contextMatch?.sense.pos).toMatch(/^v/);
    expect(recVerb.contextMatch?.matchedPronunciation?.ipa).toMatch(/rɪˈkɔːd/);

    // 4. Case distinction ('Polish' vs 'polish')
    const polCap = matchContextSense(
      {
        word: 'polish',
        phonetic: 'ˈpɒlɪʃ',
        senses: [
          { pos: 'v.', meaning: '擦亮；润色' },
          { pos: 'adj.', meaning: '波兰的；波兰语的' }
        ],
        tags: [],
        collins: 3,
        oxford: false,
        forms: []
      },
      'She is studying Polish literature this semester.'
    );
    expect(polCap?.sense.meaning).toContain('波兰');
    expect(polCap?.confidence).toBe('high');

    const polLower = matchContextSense(
      {
        word: 'polish',
        phonetic: 'ˈpɒlɪʃ',
        senses: [
          { pos: 'v.', meaning: '擦亮；润色' },
          { pos: 'adj.', meaning: '波兰的；波兰语的' }
        ],
        tags: [],
        collins: 3,
        oxford: false,
        forms: []
      },
      'Remember to polish your essay before Friday.'
    );
    expect(polLower?.sense.meaning).toContain('润色');
    expect(polLower?.confidence).toBe('high');
  });
});
