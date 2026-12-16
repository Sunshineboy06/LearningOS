import { it, expect, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import '../study-fixture';
import { listDictionaryWords, saveWord, listSavedWords } from '../words';

it('pages published headwords in rank order and reads just the requested shards', async () => {
  const files = new Set<string>();
  vi.stubGlobal('fetch', async (url:URL) => {
    files.add(url.pathname);
    return new Response(await readFile('public' + url.pathname, 'utf8'));
  });
  const first = await listDictionaryWords({limit:3});
  expect(first.total).toBe(58226);
  expect(first.items.map(x=>x.word)).toEqual(['the','be','and']);
  expect(files.size).toBe(4);
  const opts = {query:' AB ',tag:'cet4' as const,limit:3};
  const initial = await listDictionaryWords(opts);
  expect(initial.items.length).toBe(3);
  for(const row of initial.items) {
    expect(row.word.toLowerCase().startsWith('ab')).toBe(true);
    expect(row.entry.tags).toContain('cet4');
    expect(row.saved).toBe(false);
  }
  expect((await listDictionaryWords({...opts,offset:1,limit:2})).items).toEqual(initial.items.slice(1));
  expect((await listDictionaryWords({...opts,offset:initial.total})).items).toEqual([]);
  const ctx = {articleId:'a',articleTitle:'一',sentence:'first'};
  const [a,b] = initial.items;
  const now = vi.spyOn(Date,'now').mockReturnValue(100000);
  const saved = await saveWord(a.entry,ctx);
  now.mockReturnValue(110000);
  await saveWord(b.entry,ctx);
  now.mockReturnValue(120000);
  await saveWord(a.entry,{...ctx,articleId:'b',sentence:'second'});
  expect((await listSavedWords())[0]).toMatchObject({word:saved.word,savedAt:100000,lastMarkedAt:120000});
  expect((await listDictionaryWords(opts)).items.map(x=>x.saved)).toEqual([true,true,false]);
});
