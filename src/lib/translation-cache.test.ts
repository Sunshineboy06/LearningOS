import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { explainInContext, setAiSettings } from './ai';
import Dexie from 'dexie';
import { clearBilingualCache, getCachedBilingual, translateBilingualStream } from './bilingual';
import { cloneAndAlignTranslateArticle, reconstructAlignedSourceText } from './page-alignment';
import { createArticle } from './articles';
import { exportBackupJson, importBackupJson } from './backup';
import { pending } from './storage/outbox';
import { migrate, stop, synchronize } from './storage/replicate';
import { db } from './db';
import { translateText } from './translate';

const settings = { baseUrl: 'https://ai.example.test/v1', apiKey: 'test-key', model: 'model-a' };
const first = 'Learning takes practice.';
const second = 'Repetition helps.';
const page = first + '\n\n' + second;
const translated = '学习需要练习。\n\n重复有帮助。';
const request = vi.fn<typeof fetch>();
function respond(content: string) {
  return Response.json({ choices: [{ message: { content }, finish_reason: 'stop' }] });
}
function stream(content: string) {
  return new Response('data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\n\ndata: [DONE]\n\n',
    { headers: { 'Content-Type': 'text/event-stream' } });
}
function run(sourceText: string, scope = 'aligned-page:1', articleId = 'original') {
  return translateBilingualStream({ articleId, scope, sourceText });
}

beforeEach(async () => {
  localStorage.clear();
  setAiSettings(settings);
  request.mockReset().mockImplementation(async (_, init) => {
    const body = JSON.parse(String(init?.body));
    if (body.stream) return stream(body.messages[1].content.includes(second) ? translated : '学习需要练习。');
    return respond(JSON.stringify({ translation: '学习需要练习。', meaning: '练习' }));
  });
  vi.stubGlobal('fetch', request);
  await db.open();
});
afterEach(async () => {
  vi.unstubAllGlobals();
  localStorage.clear();
  await db.delete();
});

it('A reuses an aligned page across block and page scopes and a copy', async () => {
  await run(page);
  const block = await run(first, 'block:0', 'copy');
  await run(page, 'page:1');
  expect(request).toHaveBeenCalledTimes(1);
  expect(block.translatedText).toBe('学习需要练习。');
});

it('B reuses a page paragraph in selection translation', async () => {
  await run(page);
  const result = await translateText(first);
  expect(request).toHaveBeenCalledTimes(1);
  expect(result).toEqual({ engine: 'ai', text: '学习需要练习。', cached: true, notes: [] });
});

it('B reuses an AI selection in the bilingual reader', async () => {
  await translateText(first);
  await run(first, 'block:1');
  expect(request).toHaveBeenCalledTimes(1);
});

it('C reuses a meaning for the same word and sentence', async () => {
  const meaning = await explainInContext('practice', first);
  expect(await explainInContext('practice', first)).toEqual(meaning);
  expect(request).toHaveBeenCalledTimes(1);
});

it('A assembles blocks in source order and persists the cached page with events', async () => {
  request.mockResolvedValueOnce(stream('重复有帮助。'));
  await run(second, 'block:2');
  await run(first, 'block:1');
  request.mockClear();
  const onEvent = vi.fn(), onDelta = vi.fn();
  const hit = await translateBilingualStream({
    articleId: 'copy', scope: 'aligned-page:3', sourceText: 'Learning   takes practice.\r\n \r\n' + second,
    onEvent, onDelta
  });
  expect(hit.translatedText).toBe(translated);
  expect(await db.bilingualTranslations.get(hit.key)).toEqual(hit);
  expect(onEvent.mock.calls.map(([e]) => [e.type, e.cached])).toEqual([
    ['start', true], ['segment', true], ['done', true]
  ]);
  expect(onDelta).toHaveBeenCalledWith(translated, translated);
  expect(request).not.toHaveBeenCalled();
});

