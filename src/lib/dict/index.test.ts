import { readFile } from 'node:fs/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../db';
import { saveWord } from '../words';
import { deleteCachedEnSenses, getCachedEnSenses, lookup, saveCachedEnSenses } from './index';

const fixture = {
  a: {
    e: {
      Apple: ['ˈæpəl', [['n.', '苹果公司']], [], 0],
      apple: ['ˈæpəl', [['n.', '苹果']], ['gk'], 9],
      admin: ['', ['管理'], [], 0]
    },
    f: { apple: 'admin' }
  },
  b: { e: { be: ['', ['是'], [], 0], big: ['', ['大的'], [], 0] }, f: {} },
  d: {
    e: {
      dance: ['', ['跳舞'], [], 0],
      'dance-base-missing': ['', ['dance-missing的过去式'], [], 0, ['dance-missing']],
      danced: ['', ['跳舞（dance的过去式和过去分词）'], [], 0],
      "don't": ['', ['不要'], [], 0]
    },
    f: { danced: 'dance' }
  },
  f: { e: { fix: ['', ['修复'], [], 0] }, f: {} },
  g: {
    e: {
      go: [
        'ɡəʊ',
        [['vi.', '去'], '走'],
        ['zk'],
        13,
        ['going', 'went', 'gone'],
        [['v.', 'change location; move, travel, or proceed']]
      ]
    },
    f: {}
  },
  r: { e: { run: ['', ['跑'], [], 0], realize: ['', ['意识到'], [], 0] }, f: {} },
  s: { e: { 'state-of-the-art': ['', ['前沿的'], [], 0], study: ['', ['学习'], [], 0] }, f: {} },
  u: { e: { USA: ['', ['美国'], [], 0] }, f: {} },
  w: { e: {
    was: ['', ['be的过去式'], [], 0, ['be']],
    'was-example': ['', ['be的过去式', '独立释义'], [], 0, ['be']]
  }, f: { went: 'go' } },
  x: { e: {}, f: {} }
};

function setBase(path: string) {
  const base = document.createElement('base');
  base.href = `https://reader.example/${path}/`;
  document.head.prepend(base);
}

function fixtureFetch(url: URL): Promise<Response> {
  const letter = url.pathname.split('/').pop()?.[0];
  const shard = Object.hasOwn(fixture, letter ?? '') ? fixture[letter as keyof typeof fixture] : null;
  return Promise.resolve(shard ? Response.json(shard) : new Response(null, { status: 404 }));
}

