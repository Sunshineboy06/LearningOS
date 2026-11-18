import Dexie, { type Table } from 'dexie';
import type { Article, ArticleSummary, SavedWord } from './types';

class LearningDatabase extends Dexie {
  articles!: Table<Pick<Article, 'id' | 'blocks'>, string>;
  articleSummaries!: Table<ArticleSummary, string>;
  words!: Table<SavedWord, string>;
  metadata!: Table<{ key: string }, string>;

  constructor() {
    super('learningos');
    this.version(1).stores({
      articles: 'id',
      articleSummaries: 'id, createdAt',
      words: 'word, savedAt, srs.due',
      metadata: 'key'
    });
  }
}

export const db = new LearningDatabase();
