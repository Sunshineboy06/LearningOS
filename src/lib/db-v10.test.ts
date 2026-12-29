import Dexie from 'dexie';
import { expect, it } from 'vitest';
import {db} from './db';

it('backfills v9 classifications and last marks without replacing manual or study data',async()=>{
  await db.delete();
  const old = new Dexie(db.name);
  old.version(9).stores(Object.fromEntries(db.tables.filter(t=>!['vocabPlans','semanticVectors'].includes(t.name)).map(t=>[t.name,
    [t.schema.primKey,...t.schema.indexes].map(index=>index.src).join(',')])));
  await old.open();
  await old.table('inquiries').bulkPut([{id:'a',text:'总结本页'},{id:'b',text:'你好',kind:'knowledge',kindSource:'user'}]);
  await old.table('words').bulkPut([{word:'a',savedAt:1,contexts:[{addedAt:5},{addedAt:2}]},
    {word:'b',savedAt:3,contexts:[]}]);
  old.close();
  await db.open();
  expect(await db.inquiries.get('a')).toMatchObject({kind:'general',kindSource:'rule'});
  expect(await db.inquiries.get('b')).toMatchObject({kind:'knowledge',kindSource:'user'});
  expect(await db.words.get('a')).toMatchObject({lastMarkedAt:5,savedAt:1});
  expect(await db.words.get('b')).toMatchObject({lastMarkedAt:3,savedAt:3});
  expect(await db.examPlans.count()).toBe(0);
});

it('reads v9 backups without a plans table and keeps a manual inquiry choice',async()=>{
  const {exportBackupJson,importBackupJson} = await import('./backup');
  const old = JSON.parse((await exportBackupJson()).json);
  old.schemaVersion = 9;
  delete old.tables.vocabPlans;
  delete old.counts.vocabPlans;
  delete old.tables.vocabBooks;
  delete old.counts.vocabBooks;
  for (const name of ['englishCoachSessions', 'englishCoachMaterials', 'englishCoachTasks', 'englishCoachDrafts', 'englishCoachMessages', 'chatFolders']) {
    delete old.tables[name];
    delete old.counts[name];
  }
  old.tables.inquiries = [{id:'old',text:'帮我总结'}, {id:'manual',text:'你好',kind:'knowledge',kindSource:'user'}];
  old.counts.inquiries = 2;
  await importBackupJson(JSON.stringify(old), {mode:'replace',skipPreRestoreSnapshot:true});
  expect(await db.inquiries.get('old')).toMatchObject({kind:'general',kindSource:'rule'});
  expect(await db.inquiries.get('manual')).toMatchObject({kind:'knowledge',kindSource:'user'});
});