describe('dictionary lookup', () => {
  const fetchMock = vi.fn(fixtureFetch);
  let baseIndex = 0;

  beforeEach(async () => {
    setBase(`app/test-${baseIndex++}`);
    fetchMock.mockClear();
    vi.stubGlobal('fetch', fetchMock);
    localStorage.clear();
    await db.dictEnCache.clear();
    await db.words.clear();
  });

  afterEach(() => {
    document.head.querySelector('base')?.remove();
    vi.unstubAllGlobals();
  });

  it('preserves exact and folded entries with independent glosses', async () => {
    expect(await lookup('Apple')).toMatchObject({ query: 'Apple', via: 'exact', entry: { word: 'Apple' } });
    expect(await lookup('APPLE')).toMatchObject({
      query: 'APPLE', via: 'lowercase', entry: { word: 'apple', oxford: true, collins: 1, forms: ['apple'] }
    });
    expect(await lookup('usa')).toMatchObject({ via: 'lowercase', entry: { word: 'USA' } });
    expect(fetchMock.mock.calls[0][0].href).toBe('https://reader.example/app/test-0/dict/a.json');
  });

  it('follows an inflection across shards and de-duplicates concurrent shard requests', async () => {
    const [one, two] = await Promise.all([lookup('went'), lookup('WENT')]);
    expect(one).toMatchObject({
      query: 'went',
      via: 'inflection',
      entry: {
        word: 'go',
        phonetic: 'ɡəʊ',
        senses: [{ pos: 'vi.', meaning: '去' }, { pos: '', meaning: '走' }],
        enSenses: [{ pos: 'v.', meaning: 'change location; move, travel, or proceed' }],
        forms: ['go', 'going', 'went', 'gone']
      }
    });
    expect(two.entry).toEqual(one.entry);
    expect(fetchMock.mock.calls.map(([url]) => url.pathname.split('/').at(-1))).toEqual(['w.json', 'g.json']);
    await lookup('went');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['apples', 'apple'],
    ['fixes', 'fix'],
    ['studies', 'study'],
    ['studied', 'study'],
    ['dancing', 'dance'],
    ['running', 'run'],
    ['bigger', 'big'],
    ['biggest', 'big'],
    ['Apple’s', 'apple'],
    ['realise', 'realize'],
    ['realising', 'realize']
  ])('resolves %s with suffix and spelling rules', async (query, headword) => {
    expect(await lookup(query)).toMatchObject({ query, via: 'rule', entry: { word: headword } });
  });

  it('normalizes surrounding punctuation and typographic token characters without changing the query', async () => {
    expect(await lookup('“-apple-”')).toEqual({ query: '“-apple-”', entry: null });
    expect(await lookup('’--apple--’')).toMatchObject({ query: '’--apple--’', entry: { word: 'apple' } });
    expect(await lookup('don’t')).toMatchObject({ query: 'don’t', entry: { word: "don't" } });
    expect(await lookup('state‑of‑the‑art')).toMatchObject({
      query: 'state‑of‑the‑art', entry: { word: 'state-of-the-art' }
    });
  });

  it('returns null for unknown words and skips invalid tokens', async () => {
    expect(await lookup('xylophonic')).toEqual({ query: 'xylophonic', entry: null });
    expect(await lookup('中国')).toEqual({ query: '中国', entry: null });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries a shard after an HTTP failure', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }));
    expect(await lookup('apple')).toEqual({ query: 'apple', entry: null });
    expect(await lookup('apple')).toMatchObject({ via: 'exact', entry: { word: 'apple' } });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('retries only the failed target shard after a fetch rejection during cross-shard lookup', async () => {
    fetchMock.mockImplementationOnce(fixtureFetch).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(await lookup('went')).toEqual({ query: 'went', entry: null });
    expect(await lookup('went')).toMatchObject({ via: 'inflection', entry: { word: 'go' } });
    expect(fetchMock.mock.calls.map(([url]) => url.pathname.split('/').at(-1))).toEqual(['w.json', 'g.json', 'g.json']);
  });

  it('uses a lemma named by the gloss and present among the source forms without a forward index', async () => {
    expect(await lookup('was')).toMatchObject({ query: 'was', via: 'inflection', entry: { word: 'be' } });
    expect(await lookup('was-example')).toMatchObject({ via: 'exact', entry: { word: 'was-example' } });
  });

  it('accepts a forward index without a reverse form on the surface entry', async () => {
    expect(await lookup('danced')).toMatchObject({ via: 'inflection', entry: { word: 'dance' } });
  });

  it('keeps the surface entry when the named lemma is missing or its shard request fails', async () => {
    expect(await lookup('dance-base-missing')).toMatchObject({ via: 'exact', entry: { word: 'dance-base-missing' } });
    fetchMock.mockImplementationOnce(fixtureFetch).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(await lookup('was')).toMatchObject({ via: 'exact', entry: { word: 'was' } });
    expect(await lookup('was')).toMatchObject({ via: 'inflection', entry: { word: 'be' } });
  });

  it('uses persisted AI enSenses as fallback while keeping dictionary enSenses authoritative', async () => {
    const dictHit = await lookup('go');
    expect(dictHit.entry?.enSource).toBe('dict');

    await saveCachedEnSenses('apple', 'a round fruit\na tech company', 'test-model');
    const cachedHit = await lookup('Apple');
    expect(cachedHit).toMatchObject({
      query: 'Apple',
      via: 'exact',
      entry: {
        word: 'Apple',
        enSource: 'ai',
        enSenses: [
          { pos: '', meaning: 'a round fruit' },
          { pos: '', meaning: 'a tech company' }
        ]
      }
    });

    // Dictionary-provided English senses are not replaced by the local cache.
    await saveCachedEnSenses('go', 'should not replace dictionary senses');
    expect((await lookup('go')).entry?.enSenses).toEqual([
      { pos: 'v.', meaning: 'change location; move, travel, or proceed' }
    ]);

    await deleteCachedEnSenses('apple');
    expect(await getCachedEnSenses('apple')).toBeUndefined();
    const afterDelete = await lookup('apple');
    expect(afterDelete.entry?.enSenses).toBeUndefined();
    expect(afterDelete.entry?.enSource).toBeUndefined();
  });

  it('writes enSenses back into a saved word without overwriting existing ones', async () => {
    await saveWord(
      { word: 'apple', senses: [{ pos: 'n.', meaning: '苹果' }], tags: [], collins: 1, oxford: true, forms: ['apple'] },
      { articleId: 'art-1', articleTitle: 'Article', sentence: 'An apple a day.' }
    );
    await saveCachedEnSenses('apple', [{ pos: '', meaning: 'a round fruit' }], 'm1');
    expect((await db.words.get('apple'))?.entry.enSenses).toEqual([
      { pos: '', meaning: 'a round fruit' }
    ]);
    expect((await db.words.get('apple'))?.entry.enSource).toBe('ai');

    await saveWord(
      { word: 'go', senses: [{ pos: 'vi.', meaning: '去' }], tags: [], collins: 1, oxford: true, forms: ['go'] },
      { articleId: 'art-1', articleTitle: 'Article', sentence: 'Let us go.' }
    );
    await db.words.update('go', {
      entry: {
        word: 'go',
        senses: [{ pos: 'vi.', meaning: '去' }],
        enSenses: [{ pos: 'v.', meaning: 'dictionary sense' }],
        enSource: 'dict',
        tags: [],
        collins: 1,
        oxford: true,
        forms: ['go']
      }
    });
    await saveCachedEnSenses('go', 'cached sense', 'm1');
    expect((await db.words.get('go'))?.entry.enSenses).toEqual([
      { pos: 'v.', meaning: 'dictionary sense' }
    ]);
  });

  it('reads the real ECDICT artifacts through the same relative shard fetch path', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: URL) => {
      const file = url.pathname.split('/').at(-1);
      const contents = await readFile(`public/dict/${file}`, 'utf8');
      return new Response(contents);
    }));
    const inflected = await lookup('Consolidates');
    expect(inflected).toMatchObject({ via: 'inflection', entry: { word: 'consolidate' } });
    expect(inflected.entry?.forms).toContain('consolidating');
    expect(inflected.entry?.enSenses?.length).toBeGreaterThan(0);
    expect(inflected.entry?.enSenses?.[0]).toEqual({ pos: 'v.', meaning: 'unite into one' });
    expect(await lookup('Consolidated')).toMatchObject({ via: 'lowercase', entry: { word: 'consolidated' } });
    expect(await lookup('went')).toMatchObject({ via: 'inflection', entry: { word: 'go' } });
    expect(await lookup('studies')).toMatchObject({ via: 'inflection', entry: { word: 'study' } });
    expect(await lookup('Studies')).toMatchObject({ via: 'inflection', entry: { word: 'study' } });
    expect(await lookup('better')).toMatchObject({ via: 'exact', entry: { word: 'better' } });
    expect(await lookup('data')).toMatchObject({ via: 'exact', entry: { word: 'data' } });
  });
});
