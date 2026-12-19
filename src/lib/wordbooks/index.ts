// Internal access to the generated vocabulary books. Each book (or shard) loads in its own lazy chunk.
import { WORD_BOOK_FILES } from './files';
import type { WordBookDataFile, WordBookWordIndex } from './types';

export { VOCAB_GOALS, WORD_BOOKS } from './catalog';
export type { WordBookWordRow, WordBookDataFile, WordBookWordIndex } from './types';

const dataCache = new Map<string, Promise<WordBookDataFile>>();
let indexCache: Promise<WordBookWordIndex> | undefined;

export function hasWordBookData(id: string): boolean {
  return Object.hasOwn(WORD_BOOK_FILES, id);
}

export function loadWordBookData(id: string): Promise<WordBookDataFile> {
  const loaders = WORD_BOOK_FILES[id];
  if (!loaders) return Promise.reject(new Error('找不到该词书：' + id));
  let pending = dataCache.get(id);
  if (!pending) {
    pending = Promise.all(loaders.map((load) => load())).then((modules) => {
      const files = modules.map((module) => module.default as WordBookDataFile);
      const first = files[0];
      if (!first) throw new Error('词书数据为空：' + id);
      return {
        ...first,
        words: files.flatMap((file) => file.words)
      };
    });
    pending.catch(() => {
      if (dataCache.get(id) === pending) dataCache.delete(id);
    });
    dataCache.set(id, pending);
  }
  return pending;
}

export function loadWordBookWordIndex(): Promise<WordBookWordIndex> {
  if (!indexCache) {
    indexCache = import('./word-index.json')
      .then((module) => module.default as unknown as WordBookWordIndex)
      .catch((error: unknown) => {
        indexCache = undefined;
        throw error;
      });
  }
  return indexCache;
}
