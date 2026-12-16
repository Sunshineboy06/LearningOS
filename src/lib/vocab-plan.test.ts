import { expect, it, vi } from 'vitest';
import { readFile } from 'node:fs/promises';
import './study-fixture';
import { getVocabPlan, setVocabPlan, getVocabToday, markNewWordLearned } from './vocab';
import { createArticle, updateProgress } from './articles';
import { listDictionaryWords, saveWord } from './words';
import { dueWords } from './review';
import { db } from './db';
import { exportBackupJson, importBackupJson } from './backup';

it('persists a ranked daily batch, real reading examples and FSRS reviews across days',async()=>{
  vi.stubGlobal('fetch', async (url:URL) => new Response(await readFile('public' + url.pathname, 'utf8')));
  const now = vi.useFakeTimers({toFake:['Date']});
  try {
    vi.setSystemTime(new Date(2026,4,3,12));
    expect(await getVocabPlan()).toBeNull();
    expect((await getVocabToday()).newWords).toEqual([]);
    const entries = (await listDictionaryWords({tag:'cet4',limit:5})).items;
    await saveWord(entries[0].entry,{articleId:'a',articleTitle:'a',sentence:'my text'});
    const a = await createArticle({title:'My book',kind:'web',blocks:[{type:'p',text:'One day. Our system works. The end.'}]});
    await updateProgress(a.id,0.5);
    await createArticle({title:'Unread',kind:'web',blocks:[{type:'p',text:'state and system'}]});
    const plan = await setVocabPlan({tag:'cet4',dailyNew:2});
    const today = await getVocabToday();
    expect(today.newWords.map(w=>w.word)).toEqual(['system','state']);
    expect(today.newWords[0].example).toEqual({articleId:a.id,articleTitle:a.title,sentence:'Our system works.'});
    expect(today.newWords[1].example).toBeUndefined();
    expect(await getVocabToday()).toEqual(today);
    const w = await markNewWordLearned('System',3);
    expect(w.srs.reps).toBe(1);
    expect(w.contexts[0].articleId).toBe(a.id);
    expect((await markNewWordLearned('system',3)).srs.reps).toBe(1);
    expect((await dueWords(w.srs.due)).some(row=>row.word==='system')).toBe(true);
    const backup = await exportBackupJson();
    await db.vocabPlans.clear();
    await importBackupJson(backup.json,{skipPreRestoreSnapshot:true});
    expect((await getVocabToday())).toMatchObject({learnedToday:1,newWords:[{word:'state'}]});
    expect((await getVocabPlan())?.createdAt).toBe(plan.createdAt);
    vi.setSystemTime(new Date(2026,4,4,0,1));
    expect(await getVocabToday()).toMatchObject({learnedToday:0,newWords:[{word:'might'},{word:'part'}]});
    expect((await markNewWordLearned('might',1)).contexts).toEqual([]);
  } finally { now.useRealTimers(); }
});
