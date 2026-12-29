import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  chooseVocabGoals,
  getSavedWord,
  getVocabBookToday,
  getVocabBookWords,
  installDictionaryProvider,
  learnVocabBookWord,
  lookup,
  lookupLearnerExtension
} from '../../../lib';
import { db } from '../../../lib/db';
import {
  createMobileDictionaryProvider,
  createMobileDictPack
} from '../reader/mobileDictPack';

const ROOT = resolve(process.cwd());
const PACK_DIR = join(ROOT, 'dist-android', 'dict-pack');
const hasPack = existsSync(join(PACK_DIR, 'base.tsv.gz.bin'));

function createTestPack() {
  const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const file = url.split('/').pop() ?? '';
    if (file !== 'base.tsv.gz.bin' && file !== 'ext.json.gz.bin') {
      return new Response('not found', { status: 404 });
    }
    return new Response(readFileSync(join(PACK_DIR, file)), { status: 200 });
  }) as unknown as typeof fetch;
  return createMobileDictPack({
    baseUrl: 'https://appassets.learningos.local/dict-pack/',
    fetchImpl,
    cache: false
  });
}

describe.skipIf(!hasPack)('安卓压缩词典接入桌面词书体系', () => {
  beforeEach(async () => {
    await Promise.all([
      db.vocabBooks.clear(),
      db.metadata.clear(),
      db.words.clear(),
      db.wordTombstones.clear(),
      db.timelineEvents.clear(),
      db.dictEnCache.clear()
    ]);
    await installDictionaryProvider(createMobileDictionaryProvider(createTestPack()));
  });

  afterEach(async () => {
    await installDictionaryProvider(null);
  });

  it('今日新词使用电脑端词书顺序与 ECDICT 完整释义、音标与词性', async () => {
    await chooseVocabGoals(['cet4']);
    const today = await getVocabBookToday();
    expect(today.book?.id).toBe('cet4-frequency');
    expect(today.book?.title).toBe('四级真题高频词');
    expect(today.newWords.length).toBe(10);
    expect(today.newWords[0].word).toBe('online');

    const entry = today.newWords[0].entry;
    expect(entry.word).toBe('online');
    expect(entry.phonetic).toBeTruthy();
    expect(entry.senses.length).toBeGreaterThan(0);
    expect(entry.senses.every((sense) => sense.meaning.trim().length > 0)).toBe(true);
    expect(entry.forms).toContain('online');
    expect(today.newWords[0].meta.difficulty).toBeTruthy();
    expect(today.newWords[0].meta.rank).toBeGreaterThan(0);
  });

  it('快速选词接口分页返回词书单词、Meta 与中文释义，并按已背状态筛选', async () => {
    await chooseVocabGoals(['cet4']);
    const page = await getVocabBookWords('cet4-frequency', { limit: 5 });
    expect(page.total).toBe(527);
    expect(page.items).toHaveLength(5);
    expect(page.items[0].word).toBe('online');
    expect(page.items[0].entry.senses[0].meaning.length).toBeGreaterThan(0);
    expect(page.items[0].order).toBe(1);
    expect(page.items[0].meta.cefr).toBeTruthy();

    const searched = await getVocabBookWords('cet4-frequency', { query: 'accord', limit: 5 });
    expect(searched.items.map((item) => item.word)).toContain('accord');

    await learnVocabBookWord('online', 3);
    const learned = await getVocabBookWords('cet4-frequency', { status: 'learned', limit: 20 });
    expect(learned.items.map((item) => item.word)).toContain('online');
    const unlearned = await getVocabBookWords('cet4-frequency', {
      status: 'unlearned',
      query: 'online',
      limit: 20
    });
    expect(unlearned.items.map((item) => item.word)).not.toContain('online');

    const stored = await getSavedWord('online');
    expect(stored?.memorized).toBe(true);
    expect(stored?.entry.senses.length).toBeGreaterThan(0);
  });

  it('查词与词典拓展（搭配、例句、派生词）同样走压缩词典包', async () => {
    const hit = await lookup('ubiquitous');
    expect(hit.entry?.word).toBe('ubiquitous');
    expect(hit.entry?.senses[0]?.meaning).toContain('无所不在');

    const inflected = await lookup('Consolidates');
    expect(inflected.via).toBe('inflection');
    expect(inflected.entry?.word).toBe('consolidate');

    const ext = await lookupLearnerExtension('ability');
    expect(ext?.derivations?.length ?? 0).toBeGreaterThan(0);
    const appExt = await lookupLearnerExtension('APP');
    expect(appExt?.collocations?.length ?? 0).toBeGreaterThan(0);
    expect(appExt?.examples?.length ?? 0).toBeGreaterThan(0);
  });
});
