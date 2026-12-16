import { expect, it, vi } from 'vitest';
import { mockAI } from './study-fixture';
import { db } from './db';
import { pool } from './practice-materials';
import { generatePracticePrompt, nextPracticePrompt, savePassageToShelf } from './english';
import { listArticles } from './articles';

it('provides distinct offline prompts at both levels within the requested lengths',()=>{
  expect(new Set(pool.map(p=>p.id)).size).toBe(pool.length);
  expect(new Set(pool.map(p=>p.body)).size).toBe(pool.length);
  for(const level of ['cet4','cet6']) {
    const group = pool.filter(p=>p.level===level);
    for(const kind of ['cet_writing','zh_to_en','passage']) {
      const rows = group.filter(p=>p.kind===kind);
      expect(rows.length).toBeGreaterThanOrEqual(kind==='passage'?12:20);
      for(const row of rows) {
        if(kind==='passage') {
          expect(row.body.trim().split(/\s+/).length).toBeGreaterThanOrEqual(150);
          expect(row.body.trim().split(/\s+/).length).toBeLessThanOrEqual(250);
          expect(row.body).not.toMatch(/\p{Script=Han}/u);
        } else if (kind==='zh_to_en') {
          expect(row.body.match(/\p{Script=Han}/gu)?.length).toBeGreaterThanOrEqual(140);
          expect(row.body.length).toBeLessThanOrEqual(200);
        }
      }
    }
  }
});

it('rotates, skips excluded IDs and practiced content and wraps after exhaustion',async()=>{
  const opts = {level:'cet4',kind:'cet_writing'} as const;
  const group = pool.filter(p=>p.kind===opts.kind && p.level===opts.level);
  expect((await nextPracticePrompt(opts)).id).toBe(group[0].id);
  expect((await nextPracticePrompt({...opts,excludeIds:[group[1].id]})).id).toBe(group[2].id);
  const records = group.map((p,i)=>({...opts,id:p.id,prompt:p.body,text:'answer',issues:[],expressions:[],createdAt:i}));
  await db.writingAttempts.bulkAdd(records.slice(0,-1));
  expect((await nextPracticePrompt(opts)).id).toBe(group.at(-1)!.id);
  await db.writingAttempts.add(records.at(-1)!);
  expect((await nextPracticePrompt(opts)).id).toBe(group[0].id);
  expect(fetch).not.toHaveBeenCalled();
});

it('saves a passage just once under concurrent clicks',async()=>{
  const p = await nextPracticePrompt({kind:'passage',level:'cet6'});
  const [a,b] = await Promise.all([savePassageToShelf(p),savePassageToShelf(p)]);
  expect(a.id).toBe(b.id);
  expect(await listArticles()).toMatchObject([{id:a.id,role:'english-reading'}]);
  await expect(savePassageToShelf({...p,kind:'zh_to_en'})).rejects.toThrow();
});

it('uses error patterns, rejects wrong languages, retries once and stops on cancellation',async()=>{
  const options = {level:'cet6',kind:'passage'} as const;
  await expect(generatePracticePrompt(options)).rejects.toMatchObject({code:'no-key'});
  const issue = {kind:'grammar' as const,excerpt:'he do',suggestion:'he does',explanation:'主谓一致'};
  await db.writingAttempts.add({id:'a',kind:'cet_writing',level:'cet6',prompt:'题目',text:'a',
    issues:[issue,issue],expressions:[],createdAt:1});
  const log = mockAI({title:'wrong',body:'中文'.repeat(80)});
  await expect(generatePracticePrompt(options)).rejects.toMatchObject({code:'parse'});
  expect(log).toHaveLength(2);
  expect(JSON.stringify(log[0].messages)).toContain('he does');
  const prompt = pool.find(p=>p.kind==='zh_to_en')!;
  const valid = mockAI({title:'翻译',body:prompt.body});
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({choices:[{message:{content:'{"body":"English"}'}}]}));
  expect(await generatePracticePrompt({...options,kind:'zh_to_en',focus:'文化'})).toMatchObject({source:'ai',body:prompt.body});
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(valid[0].messages)).toContain('文化');
  await expect(generatePracticePrompt({...options,signal:AbortSignal.abort()})).rejects.toMatchObject({code:'aborted'});
  expect(fetch).toHaveBeenCalledTimes(2);
});
