import type { DictEntry, ExamTag, LookupResult } from '../types';

type PackedSense = string | [pos: string, meaning: string];
type PackedEntry = [
  phonetic: string,
  senses: PackedSense[],
  tags: ExamTag[],
  flags: number,
  extraForms?: string[]
];
interface ShardPayload {
  e: Record<string, PackedEntry>;
  f: Record<string, string>;
}
interface Shard extends ShardPayload {
  originalCase: Map<string, string>;
}

const shards = new Map<string, Promise<Shard>>();
const HEADWORD = /^[A-Za-z][A-Za-z'-]*$/;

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
    shards.delete(url.href);
    throw error;
  });
  shards.set(url.href, pending);
  return pending;
}

function getEntry(shard: Shard, word: string): DictEntry | undefined {
  if (!Object.hasOwn(shard.e, word)) return undefined;
  const [phonetic, senses, tags, flags, extraForms] = shard.e[word];
  return {
    word,
    phonetic: phonetic || undefined,
    senses: senses.map((sense) => typeof sense === 'string'
      ? { pos: '', meaning: sense }
      : { pos: sense[0], meaning: sense[1] }),
    tags: [...tags],
    collins: flags & 7,
    oxford: (flags & 8) !== 0,
    forms: [word.toLowerCase(), ...(extraForms ?? [])]
  };
}

function getFoldedEntry(shard: Shard, lower: string): DictEntry | undefined {
  const entry = getEntry(shard, lower);
  if (entry) return entry;
  const original = shard.originalCase.get(lower);
  return original === undefined ? undefined : getEntry(shard, original);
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

  try {
    const lower = normalized.toLowerCase();
    const shard = await loadShard(lower);
    const exact = getEntry(shard, normalized);
    if (exact) return { query: word, entry: exact, via: 'exact' };
    const folded = getFoldedEntry(shard, lower);
    if (folded) return { query: word, entry: folded, via: 'lowercase' };

    if (Object.hasOwn(shard.f, lower)) {
      const headword = shard.f[lower];
      const entry = getEntry(await loadShard(headword), headword);
      if (entry) return { query: word, entry, via: 'inflection' };
    }

    // These suffix and spelling changes preserve the initial letter.
    for (const candidate of ruleCandidates(lower)) {
      if (!HEADWORD.test(candidate)) continue;
      const entry = getFoldedEntry(shard, candidate);
      if (entry) return { query: word, entry, via: 'rule' };
    }
  } catch {
    // A missing or unreadable shard is an ordinary lookup miss.
  }
  return miss;
}
