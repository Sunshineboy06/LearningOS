import Dexie from 'dexie';
import { expect, it } from 'vitest';
import { db } from './db';

it('opens a populated v7 database without changing any old table or index', async () => {
  const tables = db.tables.slice(0,db.tables.findIndex(t => t.name === 'lessons'));
  const schema = Object.fromEntries(tables.map(t => [t.name, [t.schema.primKey,...t.schema.indexes].map(k=>k.src).join(',')]));
  expect(schema.dictEnCache).toBeTruthy();
  await db.delete();
  const old = new Dexie(db.name);
  old.version(7).stores(schema);
  await old.open();
  await old.table('articles').put({id:'a',blocks:[{type:'p',text:'原始内容'}]});
  await old.table('dictEnCache').put({word:'test',updatedAt:1});
  old.close();
  await db.open();
  expect(db.verno).toBe(10);
  expect(db.tables.length).toBe(tables.length + 18);
  for (const [name, expected] of Object.entries(schema)) {
    const actual = db.table(name).schema;
    expect([actual.primKey,...actual.indexes].map(k=>k.src).join(',')).toBe(expected);
  }
  expect((await db.articles.get('a'))?.blocks[0].text).toBe('原始内容');
  expect(await db.dictEnCache.get('test')).toBeTruthy();
  expect(await db.lessons.count()).toBe(0);
});
