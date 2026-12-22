// Complete dictionary generation stored by public/sw.js: base metadata + 26 base shards +
// ranked index + extension metadata + 26 extension shards. Keep this list in sync with the
// service worker's staged generation so the settings status reflects what works offline.
export const DICT_SHARDS = 'abcdefghijklmnopqrstuvwxyz'.split('');

export const DICTIONARY_BASE_FILES = [
  'meta.json',
  ...DICT_SHARDS.map((letter) => `${letter}.json`),
  'ranked.txt'
];

export const DICTIONARY_EXT_FILES = [
  'ext/meta.json',
  ...DICT_SHARDS.map((letter) => `ext/${letter}.json`)
];

export const DICTIONARY_CACHE_FILES = [...DICTIONARY_BASE_FILES, ...DICTIONARY_EXT_FILES];
export const DICTIONARY_CACHE_TOTAL = DICTIONARY_CACHE_FILES.length;

function dictionaryPathPrefix(baseHref: string): string {
  const prefix = new URL('dict/', baseHref).pathname;
  return prefix.endsWith('/') ? prefix : `${prefix}/`;
}

/** Count how many files of one complete dictionary generation are present in a cache. */
export function countCachedDictionaryFiles(urls: Iterable<string>, baseHref: string): number {
  const prefix = dictionaryPathPrefix(baseHref);
  const paths = new Set<string>();
  for (const raw of urls) {
    try {
      paths.add(new URL(raw, baseHref).pathname);
    } catch {
      // Ignore malformed cache keys instead of inflating the count.
    }
  }
  return DICTIONARY_CACHE_FILES.filter((file) => paths.has(prefix + file)).length;
}

/** True only when the active generation has every base/ext shard, both meta files and ranked.txt. */
export function isCompleteDictionaryGeneration(cachedFiles: number): boolean {
  return cachedFiles >= DICTIONARY_CACHE_TOTAL;
}
