import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createArticle, getArticle, getHomeStats, getSavedWord } from '../../../lib';
import { db } from '../../../lib/db';
import {
  MOBILE_DICT_BASE_FILE,
  MOBILE_DICT_EXT_FILE,
  createMobileDictPack,
  isLookupWordSaved,
  parseDictPackBase,
  parseDictPackExt,
  recordMobileReadingCheckin,
  toggleLookupWordSaved,
  toMobileLookupInfo,
  type MobileDictPack
} from './MobileWordLookupSheet.svelte';

const ROOT = resolve(process.cwd());
const DIST_ANDROID = join(ROOT, 'dist-android');

const BASE_TEXT = [
  '#LO-DICT-BASE-V1',
  '#tags\tcet4,gk,ky',
  '#pos\tabbr.,n.,v.,vi.',
  '#F',
  'apples\tapple',
  'danced\tdance',
  'studied\tstudy',
  'went\tgo',
  '#E',
  "Apple\tˈæpəl\t2\t9\t1\x1f苹果公司",
  'apple\tˈæpəl\t5\t9\t1\x1f苹果',
  'be\t\t0\t0\t3\x1f是',
  'big\t\t0\t0\t1\x1f大的',
  'dance\t\t0\t0\t2\x1f跳舞',
  'danced\t\t0\t0\t跳舞（dance的过去式和过去分词）',
  "don't\t\t0\t0\t不要",
  'fix\tfɪks\t0\t0\t2\x1f修复',
  'go\tɡəʊ\t4\t13\t3\x1f去\x1e走',
  'realize\t\t0\t0\t2\x1f意识到',
  'run\t\t0\t0\t2\x1f跑',
  'state-of-the-art\t\t0\t0\t1\x1f前沿的',
  'study\tˈstʌdi\t5\t0\t1\x1f学习\x1e2\x1f研究',
  'was\t\t0\t0\tbe的过去式'
].join('\n');

const EXT_TEXT = JSON.stringify({
  version: 'test-v1',
  entries: {
    go: {
      word: 'go',
      collocations: [{ phrase: 'go home', meaning: '回家', pos: 'v.' }]
    },
    apple: {
      word: 'apple',
      examples: [{ en: 'An apple a day.', zh: '一天一苹果。', source: 'original' }]
    }
  }
});

function gzipChunks(text: string): Uint8Array[] {
  const bytes = new Uint8Array(gzipSync(Buffer.from(text, 'utf8')));
  const chunks: Uint8Array[] = [];
  for (let offset = 0; offset < bytes.length; offset += 24) {
    chunks.push(bytes.slice(offset, offset + 24));
  }
  return chunks;
}

/** 只暴露 ReadableStream 的分块 gzip 响应：若实现没有走流式解压而直接 arrayBuffer 会立刻失败。 */
function streamOnlyGzipResponse(text: string): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of gzipChunks(text)) controller.enqueue(chunk);
      controller.close();
    }
  });
  const fake = {
    ok: true,
    status: 200,
    body,
    arrayBuffer: () => Promise.reject(new Error('应通过 response.body 流式解压，而不是整包 arrayBuffer'))
  };
  return fake as unknown as Response;
}

function createPackFetch(calls: string[]): typeof fetch {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push(url);
    if (url.endsWith('/dict-pack/base.tsv.gz.bin')) return streamOnlyGzipResponse(BASE_TEXT);
    if (url.endsWith('/dict-pack/ext.json.gz.bin')) return streamOnlyGzipResponse(EXT_TEXT);
    return new Response('not found', { status: 404 });
  }) as unknown as typeof fetch;
}

let sequence = 0;
const activePacks: MobileDictPack[] = [];

function newPack(options: Parameters<typeof createMobileDictPack>[0] = {}): MobileDictPack {
  const pack = createMobileDictPack(options);
  activePacks.push(pack);
  return pack;
}

beforeEach(async () => {
  localStorage.clear();
  await db.words.clear();
  await db.readingDays.clear();
  await db.readingRecords.clear();
  await db.deviceReadingDays.clear();
});

