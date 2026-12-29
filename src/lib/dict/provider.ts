import type { DictEntry, DictLearnerExtension, LookupResult } from '../types';

/**
 * Optional dictionary source registered by a host that ships the compressed dict pack
 * (`dict-pack/base.tsv.gz.bin` + `ext.json.gz.bin`) instead of `public/dict/<letter>.json` shards.
 * When registered it is the authoritative provider; desktop never registers one.
 */
export interface DictionaryProvider {
  lookup(word: string): Promise<LookupResult>;
  exactEntry(word: string): Promise<DictEntry>;
  learnerExtension(word: string): Promise<DictLearnerExtension | null>;
}

let activeProvider: DictionaryProvider | null = null;

export function setDictionaryProvider(provider: DictionaryProvider | null): void {
  activeProvider = provider;
}

export function getDictionaryProvider(): DictionaryProvider | null {
  return activeProvider;
}
