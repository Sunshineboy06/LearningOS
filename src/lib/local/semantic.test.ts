import { afterEach, expect, it, vi } from 'vitest';
import { seedCourses } from '../study-fixture';
import { db } from '../db';
import { createLesson,confirmLessonNotes } from '../lessons';
import { retrieveCompanionEvidence } from '../evidence';
import { globalSearch } from '../search';
import { getSemanticIndexStatus, rebuildSemanticIndex, onSemanticIndexChanged } from '../local-ai';
import { list } from './packs';
import { exportBackupJson } from '../backup';
import { embed,speechBusy } from './runner';
import { refresh } from './semantic';

vi.mock('./packs',()=>({service:()=>false,list:vi.fn()}));
vi.mock('./runner',()=>({embed:vi.fn(),speechBusy:vi.fn(()=>false)}));
const toggle=(enabled:boolean)=>vi.mocked(list).mockResolvedValue(enabled?
  [{pack:'embedding',state:'installed',modelId:'fake',sizeBytes:0}]:[]);
afterEach(async()=>{
  toggle(false);
  await refresh();
  vi.clearAllMocks();
});

async function course() {
  await seedCourses('math');
  const a=await createLesson({spaceId:'math',title:'第一节'});
  const b=await createLesson({spaceId:'math',title:'第二节'});
  await confirmLessonNotes(a.id,'面积 面积 面积 面积');
  await confirmLessonNotes(b.id,'面积来自定积分，the integral of a function.');
  return {a,b};
}
const search=(query:string)=>globalSearch({query,mode:'semantic',types:['lesson']});

it('fuses BM25 with normalized E5 hits, scopes search and indexes only committed changes',async()=>{
  const {a,b}=await course();
  toggle(true);
  vi.mocked(embed).mockImplementation(async texts=>texts.map(t=>new Float32Array(/integral|积分|求积/.test(t)?[1,0]:[0,1])));
  const change=vi.fn();
  const off=onSemanticIndexChanged(change);
  await refresh();
  expect(await getSemanticIndexStatus()).toMatchObject({pending:4,indexed:0});
  expect(await rebuildSemanticIndex()).toMatchObject({indexed:4,pending:0,running:false});
  expect((await retrieveCompanionEvidence('面积求积',{lessonId:a.id}))[0].lessonId).toBe(b.id);
  expect(await search('求积')).toMatchObject({semanticEngine:'embedding',hits:[{id:'lesson:'+b.id}]});
  expect((await globalSearch({query:'求积',mode:'all',types:['lesson']})).semanticEngine).toBe('embedding');
  expect((await globalSearch({query:'求积',mode:'keyword'})).semanticEngine).toBeUndefined();
  expect(JSON.stringify(await exportBackupJson())).not.toContain('semanticVectors');
  vi.mocked(speechBusy).mockReturnValueOnce(true);
  expect((await search('求积')).semanticEngine).toBeUndefined();
  vi.mocked(embed).mockClear();
  await db.lessons.update(a.id,{notesMarkdown:'新的定义'});
  await vi.waitFor(async()=>expect((await getSemanticIndexStatus()).pending).toBe(0));
  expect(embed).toHaveBeenCalledWith(['新的定义'],false,undefined);
  expect(embed).toHaveBeenCalledTimes(1);
  await db.lessons.update(b.id,{deletedAt:100});
  expect(await db.semanticVectors.count()).toBe(3);
  expect((await getSemanticIndexStatus()).indexed).toBe(3);
  await db.lessons.delete(a.id);
  expect((await getSemanticIndexStatus()).indexed).toBe(2);
  expect(change).toHaveBeenCalled();
  off();
  expect(fetch).not.toHaveBeenCalled();
});

it('preserves TF-IDF and BM25 exactly when missing, empty and on worker startup failure',async()=>{
  const {a}=await course();
  const snapshot=async()=>{
    const {tookMs,...result}=await search('面积');
    return {result,evidence:await retrieveCompanionEvidence('面积',{lessonId:a.id})};
  };
  toggle(false);
  await refresh();
  const baseline=await snapshot();
  expect(baseline.result.hits.length).toBeGreaterThan(0);
  expect(baseline.evidence.length).toBeGreaterThan(0);
  toggle(true);
  vi.stubGlobal('requestIdleCallback',()=>1);
  await refresh();
  expect(await snapshot()).toEqual(baseline);
  expect(embed).not.toHaveBeenCalled();
  vi.mocked(embed).mockImplementation(async texts=>texts.map(()=>new Float32Array([1,0])));
  await rebuildSemanticIndex();
  vi.mocked(embed).mockRejectedValue(new Error('load failure'));
  expect(await snapshot()).toEqual(baseline);
  await refresh();
  expect(await retrieveCompanionEvidence('面积',{lessonId:a.id})).toEqual(baseline.evidence);
  expect((await getSemanticIndexStatus()).available).toBe(false);
  expect(fetch).not.toHaveBeenCalled();
});
