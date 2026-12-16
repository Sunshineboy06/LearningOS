// @vitest-environment node
import { it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { startService } from '../server/index.mjs';
import { hash } from '../server/files.mjs';
import { db } from '../src/lib/db';
import { getArticleBlob } from '../src/lib/articles';
import { getLessonAssetBlob } from '../src/lib/lessons-store';
import { exportBackupJson } from '../src/lib/backup';
import { globalSearch } from '../src/lib/search';
import { migrateToLocalService, setDataBackend, onDataBackendChanged, getDataBackendStatus } from '../src/lib/data-backend';
import { synchronize, stop } from '../src/lib/storage/replicate';
import { pending } from '../src/lib/storage/outbox';

const real = globalThis.fetch;
let service, temp, offline, requests;
const bytes = new TextEncoder().encode('Learning OS sample bytes');
const sha = hash(bytes);
beforeEach(async () => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(),'lo-migration-'));
  service = await startService({data:temp,port:0});
  const base = 'http://127.0.0.1:'+service.port;
  const token = fs.readFileSync(path.join(temp,'.token'),'utf8');
  const storage = new Map();
  vi.stubGlobal('localStorage',{getItem:k=>storage.get(k) ?? null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)});
  vi.stubGlobal('document',{querySelector:()=>({content:token})});
  offline = false;
  requests = [];
  vi.stubGlobal('fetch',vi.fn(async (url,init) => {
    requests.push([url,init.method ?? 'GET']);
    if (offline) throw new TypeError('offline');
    return real(base+url,{...init,headers:{...init.headers,origin:base}});
  }));
  await db.open();
});
afterEach(async () => {
  await setDataBackend('indexeddb');
  stop();
  await db.delete();
  vi.unstubAllGlobals();
  await service.close();
  if (path.dirname(path.resolve(temp)) === path.resolve(os.tmpdir()) && /^lo-migration-\w+$/.test(path.basename(temp)))
    fs.rmSync(temp,{recursive:true,force:true});
});

async function seed() {
  await db.articles.add({id:'a',blocks:[{type:'p',text:'微积分基本定理'}]});
  await db.articleSummaries.add({id:'a',title:'Calculus',kind:'pdf',createdAt:1,updatedAt:2});
  await db.materialPages.add({articleId:'a',page:1,text:'微积分'});
  await db.materialBlobs.add({articleId:'a',mimeType:'application/pdf',data:bytes.buffer,size:bytes.length,updatedAt:2});
  await db.objects.add({sha256:sha,blob:bytes.buffer,mime:'application/pdf',size:bytes.length,refCount:1});
  await db.lessonAssets.add({id:'f',lessonId:'l',spaceId:'c',mime:'application/pdf',sha256:sha,text:'板书导数'});
  await db.spaces.add({id:'c',name:'数学分析'});
  await db.lessons.add({id:'l',spaceId:'c',title:'连续性',updatedAt:2});
  await db.knowledgeNotes.add({id:'n',title:'连续',spaceId:'c',lessonId:'l',markdown:'函数',path:'courses/连续.md',
    layer:'knowledge',createdAt:1,updatedAt:2,links:[],sources:[]});
  await db.exerciseAttempts.add({setId:'s',answer:[],result:{}});
  await db.metadata.add({key:'sample-seeded'});
}

