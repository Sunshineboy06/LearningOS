import type { Article, ArticleSummary, NewArticle } from './types';
import { createSignal } from './events';
import { countWords } from './text';
import { SAMPLE_ARTICLE } from './sample';

// STUB: in-memory store. Codex replaces with IndexedDB (Dexie) persistence; signatures stay.

const store = new Map<string, Article>();
const changed = createSignal();
export const onArticlesChanged = changed.subscribe;

const summary = ({ blocks: _b, ...rest }: Article): ArticleSummary => rest;

export async function listArticles(): Promise<ArticleSummary[]> {
  return [...store.values()].sort((a, b) => b.createdAt - a.createdAt).map(summary);
}

export async function getArticle(id: string): Promise<Article | undefined> {
  return store.get(id);
}

export async function createArticle(a: NewArticle): Promise<Article> {
  const now = Date.now();
  const article: Article = {
    ...a,
    id: crypto.randomUUID(),
    wordCount: a.blocks.reduce((n, b) => n + countWords(b.text), 0),
    createdAt: now,
    updatedAt: now,
    progress: 0
  };
  store.set(article.id, article);
  changed.emit();
  return article;
}

export async function updateProgress(id: string, progress: number): Promise<void> {
  const a = store.get(id);
  if (!a) return;
  a.progress = Math.min(1, Math.max(0, progress));
  a.updatedAt = Date.now();
}

export async function deleteArticle(id: string): Promise<void> {
  store.delete(id);
  changed.emit();
}

export async function ensureSampleArticle(): Promise<void> {
  if ([...store.values()].some((a) => a.kind === 'sample')) return;
  await createArticle(SAMPLE_ARTICLE);
}
