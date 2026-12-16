import { classifyMaterial } from './material-role';
import { db } from './db';
import type { ArticleSummary, ArticleReadability, Block } from './types';

function sample(blocks?: Block[]) {
  let text = '';
  for (const block of blocks ?? []) {
    if (block.text?.trim()) text += block.text.trim().slice(0, 1500) + '\n';
    if (text.length >= 1500) break;
  }
  return text.slice(0, 1500);
}

export async function describe(rows: ArticleSummary[], all?: ArticleSummary[]) {
  if (!rows.length) return [];
  const byId = new Map((all ?? rows).map(row => [row.id, row]));
  // Check primary keys only. A local-service reference must never download a PDF here.
  const blobs = new Set(await db.materialBlobs.toCollection().primaryKeys());
  const result: (ArticleSummary & { readability: ArticleReadability })[] = [];
  for (let i = 0; i < rows.length; i += 64) {
    const batch = rows.slice(i, i + 64);
    const contents = await db.articles.bulkGet(batch.map(row => row.id));
    const samples = new Map(batch.map((row, j) => [row.id, sample(contents[j]?.blocks)]));
    const empty = batch.filter(row => !samples.get(row.id)).map(row => row.id);
    if (empty.length) await db.materialPages.where('articleId').anyOf(empty).each(page => {
      if (!samples.get(page.articleId)) samples.set(page.articleId, page.text?.trim().slice(0, 1500) || sample(page.blocks));
    });
    for (const row of batch) {
      let id: string | undefined = row.id;
      const text = samples.get(row.id);
      let readable = !!text;
      for (let depth = 0; !readable && id && depth < 4; depth++) {
        readable = blobs.has(id);
        if (readable) break;
        const item: ArticleSummary | undefined = byId.get(id) ?? (!all ? await db.articleSummaries.get(id) : undefined);
        id = item?.sourceArticleId;
      }
      result.push({ ...row, role: classifyMaterial({...row,sample:text}), readability: readable ? 'ok' : 'missing-original' });
    }
  }
  return result;
}
