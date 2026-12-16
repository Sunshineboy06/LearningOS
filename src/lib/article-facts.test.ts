import { expect, it } from 'vitest';
import './study-fixture';
import { createArticle, getArticleReadability, listArticles, updateArticleMeta } from './articles';
import { classifyMaterial } from './material-role';
import { getTodayPlan } from './vocab';
import { db } from './db';
import { exportBackupJson, importBackupJson } from './backup';

it('distinguishes blank, scanned, text, page-only, and shared originals after light restore', async () => {
  const blank = { kind: 'pdf' as const, title: '扫描件', blocks: [] };
  const scanned = await createArticle(blank, { blob: { data: new ArrayBuffer(4), size: 4, mimeType: 'application/pdf' } });
  const copy = await createArticle({...blank, sourceArticleId: scanned.id});
  const text = await createArticle({...blank, blocks: [{type:'p', text:'正文'}]});
  const pages = await createArticle(blank, {pages:[{page:1,text:' '},{page:2,text:'page text'}]});
  const missing = await createArticle({...blank, blocks:[{type:'p',text:' '}], hasBlob:true});
  const articles = [scanned,copy,text,pages,missing];
  const rows = await listArticles();
  const expected = ['ok','ok','ok','ok','missing-original'];
  expect(articles.map(a=>rows.find(r=>r.id===a.id)?.readability)).toEqual(expected);
  expect(await Promise.all(articles.map(a=>getArticleReadability(a.id)))).toEqual(expected);
  const backup = await exportBackupJson({includeBlobs:false});
  await db.materialBlobs.clear();
  await importBackupJson(backup.json,{mode:'replace',skipPreRestoreSnapshot:true});
  expect(await getArticleReadability(scanned.id)).toBe('missing-original');
  expect(await getArticleReadability(copy.id)).toBe('missing-original');
});

it('does not suggest an empty article as a reading assignment',async()=>{
  await createArticle({kind:'pdf',title:'扫描件',blocks:[]});
  expect((await getTodayPlan()).reading).toBeNull();
});

it('uses explicit override, source, course and sample language in order', async () => {
  const a = {title:'资料',kind:'sample' as const};
  expect(classifyMaterial(a)).toBe('english-reading');
  for (const sourceType of ['textbook','slides','notes','exercise'] as const) {
    expect(classifyMaterial({...a,sourceType,sample:'Book'})).toBe('course-material');
  }
  expect(classifyMaterial({...a,spaceId:'c'})).toBe('course-material');
  const {id} = await createArticle({title:'Exam',kind:'pdf',blocks:[{type:'p',text:'概率论期末试题'}]});
  expect((await listArticles())[0].role).toBe('course-material');
  await updateArticleMeta(id,{spaceId:'s',sourceType:'exercise',roleOverride:'english-reading'});
  expect((await listArticles())[0].role).toBe('english-reading');
  await updateArticleMeta(id,{roleOverride:undefined});
  expect((await listArticles())[0].role).toBe('course-material');
});
