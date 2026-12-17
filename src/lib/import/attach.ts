import { parseFile } from './index';
import { db, storeBinary } from '../db';
import { emitArticlesChanged } from '../articles';
import { countWords } from '../text';
import type { ArticleSummary } from '../types';

export async function attach(articleId: string, file: File) {
  const initial = await db.articleSummaries.get(articleId);
  if (!initial || initial.deletedAt !== undefined) throw new Error('资料不存在或已删除');
  const extension = file.name.split('.').pop()?.toLowerCase();
  const kind = extension === 'txt' ? 'text' : extension === 'md' ? 'markdown'
    : extension === 'html' || extension === 'htm' ? 'web' : extension;
  if (initial.kind !== kind) throw new Error('文件类型与原资料不一致');
  const {article:parsed,assets} = await parseFile(file);
  if (parsed.kind !== initial.kind) throw new Error('文件类型与原资料不一致');
  const blob = assets?.blob ?? {data:await file.arrayBuffer(),fileName:file.name,size:file.size,mimeType:file.type || 'application/octet-stream'};
  const result = await db.transaction('rw', db.articleSummaries, db.articles, db.materialBlobs, db.materialPages, async ()=>{
    const latest = await db.articleSummaries.get(articleId);
    if (!latest || latest.deletedAt !== undefined || latest.kind !== parsed.kind) throw new Error('资料已变动，请刷新后重试');
    if (await db.materialBlobs.where(':id').equals(articleId).count()) throw new Error('资料已有原件，未覆盖');
    const warnings: string[] = [];
    if (latest.pageCount && parsed.pageCount && latest.pageCount !== parsed.pageCount) {
      warnings.push(`原资料为 ${latest.pageCount} 页，补回的文件为 ${parsed.pageCount} 页，请核对页码和原有标注。`);
    }
    const old = await db.articles.get(articleId);
    const keep = old?.blocks.some(b=>b.text.trim());
    const blocks = keep ? old!.blocks : parsed.blocks;
    const updatedAt = Date.now();
    const summary: ArticleSummary = { ...latest, hasBlob:true, updatedAt,
      pageCount:parsed.pageCount ?? latest.pageCount,
      wordCount: keep ? latest.wordCount : blocks.reduce((sum,b)=>sum+countWords(b.text),0) };
    await db.materialBlobs.add({...blob,data:storeBinary(blob.data),articleId,updatedAt});
    if (!keep) await db.articles.put({id:articleId,blocks});
    if (assets?.pages?.length) {
      const prior = await db.materialPages.bulkGet(assets.pages.map(p=>[articleId,p.page]));
      const missing = assets.pages.filter((_,i)=>!prior[i]?.text.trim() && !prior[i]?.blocks?.some(b=>b.text.trim()));
      await db.materialPages.bulkPut(missing.map(p=>({...p,articleId})));
    }
    await db.articleSummaries.put(summary);
    return {article:{...summary,blocks},warnings};
  });
  emitArticlesChanged();
  return result;
}
