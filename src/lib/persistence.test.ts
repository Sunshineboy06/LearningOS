import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DictEntry, NewArticle } from './types';

const article: NewArticle = {
  title: 'An imported article',
  kind: 'text',
  blocks: [{ type: 'p', text: 'Three short words.' }]
};

const entry: DictEntry = {
  word: 'Study',
  senses: [{ pos: 'v.', meaning: '学习' }],
  tags: [],
  collins: 0,
  oxford: false,
  forms: ['Study', 'studies', 'STUDIED', 'studying']
};

const context = { articleId: 'first', articleTitle: 'First article', sentence: 'We study English.' };

async function loadModules() {
  vi.resetModules();
  const [articles, words, review, { db }] = await Promise.all([
    import('./articles'),
    import('./words'),
    import('./review'),
    import('./db')
  ]);
  return { ...articles, ...words, ...review, db };
}

let core: Awaited<ReturnType<typeof loadModules>>;

beforeEach(async () => {
  core = await loadModules();
});

afterEach(async () => {
  await core.db.delete();
});

describe('article persistence', () => {
  it('stores reading progress, returns summaries, and signals only changes that affect the library', async () => {
    const listener = vi.fn();
    const unsubscribe = core.onArticlesChanged(listener);
    const saved = await core.createArticle(article);
    await core.updateProgress(saved.id, 0.45);
    expect((await core.getArticle(saved.id))?.progress).toBe(0.45);
    await core.updateProgress(saved.id, 1.25);

    const summaries = await core.listArticles();
    expect(summaries).toEqual([expect.objectContaining({ id: saved.id, wordCount: 3, progress: 1 })]);
    expect(summaries[0]).not.toHaveProperty('blocks');
    expect((await core.getArticle(saved.id))?.blocks).toEqual(article.blocks);
    expect(listener).toHaveBeenCalledTimes(1);

    await core.deleteArticle(saved.id);
    expect(await core.getArticle(saved.id)).toBeUndefined();
    expect(await core.listArticles()).toEqual([]);
    expect(listener).toHaveBeenCalledTimes(2);
    unsubscribe();
    await core.ensureSampleArticle();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('keeps both articles and saved words across a fresh module instance', async () => {
    const saved = await core.createArticle(article);
    await core.updateProgress(saved.id, 0.6);
    const word = await core.saveWord(entry, { ...context, articleId: saved.id });

    const oldDb = core.db;
    oldDb.close();
    core = await loadModules();
    expect(core.db).not.toBe(oldDb);
    expect(await core.getArticle(saved.id)).toEqual({ ...saved, progress: 0.6, updatedAt: expect.any(Number) });
    expect(await core.getSavedWord('STUDY')).toEqual(word);
  });

  it('seeds the sample once, even on concurrent calls, and remembers its deletion', async () => {
    const listener = vi.fn();
    core.onArticlesChanged(listener);
    await Promise.all([core.ensureSampleArticle(), core.ensureSampleArticle()]);
    const list = await core.listArticles();
    expect(list).toEqual([expect.objectContaining({ kind: 'sample' })]);
    expect(listener).toHaveBeenCalledTimes(1);

    await core.deleteArticle(list[0].id);
    core.db.close();
    core = await loadModules();
    await core.ensureSampleArticle();
    expect(await core.listArticles()).toEqual([]);
  });
});

describe('saved words and review', () => {
  it('stores records passed from reactive UI state as plain IndexedDB data', async () => {
    const reactiveArticle = new Proxy({
      ...article,
      blocks: article.blocks.map((block) => new Proxy(block, {}))
    }, {});
    const reactiveEntry = new Proxy({
      ...entry,
      forms: new Proxy(entry.forms, {}),
      tags: new Proxy(entry.tags, {}),
      senses: entry.senses.map((sense) => new Proxy(sense, {}))
    }, {});

    const saved = await core.createArticle(reactiveArticle);
    await core.saveWord(reactiveEntry, context);
    expect((await core.getArticle(saved.id))?.blocks).toEqual(article.blocks);
    expect((await core.getSavedWord(entry.word))?.entry).toEqual(entry);
  });

  it('deduplicates headwords and sentences, prepends new contexts, and collects lowercase forms', async () => {
    const listener = vi.fn();
    core.onWordsChanged(listener);
    const saved = await core.saveWord(entry, context);
    const duplicate = await core.saveWord({ ...entry, word: 'study' }, { ...context, articleId: 'another' });
    expect(duplicate).toEqual({...saved, lastMarkedAt:expect.any(Number)});
    expect(duplicate.lastMarkedAt!).toBeGreaterThan(saved.lastMarkedAt!);

    await Promise.all([
      core.saveWord(entry, { ...context, sentence: 'We study quietly.' }),
      core.saveWord(entry, { ...context, sentence: 'They study often.' })
    ]);
    const words = await core.listSavedWords();
    expect(words).toHaveLength(1);
    expect(words[0].contexts.map(({ sentence }) => sentence)).toEqual([
      'They study often.', 'We study quietly.', 'We study English.'
    ]);
    expect(words[0].savedAt).toBe(saved.savedAt);
    expect(words[0].srs).toEqual(saved.srs);
    expect(await core.savedForms()).toEqual(new Set(['study', 'studies', 'studied', 'studying']));

    await core.unsaveWord('STUDY');
    expect(await core.savedForms()).toEqual(new Set());
    expect(listener).toHaveBeenCalledTimes(5);
  });

  it('previews Chinese intervals and persists FSRS ratings, including the learning step', async () => {
    const saved = await core.saveWord(entry, context);
    const now = saved.savedAt;
    expect(saved.srs).toMatchObject({ due: now, reps: 0, state: 0 });
    expect(await core.dueWords(now)).toEqual([saved]);
    expect(await core.dueCount(now)).toBe(1);
    expect(core.previewIntervals(saved, now)).toMatchObject({
      1: '1 分钟', 2: '6 分钟', 3: '10 分钟', 4: expect.stringMatching(/^\d+ (天|周)$/)
    });

    const listener = vi.fn();
    core.onWordsChanged(listener);
    const learning = await core.reviewWord('STUDY', 3, now);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(learning.srs).toMatchObject({ due: now + 600_000, lastReview: now, reps: 1, state: 1 });
    expect(await core.dueCount(now)).toBe(0);
    expect(await core.dueCount(learning.srs.due)).toBe(1);

    core.db.close();
    core = await loadModules();
    const restored = await core.getSavedWord('study');
    expect(restored).toEqual(learning);
    expect(core.previewIntervals(restored!, learning.srs.due)[3]).toMatch(/^\d+ (天|周)$/);
    const graduated = await core.reviewWord('study', 3, learning.srs.due);
    expect(graduated.srs).toMatchObject({ lastReview: learning.srs.due, reps: 2, state: 2 });
    expect(graduated.srs.due).toBeGreaterThan(learning.srs.due + 86_400_000);
    expect(await core.getSavedWord('study')).toEqual(graduated);
  });
});