afterEach(async () => {
  while (activePacks.length > 0) {
    const pack = activePacks.pop();
    if (pack) await pack.clearCache().catch(() => {});
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  await db.delete({ disableAutoOpen: false });
});

describe('离线压缩词典包解析（base.tsv.gz.bin + ext.json.gz.bin）', () => {
  it('词典资产后缀不以 .gz 结尾，避免 AAPT2 打包 APK 时自动解压改名', () => {
    expect(MOBILE_DICT_BASE_FILE.endsWith('.gz')).toBe(false);
    expect(MOBILE_DICT_EXT_FILE.endsWith('.gz')).toBe(false);
  });

  it('解析 #tags/#pos/#F/#E 段，还原词性、标签、词形与原大小写', () => {
    const parsed = parseDictPackBase(BASE_TEXT);
    expect(parsed.formatVersion).toBe('1');
    expect(parsed.tags).toEqual(['cet4', 'gk', 'ky']);
    expect(parsed.pos).toEqual(['abbr.', 'n.', 'v.', 'vi.']);
    expect(parsed.entryCount).toBe(14);

    expect(parsed.entries.get('apple')).toMatchObject({
      word: 'apple',
      phonetic: 'ˈæpəl',
      senses: [{ pos: 'n.', meaning: '苹果' }],
      tags: ['cet4', 'ky'],
      collins: 1,
      oxford: true
    });
    expect(parsed.entries.get('apple')?.forms).toEqual(expect.arrayContaining(['apple', 'apples']));

    expect(parsed.entries.get('Apple')).toMatchObject({ word: 'Apple', senses: [{ pos: 'n.', meaning: '苹果公司' }] });
    expect(parsed.originalCase.get('apple')).toBe('Apple');

    expect(parsed.entries.get('go')).toMatchObject({
      phonetic: 'ɡəʊ',
      senses: [{ pos: 'vi.', meaning: '去' }, { pos: '', meaning: '走' }],
      tags: ['ky'],
      collins: 5,
      oxford: true
    });
    expect(parsed.entries.get('go')?.forms).toContain('went');
    expect(parsed.folded.get('went')).toBe('go');
    expect(parsed.entries.get('state-of-the-art')?.senses).toEqual([{ pos: 'n.', meaning: '前沿的' }]);
  });

  it('解析合并后的扩展词典 JSON，同时兼容旧分片结构', () => {
    const parsed = parseDictPackExt(EXT_TEXT);
    expect(parsed.version).toBe('test-v1');
    expect(parsed.entryCount).toBe(2);
    expect(parsed.entries.get('go')?.collocations?.[0]?.phrase).toBe('go home');
    expect(parsed.lowerIndex.get('apple')).toBe('apple');

    const legacy = parseDictPackExt(JSON.stringify({ APP: { word: 'APP' } }));
    expect(legacy.entryCount).toBe(1);
    expect(legacy.lowerIndex.get('app')).toBe('APP');
  });
});

describe('MobileWordLookupSheet 离线秒查', () => {
  it('通过流式 gzip 解压加载 base/ext，查词与本项目桌面词典口径一致且不发外部请求', async () => {
    const calls: string[] = [];
    const pack = newPack({
      fetchImpl: createPackFetch(calls),
      dbName: `lo-mobile-dict-test-${++sequence}`,
      cache: false
    });

    const exact = await pack.lookup('apple');
    expect(exact).toMatchObject({
      query: 'apple',
      via: 'exact',
      source: 'dict-pack',
      entry: { word: 'apple', phonetic: 'ˈæpəl', senses: [{ pos: 'n.', meaning: '苹果' }] },
      ext: { word: 'apple', examples: [{ en: 'An apple a day.' }] }
    });

    const capitalized = await pack.lookup('Apple');
    expect(capitalized).toMatchObject({ via: 'exact', entry: { word: 'Apple' } });
    expect(capitalized.ext?.word).toBe('apple');

    const folded = await pack.lookup('apples');
    expect(folded).toMatchObject({ via: 'inflection', entry: { word: 'apple' } });

    const went = await pack.lookup('went');
    expect(went).toMatchObject({
      via: 'inflection',
      entry: { word: 'go', senses: [{ pos: 'vi.', meaning: '去' }, { pos: '', meaning: '走' }] },
      ext: { collocations: [{ phrase: 'go home', meaning: '回家', pos: 'v.' }] }
    });

    expect(await pack.lookup('danced')).toMatchObject({ via: 'inflection', entry: { word: 'dance' } });
    expect(await pack.lookup('studies')).toMatchObject({ via: 'rule', entry: { word: 'study' } });
    expect(await pack.lookup('don’t')).toMatchObject({ via: 'exact', entry: { word: "don't" } });
    expect(await pack.lookup('state‑of‑the‑art')).toMatchObject({
      via: 'exact',
      entry: { word: 'state-of-the-art' }
    });
    expect(await pack.lookup('中国')).toEqual({
      query: '中国',
      entry: null,
      ext: null,
      source: 'miss'
    });

    expect(calls.length).toBe(2);
    const expectedDir = new URL('./dict-pack/', document.baseURI).href;
    expect(pack.baseUrl).toBe(expectedDir);
    expect(calls).toEqual([`${expectedDir}base.tsv.gz.bin`, `${expectedDir}ext.json.gz.bin`]);
    expect(calls.every((url) => url.startsWith(expectedDir))).toBe(true);
    expect(calls.some((url) => /\/dict\/(?!-pack)/.test(url))).toBe(false);

    const info = toMobileLookupInfo(went);
    expect(info).toMatchObject({
      word: 'went',
      phonetic: '/ɡəʊ/',
      definition: 'vi. 去；走',
      source: 'dict-pack'
    });
    expect(info.ext?.collocations?.[0]?.phrase).toBe('go home');

    await pack.preload();
    await pack.lookup('apple');
    expect(calls.length).toBe(2);
    expect(pack.stats()).toMatchObject({ loaded: true, baseEntries: 14, extEntries: 2, fromCache: false });
  });

  it('冷启动优先读 IndexedDB 解压缓存，离线零网络也能秒查', async () => {
    const dbName = `lo-mobile-dict-test-${++sequence}`;
    const firstCalls: string[] = [];
    const first = newPack({
      fetchImpl: createPackFetch(firstCalls),
      dbName
    });
    await first.preload();
    expect(firstCalls.length).toBe(2);
    expect(first.stats().fromCache).toBe(false);

    const offlineFetch = vi.fn(async () => {
      throw new TypeError('离线：不应发起任何网络请求');
    }) as unknown as typeof fetch;
    const second = newPack({ fetchImpl: offlineFetch, dbName });
    const warm = await second.lookup('went');
    expect(warm).toMatchObject({
      via: 'inflection',
      entry: { word: 'go' },
      ext: { collocations: [{ phrase: 'go home' }] }
    });
    expect(offlineFetch).not.toHaveBeenCalled();
    expect(second.stats()).toMatchObject({ loaded: true, baseEntries: 14, extEntries: 2, fromCache: true });
  });

  it('预热后单次查词耗时小于 50ms', async () => {
    const calls: string[] = [];
    const pack = newPack({
      fetchImpl: createPackFetch(calls),
      cache: false
    });
    await pack.preload();
    const start = performance.now();
    const result = await pack.lookup('went');
    const elapsed = performance.now() - start;
    expect(result.entry?.word).toBe('go');
    expect(elapsed).toBeLessThan(50);
  });

  it.skipIf(!existsSync(join(DIST_ANDROID, 'dict-pack', 'base.tsv.gz.bin')))(
    '真实 dist-android/dict-pack 含 58,226 基础词并与扩展词典联动',
    async () => {
      const packDir = join(DIST_ANDROID, 'dict-pack');
      const offlineFetch = vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        const file = url.split('/').pop() ?? '';
        const body = readFileSync(join(packDir, file));
        return new Response(body, { status: 200 });
      }) as unknown as typeof fetch;
      const pack = newPack({
        baseUrl: 'https://appassets.learningos.local/dict-pack/',
        fetchImpl: offlineFetch,
        cache: false
      });
      await pack.preload();
      expect(pack.stats()).toMatchObject({ baseEntries: 58226, extEntries: 2144 });

      const consolidated = await pack.lookup('Consolidates');
      expect(consolidated).toMatchObject({ via: 'inflection', entry: { word: 'consolidate' } });
      expect(consolidated.entry?.senses.length).toBeGreaterThan(0);

      const start = performance.now();
      const ubiquitous = await pack.lookup('ubiquitous');
      expect(performance.now() - start).toBeLessThan(50);
      expect(ubiquitous.entry).toMatchObject({
        word: 'ubiquitous',
        phonetic: 'juːˈbɪkwɪtəs',
        senses: [{ pos: 'adj.', meaning: '无所不在的，到处存在的，普遍存在的' }]
      });

      const withExt = await pack.lookup('ability');
      expect(withExt.entry?.word).toBe('ability');
      expect(withExt.ext?.word).toBe('ability');
    }
  );
});

