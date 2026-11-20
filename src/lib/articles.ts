import type { Article, ArticleSummary, NewArticle } from './types';
import { db } from './db';
import { createSignal, exercisesChanged } from './events';
import { countWords } from './text';
import { SAMPLE_ARTICLE } from './sample';

const SAMPLE_SEEDED = 'sample-seeded';
const changed = createSignal();
export const onArticlesChanged = changed.subscribe;

export async function listArticles(): Promise<ArticleSummary[]> {
  return db.articleSummaries.orderBy('createdAt').reverse().toArray();
}

export async function getArticle(id: string): Promise<Article | undefined> {
  return db.transaction('r', db.articles, db.articleSummaries, async () => {
    const [content, summary] = await Promise.all([db.articles.get(id), db.articleSummaries.get(id)]);
    return content && summary ? { ...summary, blocks: content.blocks } : undefined;
  });
}

// Called inside a write transaction shared with the summary and sample marker.
async function insertArticle(a: NewArticle): Promise<Article> {
  const { blocks: inputBlocks, ...fields } = a;
  const blocks = inputBlocks.map(({ type, text }) => ({ type, text }));
  const now = Date.now();
  const summary: ArticleSummary = {
    ...fields,
    id: crypto.randomUUID(),
    wordCount: blocks.reduce((count, block) => count + countWords(block.text), 0),
    createdAt: now,
    updatedAt: now,
    progress: 0
  };
  await db.articles.add({ id: summary.id, blocks });
  await db.articleSummaries.add(summary);
  if (summary.kind === 'sample') await db.metadata.put({ key: SAMPLE_SEEDED });
  return { ...summary, blocks };
}

export async function createArticle(a: NewArticle): Promise<Article> {
  const article = await db.transaction('rw', db.articles, db.articleSummaries, db.metadata, () => insertArticle(a));
  changed.emit();
  return article;
}

export async function updateProgress(id: string, progress: number): Promise<void> {
  if (Number.isNaN(progress)) return;
  await db.articleSummaries.update(id, {
    progress: Math.min(1, Math.max(0, progress)),
    updatedAt: Date.now()
  });
}

export async function deleteArticle(id: string): Promise<void> {
  const tables = [db.articles, db.articleSummaries, db.exerciseSets, db.exerciseAttempts];
  const { deleted, setIds } = await db.transaction('rw', tables, async () => {
    const sets = db.exerciseSets.where('articleId').equals(id);
    const setIds = await sets.primaryKeys();
    if (setIds.length) {
      await db.exerciseAttempts.where('setId').anyOf(setIds).delete();
      await sets.delete();
    }
    const count = await db.articleSummaries.where('id').equals(id).delete();
    await db.articles.delete(id);
    return { deleted: count, setIds };
  });
  if (deleted) changed.emit();
  if (setIds.length) exercisesChanged.emit();
}

export async function ensureSampleArticle(): Promise<void> {
  const seeded = await db.transaction('rw', db.articles, db.articleSummaries, db.metadata, async () => {
    if (await db.metadata.get(SAMPLE_SEEDED)) return false;
    await insertArticle(SAMPLE_ARTICLE);
    return true;
  });
  if (seeded) changed.emit();
}