it('A falls back across providers, force bypasses both caches and the matching model wins', async () => {
  await run(first);
  setAiSettings({ ...settings, model: 'model-b', baseUrl: 'https://second.example.test/v1' });
  expect((await run(first)).model).toBe('model-a');
  expect((await run(first, 'page:2')).model).toBe('model-a');
  expect(request).toHaveBeenCalledOnce();
  request.mockResolvedValueOnce(stream('强制重译'));
  const fresh = await translateBilingualStream({ articleId: 'original', scope: 'aligned-page:1', sourceText: first, force: true });
  expect(fresh).toMatchObject({ model: 'model-b', translatedText: '强制重译' });
  expect((await run(first, 'block:2')).translatedText).toBe('强制重译');
  setAiSettings(settings);
  expect((await run(first, 'block:3')).translatedText).toBe('学习需要练习。');
  expect(request).toHaveBeenCalledTimes(2);
});

it('A skips mismatched pairs, ignores incomplete hits and invalidates old pairs on refresh', async () => {
  request.mockResolvedValueOnce(stream('错误合并'));
  await run(page);
  expect(await db.translationParagraphs.count()).toBe(0);
  await run(first, 'block:0');
  expect(await getCachedBilingual('copy', 'page:3', page, 'en-zh')).toBeUndefined();
  expect((await run(page, 'page:3', 'copy')).translatedText).toBe(translated);
  expect(request).toHaveBeenCalledTimes(3);
  request.mockResolvedValueOnce(stream('再次合并'));
  await translateBilingualStream({ articleId: 'copy', scope: 'page:3', sourceText: page, force: true });
  expect(await getCachedBilingual('other', 'block:2', second, 'en-zh')).toBeUndefined();
});

it('A only pairs the reconstructed page, not preceding context, absorbed words or partial tails', async () => {
  const sourceText = reconstructAlignedSourceText({
    originalText: 'from above.\n\nLearning takes practice.\n\nRepeti-',
    carriedFromNext: 'tion helps.', absorbedFromStart: 'from above.', hyphenJoined: true
  });
  expect(sourceText).toBe(page);
  await translateBilingualStream({ articleId: 'a', scope: 'aligned-page:2', sourceText, contextBefore: 'Previous page.' });
  expect((await run(second, 'block:2')).translatedText).toBe('重复有帮助。');
  for (const fragment of ['Previous page.', 'from above.', 'Repeti-', 'tion helps.', 'repetition helps.', 'Repetition\nhelps.']) {
    expect(await getCachedBilingual('copy', 'block:2', fragment, 'en-zh')).toBeUndefined();
  }
  expect(await getCachedBilingual('copy', 'block:2', second, 'zh-en')).toBeUndefined();
  expect(request).toHaveBeenCalledOnce();
});

it('A clears the article index and keeps unrelated articles', async () => {
  await run(first);
  await run('Other text.', 'page:1', 'other');
  expect(await clearBilingualCache('original')).toBe(1);
  expect(await getCachedBilingual('another', 'block:1', first, 'en-zh')).toBeUndefined();
  expect(await getCachedBilingual('another', 'block:1', 'Other text.', 'en-zh')).toBeDefined();
});

it('B shares complete paragraphs only, not a substring inside the supplied context', async () => {
  await run(page);
  expect(await translateText(page, page)).toMatchObject({ cached: true, text: translated });
  expect(await translateText(second, page)).toMatchObject({ cached: true, text: '重复有帮助。' });
  expect(request).toHaveBeenCalledOnce();
  await translateText('Learning takes', first);
  expect(request).toHaveBeenCalledTimes(2);
  expect(await getCachedBilingual('copy', 'block:3', 'Learning takes', 'en-zh')).toBeUndefined();
});

it('B keeps browser fallback private and shares AI results in the detected direction', async () => {
  setAiSettings(null);
  vi.stubGlobal('Translator', { availability: async () => 'available',
    create: async () => ({ translate: async () => '浏览器译文' }) });
  expect((await translateText(first)).engine).toBe('browser');
  expect(await db.translationParagraphs.count()).toBe(0);
  setAiSettings(settings);
  await run(first);
  request.mockResolvedValueOnce(respond('{"translation":"Practice helps."}'));
  await translateText('练习有用。');
  expect((await run('练习有用。', 'block:4')).translatedText).toBe('Practice helps.');
  expect(request).toHaveBeenCalledTimes(2);
});