describe('离线查词联动生词本与阅读打卡', () => {
  it('加入/移除生词本写入真实词库并保留文章语境', async () => {
    const calls: string[] = [];
    const pack = newPack({ fetchImpl: createPackFetch(calls), cache: false });
    const hit = await pack.lookup('apples');
    expect(hit.entry?.word).toBe('apple');
    expect(await isLookupWordSaved('apple')).toBe(false);

    const saved = await toggleLookupWordSaved(
      hit.entry!,
      { articleId: 'art-1', articleTitle: 'Reading', sentence: 'An apple a day.' },
      true
    );
    expect(saved).toBe(true);
    expect(await isLookupWordSaved('APPLE')).toBe(true);
    const stored = await getSavedWord('apple');
    expect(stored?.entry.word).toBe('apple');
    expect(stored?.contexts[0]).toMatchObject({
      articleId: 'art-1',
      articleTitle: 'Reading',
      sentence: 'An apple a day.'
    });

    expect(await toggleLookupWordSaved(hit.entry!, {}, false)).toBe(false);
    expect(await isLookupWordSaved('apple')).toBe(false);
  });

  it('阅读打卡写入当日阅读词数与文章阅读进度，忽略无效输入', async () => {
    const article = await createArticle({
      title: 'Mobile reading',
      kind: 'text',
      blocks: [{ type: 'p', text: 'study '.repeat(120).trim() }]
    });
    const now = new Date(2026, 11, 29, 10, 0).getTime();

    const partial = await recordMobileReadingCheckin({
      articleId: article.id,
      wordsRead: 15,
      progress: 0.6,
      now
    });
    expect(partial).toEqual({ loggedWords: 15, progress: 0.6, markedRead: false });
    expect((await getArticle(article.id))?.progress).toBe(0.6);
    expect((await getHomeStats(now)).todayWordsRead).toBe(15);

    const finished = await recordMobileReadingCheckin({
      articleId: article.id,
      wordsRead: 10,
      progress: 0.95,
      now
    });
    expect(finished).toEqual({ loggedWords: 10, progress: 0.95, markedRead: true });
    expect((await getArticle(article.id))?.progress).toBe(0.95);
    expect((await getHomeStats(now)).todayWordsRead).toBe(25);

    const invalid = await recordMobileReadingCheckin({
      articleId: article.id,
      wordsRead: -3,
      progress: Number.NaN,
      now
    });
    expect(invalid).toEqual({ loggedWords: 0, progress: null, markedRead: false });
    expect((await getHomeStats(now)).todayWordsRead).toBe(25);
  });
});

