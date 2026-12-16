import type { Table } from 'dexie';
import type { BilingualDirection, BilingualSegment } from './types';

const CJK_CHAR_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g;
const LATIN_CHAR_RE = /[A-Za-z]/g;

/** Detects whether text should be translated English→Chinese (`en-zh`) or Chinese→English (`zh-en`). */
export function detectBilingualDirection(text: string): BilingualDirection {
  const cjkCount = text.match(CJK_CHAR_RE)?.length ?? 0;
  const latinCount = text.match(LATIN_CHAR_RE)?.length ?? 0;
  if (cjkCount === 0) return 'en-zh';
  return cjkCount * 2.5 >= latinCount ? 'zh-en' : 'en-zh';
}

/** Stable, fast 64-bit FNV-1a hex hash of normalized source text for translation caching. */
export function hashBilingualSource(text: string): string {
  const normalized = text.replace(/\r\n?/g, '\n').trim();
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= (code + i) & 0xffff;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

export function normalizeSource(text: string) {
  return text.replace(/\r\n?/g, '\n').trim().replace(/ {2,}/g, ' ');
}

export function paragraphs(text: string) {
  return text.replace(/\r\n?/g, '\n').split(/\n(?:[ \t]*\n)+/).map(p => p.trim()).filter(Boolean);
}

export function wholeSelection(text: string, context?: string) {
  if (!context?.trim()) return true; // Listening supplies a whole block without context.
  const source = paragraphs(text).map(normalizeSource).join('\n\n');
  const blocks = paragraphs(context).map(normalizeSource).join('\n\n');
  return ('\n\n' + blocks + '\n\n').includes('\n\n' + source + '\n\n');
}

// Lookup ignores provenance. Keep separate owners so clearing one article never clears another.
export type Paragraph = {
  lookup: string;
  owner: string;
  articleId?: string;
  source: string;
  text: string;
  model: string;
  engine: 'ai';
  updatedAt: number;
};
type Cache = Table<Paragraph, [string, string]>;
type Input = Pick<BilingualSegment, 'sourceText' | 'translatedText' | 'direction' | 'model' | 'updatedAt'> &
  Partial<Pick<BilingualSegment, 'key' | 'articleId'>>;

function lookup(direction: BilingualDirection, source: string) {
  return direction + ':' + hashBilingualSource(source);
}

export function pairs(row: Input): Paragraph[] {
  if (typeof row.sourceText !== 'string' || typeof row.translatedText !== 'string') return [];
  const sources = paragraphs(row.sourceText).map(normalizeSource);
  const targets = paragraphs(row.translatedText);
  if (sources.length !== targets.length) return [];
  const owner = row.key ? 'segment:' + row.key : 'selection:' + row.model;
  return sources.map((source, i) => ({
    lookup: lookup(row.direction, source), owner, articleId: row.articleId,
    source, text: targets[i], model: row.model, engine: 'ai', updatedAt: row.updatedAt
  }));
}

// Called inside the same transaction as the segment changes, including remote restores.
export async function indexSegments(cache: Cache, rows: BilingualSegment[], removed: string[] = []) {
  const owners = [...removed, ...rows.map(row => row.key)].map(key => 'segment:' + key);
  if (owners.length) await cache.where('owner').anyOf(owners).delete();
  const entries = rows.flatMap(pairs);
  if (entries.length) await cache.bulkPut(entries);
}

export async function backfill(cache: Cache, segments: Table<BilingualSegment, string>) {
  let last: string | undefined;
  for (;;) {
    const batch: BilingualSegment[] = await (last === undefined ? segments.toCollection() :
      segments.where(':id').above(last)).limit(100).toArray();
    if (!batch.length) return;
    await cache.bulkPut(batch.flatMap(pairs));
    if (batch.length < 100) return;
    last = batch[batch.length - 1].key;
  }
}

export async function readParagraphs(cache: Cache, text: string, direction: BilingualDirection, model?: string) {
  const sources = paragraphs(text).map(normalizeSource);
  if (!sources.length) return;
  const keys = sources.map(source => lookup(direction, source));
  const rows = await cache.where('lookup').anyOf([...new Set(keys)]).toArray();
  const best = new Map<string, Paragraph>();
  for (const row of rows) {
    const previous = best.get(row.source);
    if (row.engine !== 'ai' || !row.text?.trim()) continue;
    if (previous) {
      const samePriority = (previous.model === model) === (row.model === model);
      if (samePriority ? previous.updatedAt >= row.updatedAt : previous.model === model) continue;
    }
    best.set(row.source, row);
  }
  const hits: Paragraph[] = [];
  for (const source of sources) {
    const row = best.get(source); // Also compare actual text in case of hash collisions.
    if (!row) return;
    hits.push(row);
  }
  return {
    translatedText: hits.map(row => row.text).join('\n\n'),
    model: hits.every(row => row.model === hits[0].model) ? hits[0].model : 'mixed'
  };
}