it('C normalizes the word and whitespace, preserves sentence case, and honors cancellation', async () => {
  await explainInContext(' PRACTICE ', '  Learning  takes practice. ');
  db.close();
  await db.open();
  expect(await explainInContext('practice', first)).toEqual({ meaning: '练习' });
  expect(request).toHaveBeenCalledOnce();
  await explainInContext('practice', first.toLowerCase());
  await explainInContext('practice', 'More practice.');
  await explainInContext('learning', first);
  await expect(explainInContext('practice', first, AbortSignal.abort())).rejects.toMatchObject({ code: 'aborted' });
  expect(request).toHaveBeenCalledTimes(4);
});

it('C retries failed requests, invalid JSON and missing meanings', async () => {
  request.mockResolvedValueOnce(new Response('Bad key', {status: 401}))
    .mockResolvedValueOnce(respond('bad JSON')).mockResolvedValueOnce(respond('{"meaning":" "}'));
  for (let i = 0; i < 3; i++) {
    await expect(explainInContext('practice', first)).rejects.toThrow();
    expect(await db.contextMeanings.count()).toBe(0);
  }
  await explainInContext('practice', first);
  await explainInContext('practice', first);
  expect(request).toHaveBeenCalledTimes(4);
});

it('C evicts the least recently used meaning at 2000, including reads in the recency order', async () => {
  await explainInContext('practice', first);
  const hit = (await db.contextMeanings.toArray())[0];
  await db.contextMeanings.bulkPut(Array.from({length: 1999}, (_, i) => ({...hit, key: 'w' + i, lastUsed: i + 2})));
  await explainInContext('practice', first);
  await explainInContext('word', 'Another word.');
  expect(request).toHaveBeenCalledTimes(2);
  expect(await db.contextMeanings.count()).toBe(2000);
  expect(await db.contextMeanings.get(hit.key)).toBeDefined();
  expect(await db.contextMeanings.get('w0')).toBeUndefined();
});

it('upgrades populated v8 data once, skipping unpaired translations, across multiple batches', async () => {
  const tables = db.tables.filter(t => !['translationParagraphs', 'contextMeanings','vocabPlans','semanticVectors'].includes(t.name));
  const schema = Object.fromEntries(tables.map(t => [t.name, [t.schema.primKey, ...t.schema.indexes].map(i => i.src).join(',')]));
  const sample = await run(page);
  await db.delete();
  const old = new Dexie(db.name);
  old.version(8).stores(schema);
  await old.open();
  try {
    await old.table('bilingualTranslations').bulkPut([
      ...Array.from({length: 100}, (_, i) => ({ ...sample, key: 'a' + i, translatedText: '合并了' })),
      { ...sample, key: 'z' }
    ]);
    await old.table('articles').put({ id: 'old', blocks: [] });
  } finally {
    old.close();
  }
  await db.open();
  expect(await db.bilingualTranslations.count()).toBe(101);
  expect(await db.articles.get('old')).toEqual({ id: 'old', blocks: [] });
  expect(await db.translationParagraphs.count()).toBe(2);
  expect((await run(first, 'block:1', 'copy')).translatedText).toBe('学习需要练习。');
  expect(request).toHaveBeenCalledOnce();
  await db.translationParagraphs.clear();
  db.close();
  await db.open();
  expect(await db.translationParagraphs.count()).toBe(0);
});

it('round trips both tables through backups and rebuilds missing paragraphs for v8', async () => {
  await run(page);
  await explainInContext('practice', first);
  const backup = await exportBackupJson();
  expect(backup.counts).toMatchObject({ translationParagraphs: 2, contextMeanings: 1 });
  await db.translationParagraphs.clear();
  await db.contextMeanings.clear();
  const options = { mode: 'replace' as const, skipPreRestoreSnapshot: true };
  await importBackupJson(backup.json, options);
  await explainInContext('practice', first);
  expect((await run(second, 'block:2')).translatedText).toBe('重复有帮助。');
  const legacy = JSON.parse(backup.json);
  legacy.schemaVersion = 8;
  for (const name of [
    'translationParagraphs', 'contextMeanings', 'vocabPlans', 'vocabBooks',
    'englishCoachSessions', 'englishCoachMaterials', 'englishCoachTasks', 'englishCoachDrafts', 'englishCoachMessages', 'chatFolders'
  ]) {
    delete legacy.tables[name];
    delete legacy.counts[name];
  }
  await db.translationParagraphs.clear();
  await importBackupJson(JSON.stringify(legacy), options);
  expect(await db.translationParagraphs.count()).toBe(2);
  await run(first, 'block:3');
  expect(request).toHaveBeenCalledTimes(2);
});