describe('PDF.js 精简 CMap 加载核验', () => {
  it('移动端阅读视图不直接打包 pdfjs-dist，懒加载 PDF.js 时 cMapUrl 指向 ./pdfjs/cmaps/', () => {
    const readingView = readFileSync(join(ROOT, 'src/mobile/views/MobileReadingView.svelte'), 'utf8');
    expect(readingView).not.toMatch(/from\s+['"]pdfjs-dist['"]/);
    expect(readingView).not.toMatch(/import\(\s*['"]pdfjs-dist['"]\s*\)/);

    const readerViewPath = join(ROOT, 'src/mobile/views/MobileReaderView.svelte');
    if (existsSync(readerViewPath)) {
      const readerView = readFileSync(readerViewPath, 'utf8');
      expect(readerView).not.toMatch(/from\s+['"]pdfjs-dist['"]/);
      expect(readerView).toMatch(/import\(\s*['"]pdfjs-dist['"]\s*\)/);
      expect(readerView).toMatch(/cMapUrl:\s*['"]\.\/pdfjs\/cmaps\/['"]/);
      expect(readerView).toMatch(/cMapPacked:\s*true/);
      expect(readerView).toMatch(/useWasm:\s*false/);
    }

    const pdfLoader = readFileSync(join(ROOT, 'src/lib/import/pdf.ts'), 'utf8');
    expect(pdfLoader).not.toMatch(/^\s*import\s+[^;]*from\s+['"]pdfjs-dist['"]/m);
    expect(pdfLoader).toMatch(/import\(\s*['"]pdfjs-dist['"]\s*\)/);
    expect(pdfLoader).toMatch(/import\(\s*['"]pdfjs-dist\/build\/pdf\.worker\.min\.mjs\?url['"]\s*\)/);
    expect(pdfLoader).toMatch(/cMapUrl:\s*['"]\.\/pdfjs\/cmaps\/['"]/);
    expect(pdfLoader).toMatch(/cMapPacked:\s*true/);
    expect(pdfLoader).toMatch(/useWasm:\s*false/);
  });

  it('精简 CMap 规则只保留中英文必要编码，排除日韩冷门字库', async () => {
    const scriptUrl = pathToFileURL(join(ROOT, 'scripts/prepare-android-assets.mjs')).href;
    const mod = (await import(/* @vite-ignore */ scriptUrl)) as { PDF_CMAP_PATTERNS?: RegExp[] };
    const patterns = mod.PDF_CMAP_PATTERNS;
    expect(Array.isArray(patterns)).toBe(true);
    const matches = (name: string) => (patterns ?? []).some((pattern) => pattern.test(name));
    for (const required of [
      'UniGB-UCS2-H.bcmap',
      'UniGB-UTF16-H.bcmap',
      'GBK-EUC-H.bcmap',
      'GBK2K-H.bcmap',
      'B5-H.bcmap',
      'UniCNS-UCS2-H.bcmap',
      'Roman.bcmap',
      'LICENSE'
    ]) {
      expect(matches(required), `${required} 应被精简规则保留`).toBe(true);
    }
    for (const excluded of [
      'UniJIS-UTF16-H.bcmap',
      'KSCms-UHC-H.bcmap',
      'Adobe-Korea1-UCS2-H.bcmap',
      'UniGB-UTF32-H.bcmap'
    ]) {
      expect(matches(excluded), `${excluded} 不应进入安卓精简包`).toBe(false);
    }
  });

  it.skipIf(!existsSync(join(DIST_ANDROID, 'pdfjs', 'cmaps')))(
    'dist-android 仅带精简 CMap 且不包含桌面重资产',
    () => {
      const cmapDir = join(DIST_ANDROID, 'pdfjs', 'cmaps');
      const names = readdirSync(cmapDir);
      expect(names).toEqual(expect.arrayContaining(['UniGB-UTF16-H.bcmap', 'B5-H.bcmap', 'Roman.bcmap']));
      expect(names.some((name) => /UniJIS|KSC|Adobe-Korea/i.test(name))).toBe(false);
      expect(existsSync(join(DIST_ANDROID, 'pdfjs', 'standard_fonts'))).toBe(false);
      expect(existsSync(join(DIST_ANDROID, 'pdfjs', 'wasm'))).toBe(false);

      const collect = (dir: string): string[] => {
        const out: string[] = [];
        for (const name of readdirSync(dir)) {
          const full = join(dir, name);
          if (statSync(full).isDirectory()) out.push(...collect(full));
          else out.push(full.slice(DIST_ANDROID.length + 1).replaceAll('\\', '/'));
        }
        return out;
      };
      const all = collect(DIST_ANDROID);
      expect(all.some((path) => /\.(ogg|woff2?)$/i.test(path))).toBe(false);
      expect(all.some((path) => /ort-wasm/i.test(path) || /(^|\/)ort\//.test(path))).toBe(false);
      expect(all.some((path) => /(^|\/)ice\/voice\//.test(path))).toBe(false);
    }
  );
});
