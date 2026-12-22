import { db } from '../db';
import type { DictionaryWordGroup, DictionaryWordPage, ExamTag } from '../types';
import { exactEntry } from './index';

async function load() {
  const response = await fetch(new URL('dict/ranked.txt', document.baseURI));
  if (!response.ok) throw new Error('词库索引加载失败');
  const lines = (await response.text()).trim().split(/\r?\n/);
  const tags = lines.shift()!.split(',');
  return { tags, rows: lines.map((line, rank) => {
    const [word, mask] = line.split(' ');
    return { word, mask: Number(mask), lower: word.toLowerCase(), rank };
  }) };
}

interface Row {
  word: string;
  mask: number;
  lower: string;
  rank: number;
}

let index: ReturnType<typeof load> | undefined;
if (typeof navigator !== 'undefined') {
  navigator.serviceWorker?.addEventListener('message', (event) => {
    if (event.data?.type === 'dictionary-updated') index = undefined;
  });
  navigator.serviceWorker?.addEventListener('controllerchange', () => { index = undefined; });
}
export async function ranked(tag?: ExamTag, query = '') {
  index ??= load().catch(error => { index = undefined; throw error; });
  const { tags, rows } = await index;
  const prefix = query.trim().toLowerCase();
  const mask = tag ? 1 << tags.indexOf(tag) : 0;
  return rows.filter(row => (!mask || row.mask & mask) && row.lower.startsWith(prefix));
}

type RankedRow = Awaited<ReturnType<typeof ranked>>[number];

/**
 * Similar-spelling signature: case-folded letters, collapse repeated letters, drop vowels,
 * and keep a coarse length bucket. "adapt/adopt/adept", "quiet/quite", "desert/dessert"
 * and "affect/effect" land in the same bucket while unrelated words stay apart.
 */
function shapeKey(word: string): string | null {
  if (!/^[a-z][a-z'-]*$/.test(word)) return null;
  const lower = word.replace(/[^a-z]/g, '');
  if (!lower) return null;
  const collapsed = lower.replace(/(.)\1+/g, '$1');
  const skeleton = collapsed.replace(/[aeiou]/g, '');
  return `${skeleton || collapsed}:${Math.floor(lower.length / 2)}`;
}

function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 2) return 3;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const value = Math.min(prev[j]! + 1, next[j - 1]! + 1, prev[j - 1]! + cost);
      next.push(value);
      if (value < rowMin) rowMin = value;
    }
    if (rowMin > 2) return 3;
    prev = next;
  }
  return prev[b.length]!;
}

/** Split a large skeleton bucket into tighter groups that stay close to each other's spelling. */
function splitCluster(rows: RankedRow[], maxSize = 6): RankedRow[][] {
  if (rows.length <= 8) return [rows];
  const groups: RankedRow[][] = [];
  for (const row of rows) {
    let best: RankedRow[] | null = null;
    let bestDistance = Infinity;
    for (const group of groups) {
      if (group.length >= maxSize) continue;
      let nearest = Infinity;
      let shortest = row.lower.length;
      for (const member of group) {
        const distance = editDistance(member.lower, row.lower);
        if (distance < nearest) nearest = distance;
        if (member.lower.length < shortest) shortest = member.lower.length;
      }
      const allowed = shortest <= 3 ? 1 : 2;
      if (nearest <= allowed && nearest < bestDistance) {
        best = group;
        bestDistance = nearest;
      }
    }
    if (best) best.push(row);
    else groups.push([row]);
  }
  return groups;
}

interface GroupedPages {
  pages: RankedRow[][][];
  total: number;
}

const groupedCache = new Map<string, GroupedPages>();
const GROUP_CACHE_LIMIT = 12;

function groupedPages(rows: RankedRow[], perPage: number, cacheKey: string): RankedRow[][][] {
  const cached = groupedCache.get(cacheKey);
  if (cached) return cached.pages;

  const buckets = new Map<string, RankedRow[]>();
  const singletons: RankedRow[][] = [];
  for (const row of rows) {
    const key = shapeKey(row.word);
    if (key === null) {
      singletons.push([row]);
      continue;
    }
    const bucket = buckets.get(key);
    if (bucket) bucket.push(row);
    else buckets.set(key, [row]);
  }

  // Map insertion order follows the ranked list, so the most common cluster comes first.
  const clusters: RankedRow[][] = [];
  for (const bucket of buckets.values()) clusters.push(...splitCluster(bucket));
  clusters.push(...singletons);
  clusters.sort((a, b) => a[0]!.rank - b[0]!.rank);

  const pages: RankedRow[][][] = [];
  let current: RankedRow[][] = [];
  let count = 0;
  for (const cluster of clusters) {
    if (cluster.length > perPage) {
      if (current.length) {
        pages.push(current);
        current = [];
        count = 0;
      }
      for (let start = 0; start < cluster.length; start += perPage) {
        pages.push([cluster.slice(start, start + perPage)]);
      }
      continue;
    }
    if (count > 0 && count + cluster.length > perPage) {
      pages.push(current);
      current = [];
      count = 0;
    }
    current.push(cluster);
    count += cluster.length;
  }
  if (current.length) pages.push(current);

  groupedCache.set(cacheKey, { pages, total: rows.length });
  if (groupedCache.size > GROUP_CACHE_LIMIT) {
    const oldest = groupedCache.keys().next().value;
    if (oldest !== undefined) groupedCache.delete(oldest);
  }
  return pages;
}

export async function page(opts: {
  tag?: ExamTag;
  query?: string;
  offset?: number;
  limit?: number;
  grouped?: boolean;
}): Promise<DictionaryWordPage> {
  const rows = await ranked(opts.tag, opts.query);
  const offset = Math.max(0, Math.trunc(opts.offset ?? 0));
  const limit = Math.max(0, Math.trunc(opts.limit ?? 50));

  if (!opts.grouped) {
    const slice = rows.slice(offset, offset + limit);
    const saved = await db.words.bulkGet(slice.map(row => row.lower));
    const items = await Promise.all(slice.map(async ({ word }, i) => ({ word, entry: await exactEntry(word), saved: !!saved[i] })));
    return { items, total: rows.length, offset };
  }

  const perPage = Math.max(1, limit || 20);
  const cacheKey = `${opts.tag ?? ''}|${opts.query?.trim().toLowerCase() ?? ''}|${perPage}`;
  const pages = rows.length === 0 ? [] : groupedPages(rows, perPage, cacheKey);
  const pageIndex = pages.length === 0
    ? 0
    : Math.min(pages.length - 1, Math.max(0, Math.floor(offset / perPage)));
  const pageClusters = pages[pageIndex] ?? [];
  const slice = pageClusters.flat();
  const saved = await db.words.bulkGet(slice.map(row => row.lower));
  const items = await Promise.all(slice.map(async ({ word }, i) => ({
    word,
    entry: await exactEntry(word),
    saved: !!saved[i]
  })));

  const groups: DictionaryWordGroup[] = [];
  let cursor = 0;
  for (const cluster of pageClusters) {
    groups.push({ words: items.slice(cursor, cursor + cluster.length) });
    cursor += cluster.length;
  }

  return {
    items,
    total: rows.length,
    offset: pageIndex * perPage,
    groups,
    page: pages.length === 0 ? 1 : pageIndex + 1,
    pageCount: pages.length,
    grouped: true
  };
}
