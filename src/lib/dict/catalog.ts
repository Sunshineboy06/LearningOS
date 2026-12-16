import { db } from '../db';
import type { DictionaryWordPage, ExamTag } from '../types';
import { exactEntry } from './index';

async function load() {
  const response = await fetch(new URL('dict/ranked.txt', document.baseURI));
  if (!response.ok) throw new Error('词库索引加载失败');
  const lines = (await response.text()).trim().split(/\r?\n/);
  const tags = lines.shift()!.split(',');
  return { tags, rows: lines.map(line => {
    const [word, mask] = line.split(' ');
    return {word, mask:Number(mask), lower:word.toLowerCase()};
  }) };
}

let index: ReturnType<typeof load> | undefined;
export async function ranked(tag?: ExamTag, query = '') {
  index ??= load().catch(error => { index = undefined; throw error; });
  const {tags, rows} = await index;
  const prefix = query.trim().toLowerCase();
  const mask = tag ? 1 << tags.indexOf(tag) : 0;
  return rows.filter(row => (!mask || row.mask & mask) && row.lower.startsWith(prefix));
}

export async function page(opts: {tag?: ExamTag; query?: string; offset?: number; limit?: number}): Promise<DictionaryWordPage> {
  const rows = await ranked(opts.tag, opts.query);
  const offset = Math.max(0, Math.trunc(opts.offset ?? 0));
  const limit = Math.max(0, Math.trunc(opts.limit ?? 50));
  const slice = rows.slice(offset, offset + limit);
  const saved = await db.words.bulkGet(slice.map(row => row.lower));
  const items = await Promise.all(slice.map(async ({word},i) => ({word, entry:await exactEntry(word), saved:!!saved[i]})));
  return {items, total:rows.length, offset};
}
