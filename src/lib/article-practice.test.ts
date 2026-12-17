import { expect, it } from 'vitest';
import { mockAI } from './study-fixture';
import { db } from './db';
import { createArticle } from './articles';
import { saveWord } from './words';
import { pairs } from './translation-paragraphs';
import { articlePracticePrompt, recentPracticeArticles, gradeWriting } from './english';

const short = 'Curiosity inspires thoughtful reflection.';
const long = 'The students studied together every afternoon to understand the structure of their community.';
const opts = { kind: 'zh_to_en', level: 'cet4' } as const;

async function seed(date = '2026-01-01', paragraph = long + ' ' + short) {
  const a = await createArticle({
    title: 'Reading', kind: 'text', blocks: [
      { type: 'h1', text: 'Curiosity and reflection' }, { type: 'p', text: 'Figure 1. Curiosity and reflection.' },
      { type: 'p', text: 'Curiosity + reflection = knowledge.' }, { type: 'p', text: paragraph }]
  });
  await db.readingRecords.put({ articleId: a.id, date, words: 2 });
  return a;
}
async function words(articleId: string) {
  for (const word of ['curiosity', 'reflection']) await saveWord({ word, forms: [word], senses: [], tags: [], oxford: false, collins: 0 },
    { articleId, articleTitle: 'Reading', sentence: short });
}
it('orders actual readings and skips unread, missing, deleted and course articles', async () => {
  const a = await seed('2026-01-02'), b = await seed(), c = await seed(), d = await seed(), e = await seed(), f = await seed();
  await db.articleSummaries.update(c.id, { spaceId: 'course' });
  await db.articles.update(d.id, { blocks: [] });
  await db.articleSummaries.update(e.id, { deletedAt: 1 });
  await db.readingRecords.where('articleId').equals(f.id).delete();
  expect((await recentPracticeArticles()).map(x => x.id)).toEqual([a.id, b.id]);
  expect(await recentPracticeArticles(1)).toHaveLength(1);
});
it('requires a reading and a provider for uncached tasks', async () => {
  await expect(articlePracticePrompt(opts)).rejects.toThrow('还没有读过的英文文章');
  await seed();
  await expect(articlePracticePrompt(opts)).rejects.toMatchObject({ code: 'no-key' });
  await expect(articlePracticePrompt({ ...opts, kind: 'cet_writing' })).rejects.toMatchObject({ code: 'no-key' });
});
it('prioritizes saved words, excludes non-prose and rotates without sending other sentences', async () => {
  const a = await seed(); await words(a.id);
  const log = mockAI('测试译文');
  for (const reference of [short, long, short]) {
    expect(await articlePracticePrompt(opts)).toMatchObject({ source: 'article', reference, articleId: a.id });
    expect(log.at(-1)?.messages.at(-1)?.content).toBe(reference);
  }
});
it('matches full cached paragraphs without a provider, in original order', async () => {
  const a = await seed(); await words(a.id);
  await db.translationParagraphs.bulkPut(pairs({ direction: 'en-zh', sourceText: long + ' ' + short, translatedText: '完整译文', model: 'old', updatedAt: 1 }));
  expect(await articlePracticePrompt(opts)).toMatchObject({ reference: long + '\n' + short, body: '完整译文' });
  expect(fetch).not.toHaveBeenCalled();
});
it('bounds the writing excerpt and includes only saved targets', async () => {
  const a = await seed(undefined, short.repeat(100) + 'END_PRIVATE'); await words(a.id);
  const log = mockAI({ title: 'Essay', body: 'Write an essay explaining the importance of curiosity among college students.' });
  const item = await articlePracticePrompt({ ...opts, kind: 'cet_writing' });
  expect(item.targetWords?.sort()).toEqual(['curiosity', 'reflection']);
  expect(item.body).toContain('reflection');
  expect(log[0].messages[0].content).toContain('词汇要求由程序统一附加');
  expect(log[0].messages.at(-1)?.content).not.toContain('END_PRIVATE');
});
it('grades with a flexible reference without changing the stored result', async () => {
  const log = mockAI({ score: 13, issues: [] });
  const input = { ...opts, prompt: '翻译', source: '中文', text: 'Answer', reference: short };
  expect(await gradeWriting(input)).not.toHaveProperty('reference');
  expect(log[0].messages[0].content).toContain('参考译法只是一种写法，不要求逐字一致');
  expect(log[0].messages.at(-1)?.content).toContain(short);
});

it('does not use a long paragraph translation for one selected sentence', async () => {
  const source = [short, long, 'People learn by questioning.', 'The results vary widely.'].join(' ');
  const a = await seed(undefined, source);
  await words(a.id);
  await db.translationParagraphs.bulkPut(pairs({ direction: 'en-zh', sourceText: source, translatedText: '不匹配的整段', model: 'test', updatedAt: 1 }));
  await expect(articlePracticePrompt(opts)).rejects.toMatchObject({ code: 'no-key' });
  expect(fetch).not.toHaveBeenCalled();
});

it('rejects malformed compositions and respects abort before any model request', async () => {
  await seed();
  const log = mockAI({ title: 'Bad', body: 'oops' });
  const controller = new AbortController();
  controller.abort();
  await expect(articlePracticePrompt({ ...opts, signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
  expect(log).toHaveLength(0);
  await expect(articlePracticePrompt({ ...opts, kind: 'cet_writing' })).rejects.toMatchObject({ code: 'parse' });
});