it('excludes local caches from migration and outbox, reindexes synchronized inserts and removals', async () => {
  const sample = await run(page);
  await explainInContext('practice', first);
  const paragraphs = await db.translationParagraphs.toArray();
  const meanings = await db.contextMeanings.toArray();
  await db.bilingualTranslations.clear();
  await db.timelineEvents.clear();
  await db.aiUsageLogs.clear();
  await db.metadata.clear();
  const token = document.createElement('meta');
  token.name = 'lo-service-token';
  token.content = 'test-key';
  document.head.append(token);
  let cursor = 1;
  const service = vi.fn(async (url: string) => {
    const path = url.split('?')[0];
    if (path === '/api/v1/counts') return Response.json({});
    if (path === '/api/v1/migration') return Response.json({ migratedAt: 1 });
    if (path === '/api/v1/changes') return Response.json({ bilingualTranslations: cursor });
    if (path === '/api/v1/tables/bilingualTranslations') return Response.json({
      rows: [{ id: sample.key, changedAt: sample.updatedAt + cursor,
        ...(cursor === 1 ? { record: sample } : { removed: true }) }], cursor, more: false
    });
    throw new Error('意外的同步请求 ' + url);
  });
  vi.stubGlobal('fetch', service);
  try {
    const report = { ok: false, tables: {}, objects: { files: 0, deduplicated: 0, bytes: 0 }, startedAt: 0, finishedAt: 0 };
    await migrate({}, report, () => {});
    expect(report.ok).toBe(true);
    expect(report.tables).toMatchObject({
      translationParagraphs: { source: 0, target: 0 }, contextMeanings: { source: 0, target: 0 }
    });
    await db.translationParagraphs.clear();
    await db.contextMeanings.bulkPut(meanings);
    await db.translationParagraphs.bulkPut(paragraphs);
    await db.translationParagraphs.clear();
    expect(await db.metadata.where('key').startsWith(pending).count()).toBe(0);
    await synchronize();
    expect(await db.translationParagraphs.count()).toBe(2);
    expect((await translateText(second)).text).toBe('重复有帮助。');
    cursor++;
    await synchronize();
    expect(await db.translationParagraphs.count()).toBe(0);
    expect(service.mock.calls.flat().join(' ')).not.toMatch(/translationParagraphs|contextMeanings/);
  } finally {
    stop();
    token.remove();
  }
});

it('shares an actual web article virtual page with a second aligned copy, the original and listening', async () => {
  const original = await createArticle({
    title: 'Practice', kind: 'web', blocks: [{ type: 'p', text: first }, { type: 'p', text: second }]
  });
  const copy = await cloneAndAlignTranslateArticle(original.id);
  const another = await cloneAndAlignTranslateArticle(original.id);
  expect(copy.sourceArticleId).toBe(original.id);
  expect(another.id).not.toBe(copy.id);
  expect(another.alignedPages?.[0]).toMatchObject({ originalText: page, translatedText: translated, status: 'done' });
  expect((await run(first, 'block:0', original.id)).translatedText).toBe('学习需要练习。');
  expect((await run(second, 'block:1', copy.id)).translatedText).toBe('重复有帮助。');
  setAiSettings(null);
  expect(await translateText(second)).toMatchObject({ engine: 'ai', cached: true, text: '重复有帮助。' });
  expect(request).toHaveBeenCalledOnce();
});

it('B splits matching multi-paragraph selections but never shares a merged translation', async () => {
  request.mockResolvedValueOnce(respond(JSON.stringify({ translation: translated })));
  await translateText(page, page);
  expect((await run(second, 'block:0')).translatedText).toBe('重复有帮助。');
  expect(request).toHaveBeenCalledOnce();
  request.mockResolvedValueOnce(respond('{"translation":"合并的译文"}'));
  await translateText('First.\n\nSecond.');
  expect(await getCachedBilingual('other', 'block:0', 'First.', 'en-zh')).toBeUndefined();
  expect(request).toHaveBeenCalledTimes(2);
});
