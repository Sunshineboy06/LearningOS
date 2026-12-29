import type { DictEntry, ExamTag, LookupResult } from '../types';
import { getCachedEnSenses } from './en-cache';
import { getDictionaryProvider } from './provider';

export { setDictionaryProvider, getDictionaryProvider, type DictionaryProvider } from './provider';

export {
  deleteCachedEnSenses,
  getCachedEnSenses,
  migrateLegacySimpleEnCache,
  saveCachedEnSenses
} from './en-cache';

type PackedSense = string | [pos: string, meaning: string];
type PackedEntry = [
  phonetic: string,
  senses: PackedSense[],
  tags: ExamTag[],
  flags: number,
  extraForms?: string[],
  enSenses?: PackedSense[]
];
interface ShardPayload {
  e: Record<string, PackedEntry>;
  f: Record<string, string>;
}
interface Shard extends ShardPayload {
  originalCase: Map<string, string>;
}

const shards = new Map<string, Promise<Shard>>();
if (typeof navigator !== 'undefined') {
  navigator.serviceWorker?.addEventListener('message', (event) => {
    if (event.data?.type === 'dictionary-updated') shards.clear();
  });
  navigator.serviceWorker?.addEventListener('controllerchange', () => shards.clear());
}
const HEADWORD = /^[A-Za-z][A-Za-z'-]*$/;
const INFLECTION_LABEL = '(?:名词复数|复数|第三人称单数|三单|过去式|过去分词|现在分词|比较级|最高级)';
const INFLECTION_GLOSS = new RegExp(
  String.raw`^([a-z][a-z'-]*)\s*(?:的\s*)?${INFLECTION_LABEL}(?:\s*(?:和|及|或|、)\s*${INFLECTION_LABEL})*(?:形式)?[。.]?$`,
  'i'
);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function fetchShard(url: URL): Promise<Shard> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Dictionary shard HTTP ${response.status}`);
  const data: unknown = await response.json();
  if (!isRecord(data) || !isRecord(data.e) || !isRecord(data.f)) {
    throw new Error('Invalid dictionary shard');
  }
  const payload = data as unknown as ShardPayload;
  const originalCase = new Map<string, string>();
  for (const word of Object.keys(payload.e)) {
    const lower = word.toLowerCase();
    if (word !== lower && !originalCase.has(lower)) originalCase.set(lower, word);
  }
  return { ...payload, originalCase };
}

function loadShard(word: string): Promise<Shard> {
  const url = new URL(`dict/${word[0].toLowerCase()}.json`, document.baseURI);
  const cached = shards.get(url.href);
  if (cached) return cached;
  const pending = fetchShard(url).catch((error: unknown) => {
    if (shards.get(url.href) === pending) shards.delete(url.href);
    throw error;
  });
  shards.set(url.href, pending);
  return pending;
}

function unpackSenses(senses: PackedSense[]) {
  return senses.map((sense) => typeof sense === 'string'
    ? { pos: '', meaning: sense }
    : { pos: sense[0], meaning: sense[1] });
}

function getEntry(shard: Shard, word: string): DictEntry | undefined {
  if (!Object.hasOwn(shard.e, word)) return undefined;
  const [phonetic, senses, tags, flags, extraForms, enSenses] = shard.e[word];
  const entry: DictEntry = {
    word,
    phonetic: phonetic || undefined,
    senses: unpackSenses(senses),
    tags: [...tags],
    collins: flags & 7,
    oxford: (flags & 8) !== 0,
    forms: [word.toLowerCase(), ...(extraForms ?? [])]
  };
  if (enSenses && enSenses.length > 0) {
    entry.enSenses = unpackSenses(enSenses);
    entry.enSource = 'dict';
  }
  return entry;
}

async function withStoredEnSenses(entry: DictEntry): Promise<DictEntry> {
  if (entry.enSenses && entry.enSenses.length > 0) return entry;
  try {
    const cached = await getCachedEnSenses(entry.word);
    if (cached && cached.enSenses.length > 0) {
      return {
        ...entry,
        enSenses: cached.enSenses.map(({ pos, meaning }) => ({ pos, meaning })),
        enSource: 'ai'
      };
    }
  } catch {
    // IndexedDB being unavailable must never block dictionary lookup.
  }
  return entry;
}

function getFoldedEntry(shard: Shard, lower: string): DictEntry | undefined {
  const entry = getEntry(shard, lower);
  if (entry) return entry;
  const original = shard.originalCase.get(lower);
  return original === undefined ? undefined : getEntry(shard, original);
}

function glossLemma(entry: DictEntry): string | undefined {
  let lemma: string | undefined;
  for (const { meaning } of entry.senses) {
    const note = meaning.match(/[（(]([^（）()]*)[）)]\s*[。.]?$/)?.[1] ?? meaning;
    const base = note.trim().match(INFLECTION_GLOSS)?.[1]?.toLowerCase();
    if (!base || (lemma && lemma !== base)) return undefined;
    lemma = base;
  }
  return lemma;
}

function alternateSpelling(word: string): string {
  return word.replace(/i([sz])e$/, (_, consonant) => consonant === 's' ? 'ize' : 'ise');
}

function ruleCandidates(word: string): Set<string> {
  const candidates = new Set<string>();
  if (word.endsWith("'s")) candidates.add(word.slice(0, -2));
  if (/(ies|ied)$/.test(word)) candidates.add(`${word.slice(0, -3)}y`);
  if (word.endsWith('s')) candidates.add(word.slice(0, -1));
  if (word.endsWith('es')) candidates.add(word.slice(0, -2));

  const ending = word.match(/(ing|ed|est|er)$/)?.[0];
  if (ending) {
    const stem = word.slice(0, -ending.length);
    candidates.add(stem);
    const undoubled = stem.replace(/([b-df-hj-np-tv-z])\1$/, '$1');
    if (undoubled !== stem) candidates.add(undoubled);
    candidates.add(`${stem}e`);
    if (stem.endsWith('i')) candidates.add(`${stem.slice(0, -1)}y`);
  }

  const alternate = alternateSpelling(word);
  if (alternate !== word) candidates.add(alternate);
  for (const candidate of [...candidates]) {
    const alternateCandidate = alternateSpelling(candidate);
    if (alternateCandidate !== candidate) candidates.add(alternateCandidate);
  }
  return candidates;
}

export async function lookup(word: string): Promise<LookupResult> {
  const miss: LookupResult = { query: word, entry: null };
  const normalized = word.trim().replace(/[‘’]/g, "'").replace(/[‐‑]/g, '-').replace(/^['-]+|['-]+$/g, '');
  if (!HEADWORD.test(normalized)) return miss;

  const provider = getDictionaryProvider();
  if (provider) {
    try {
      const result = await provider.lookup(word);
      if (result.entry) {
        return { ...result, query: word, entry: await withStoredEnSenses(result.entry) };
      }
      return { query: word, entry: null };
    } catch {
      // A missing pack falls through to the JSON shards below.
    }
  }

  try {
    const lower = normalized.toLowerCase();
    const shard = await loadShard(lower);
    const exact = getEntry(shard, normalized);
    const surface = exact ?? getFoldedEntry(shard, lower);
    const indexed = Object.hasOwn(shard.f, lower) ? shard.f[lower] : undefined;
    let headword = indexed;
    if (surface) {
      // Only replace an existing entry when every gloss refers to the same lemma
      // and the forward index or the source entry's exchange forms corroborate it.
      const lemma = glossLemma(surface);
      const matchesIndex = indexed?.toLowerCase() === lemma;
      headword = lemma && lemma !== lower && (matchesIndex || surface.forms.includes(lemma))
        ? (matchesIndex ? indexed : lemma) : undefined;
    }

    if (headword) {
      try {
        const target = await loadShard(headword);
        const entry = getEntry(target, headword) ?? getFoldedEntry(target, headword.toLowerCase());
        if (entry) return { query: word, entry: await withStoredEnSenses(entry), via: 'inflection' };
      } catch (error) {
        if (!surface) throw error;
      }
    }
    if (surface) {
      return {
        query: word,
        entry: await withStoredEnSenses(surface),
        via: exact ? 'exact' : 'lowercase'
      };
    }

    // These suffix and spelling changes preserve the initial letter.
    for (const candidate of ruleCandidates(lower)) {
      if (!HEADWORD.test(candidate)) continue;
      const entry = getFoldedEntry(shard, candidate);
      if (entry) return { query: word, entry: await withStoredEnSenses(entry), via: 'rule' };
    }
  } catch {
    // A missing or unreadable shard is an ordinary lookup miss.
  }
  return miss;
}

export async function exactEntry(word: string): Promise<DictEntry> {
  const provider = getDictionaryProvider();
  if (provider) {
    try {
      return await provider.exactEntry(word);
    } catch {
      // Fall back to JSON shards when the host pack is unavailable.
    }
  }
  const shard = await loadShard(word);
  // Word-book keys are lower case; some ECDICT headwords keep a capital (AIDS, China, …).
  const entry = getEntry(shard, word) ?? getFoldedEntry(shard, word.toLowerCase());
  if (!entry) throw new Error('词库索引与词典不一致，请更新词典');
  return entry;
}