it('migrates a full sample over real HTTP twice, hydrates a fresh cache, and lazily restores bytes',async () => {
  await seed();
  expect((await getDataBackendStatus()).serviceAvailable).toBe(true);
  const phases = [];
  const report = await migrateToLocalService({onProgress:p=>phases.push(p.phase)});
  expect(report,JSON.stringify(report)).toMatchObject({ok:true,objects:{files:2,deduplicated:1,bytes:bytes.length*2}});
  if (process.env.LO_SHOW_REPORT) console.log('MIGRATION_REPORT='+JSON.stringify(report));
  expect(new Set(phases)).toEqual(new Set(['export','upload','verify','done']));
  expect(Object.keys(report.tables)).toHaveLength(db.tables.length);
  expect((await migrateToLocalService()).objects.deduplicated).toBe(2);
  expect(await db.articles.count()).toBe(1);
  expect(service.store.row('objects',sha).blob).toEqual({$blob:sha});
  expect(service.store.meta('migratedAt')).toBeTruthy();
  await setDataBackend('indexeddb');
  await db.delete();
  await db.open();
  const progress = [];
  const off = onDataBackendChanged(()=> { void getDataBackendStatus().then(s=>progress.push(s.hydration)); });
  requests = [];
  await setDataBackend('local-service');
  off();
  expect(progress[0]).toEqual({done:0,total:11});
  expect(progress.at(-1)).toBeUndefined();
  expect(progress.some(p=>p?.done===11)).toBe(true);
  expect(await db.materialPages.get(['a',1])).toBeTruthy();
  expect(await db.exerciseAttempts.get(1)).toBeTruthy();
  expect(requests.some(([path,method])=>path.includes('/objects/') || method==='PUT')).toBe(false);
  expect((await db.materialBlobs.get('a')).data).toEqual({$blob:sha});
  expect(new Uint8Array((await getArticleBlob('a')).data)).toEqual(bytes);
  expect(new Uint8Array(await (await getLessonAssetBlob('f')).arrayBuffer())).toEqual(bytes);
  expect((await db.objects.get(sha)).blob).toBeInstanceOf(ArrayBuffer);
  expect(await db.metadata.where('key').startsWith(pending).count()).toBe(0);
  expect(JSON.stringify(await exportBackupJson({includeBlobs:true}))).not.toContain('lo:v2:');
  const result = await globalSearch({query:'板书导数',mode:'keyword'});
  expect(result.hits[0]?.id).toBe('lesson:l');
  expect((await globalSearch({query:'微积分基本'})).hits.filter(h=>h.id==='article:a')).toHaveLength(1);
});
it('commits the outbox atomically, retries offline, pulls newer edits and stops when disabled',async () => {
  await setDataBackend('local-service');
  offline = true;
  await expect(db.transaction('rw',db.lessons,async () => {
    await db.lessons.put({id:'rollback'}); throw new Error('rollback');
  })).rejects.toThrow('rollback');
  expect(await db.metadata.where('key').startsWith(pending).count()).toBe(0);
  await db.lessons.put({id:'a',updatedAt:1});
  await db.lessons.update('a',{title:'测试',updatedAt:2});
  await db.exerciseAttempts.add({setId:'s'});
  await expect(synchronize()).rejects.toThrow();
  expect(await db.metadata.where('key').startsWith(pending).count()).toBe(2);
  db.close();
  await db.open();
  offline = false;
  await synchronize();
  expect(service.store.row('lessons','a').title).toBe('测试');
  expect(service.store.row('exerciseAttempts','1').setId).toBe('s');
  service.store.upsert('lessons',[{id:'a',title:'修改',updatedAt:3}]);
  await synchronize();
  expect((await db.lessons.get('a')).title).toBe('修改');
  // The winning server version may already be at or below our pull cursor.
  await db.lessons.put({id:'a',title:'过期',updatedAt:1});
  await synchronize();
  expect((await db.lessons.get('a')).title).toBe('修改');
  await db.lessons.clear();
  await synchronize();
  expect(service.store.row('lessons','a')).toBeUndefined();
  await setDataBackend('indexeddb');
  await db.lessons.add({id:'other'});
  await synchronize();
  expect(service.store.row('lessons','other')).toBeUndefined();
});
it('does not acknowledge an edit made during an upload',async () => {
  await setDataBackend('local-service');
  await db.lessons.put({id:'race',title:'初稿',updatedAt:1});
  const current = fetch;
  let edit = true;
  vi.stubGlobal('fetch',vi.fn(async (url,init) => {
    if (edit && init.method === 'PUT' && url.endsWith('/lessons')) {
      edit = false;
      await db.lessons.update('race',{title:'新稿',updatedAt:2});
    }
    return current(url,init);
  }));
  await synchronize();
  expect((await db.lessons.get('race')).title).toBe('新稿');
  expect(await db.metadata.where('key').startsWith(pending).count()).toBe(1);
  await synchronize();
  expect(service.store.row('lessons','race').title).toBe('新稿');
});
it('detects corrupted binary readback before activation',async () => {
  await db.objects.add({sha256:sha,blob:bytes.buffer,mime:'application/pdf',size:bytes.length,refCount:1});
  const current = fetch;
  vi.stubGlobal('fetch',vi.fn((url,init) => url.includes('/objects/') && !init.method ?
    new Response('bad') : current(url,init)));
  const report = await migrateToLocalService();
  expect(report.ok).toBe(false);
  expect(report.error).toContain('校验');
  expect(service.store.meta('migratedAt')).toBeUndefined();
  expect(new Uint8Array((await db.objects.get(sha)).blob)).toEqual(bytes);
});
it('can be cancelled during migration and retried',async () => {
  await db.lessons.add({id:'keep'});
  const controller = new AbortController();
  await expect(migrateToLocalService({signal:controller.signal,onProgress:p=>{
    if (p.phase === 'upload') controller.abort();
  }})).rejects.toMatchObject({name:'AbortError'});
  expect(service.store.meta('migratedAt')).toBeUndefined();
  expect(await db.lessons.count()).toBe(1);
  expect((await migrateToLocalService()).ok).toBe(true);
});

it('rejects count mismatch returned by mock fetch and leaves the source intact',async () => {
  await db.lessons.add({id:'keep'});
  const current = fetch;
  vi.stubGlobal('fetch',vi.fn((url,init) => url.endsWith('/counts') ? Response.json({lessons:0}) : current(url,init)));
  const report = await migrateToLocalService();
  expect(report.ok).toBe(false);
  expect(report.tables.lessons).toEqual({source:1,target:0});
  expect(await db.lessons.get('keep')).toBeTruthy();
  expect(service.store.meta('migratedAt')).toBeUndefined();
});

it('synchronizes daily vocabulary batches as user data', async () => {
  const row = { id:'daily', tag:'cet4', dailyNew:5, createdAt:1, updatedAt:2,
    batch:{day:'2026-12-17',items:[{word:'test'}],learned:[]} };
  await db.vocabPlans.put(row);
  expect((await migrateToLocalService()).tables.vocabPlans).toEqual({source:1,target:1});
  expect(service.store.row('vocabPlans','daily')).toEqual(row);
  await setDataBackend('indexeddb');
  await db.delete();
  await db.open();
  await setDataBackend('local-service');
  expect(await db.vocabPlans.get('daily')).toEqual(row);
  await db.vocabPlans.update('daily',{'batch.learned':['test'],updatedAt:3});
  await synchronize();
  expect(service.store.row('vocabPlans','daily').batch.learned).toEqual(['test']);
});
