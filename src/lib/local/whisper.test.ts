import { expect,it,vi } from 'vitest';
import type { AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';
import { seedCourses } from '../study-fixture';
import { createLesson,confirmLessonNotes } from '../lessons';
import { createKnowledgePoint } from '../knowledge';
import { db } from '../db';
import { courseTerms } from './course-terms';
import { chineseText,instruction,MAX_PREFIX,promptEcho,promptFor } from './whisper-text';
import { recognizeWindow } from './whisper';
import { decodedSource,RATE,transcribe } from './audio';
import pairs from './zh-pairs.txt?raw';

it('keeps an unambiguous set of Han keys and leaves ASCII, times and numbers intact',()=>{
  const entries=pairs.match(/../gu)!;
  expect(entries.every(p=>/^\p{Script=Han}{2}$/u.test(p))).toBe(true);
  expect(new Set(entries.map(p=>p[0])).size).toBe(entries.length);
  expect(chineseText('[03:07] 同學們,今天學習函數的變化率! 課後練習:請計算 1,024.50;下一題?'))
    .toBe('[03:07] 同学们，今天学习函数的变化率！ 课后练习：请计算 1,024.50；下一题？');
  expect(chineseText('[120:09] 這裡的 HTTP/2 與 API v3.8.1。Time: 12:34; hi, friend! OK?'))
    .toBe('[120:09] 这里的 HTTP/2 与 API v3.8.1。Time: 12:34; hi, friend! OK?');
  expect(chineseText('臺灣的實驗結果顯著。變量、極限、導數、錄音與簡體中文轉寫。'))
    .toBe('台湾的实验结果显著。变量、极限、导数、录音与简体中文转写。');
  expect(chineseText('結果是 3.14? OK! 下一步:比例 1:2,請回答!'))
    .toBe('结果是 3.14？ OK! 下一步：比例 1:2，请回答！');
  expect(chineseText('倒數與導數不同。')).toBe('倒数与导数不同。');
});

it('uses the current course, its active knowledge points and only confirmed Markdown',async()=>{
  await seedCourses('math','other');
  const lesson=await createLesson({spaceId:'math',title:'微分'});
  const prior=await createLesson({spaceId:'math'});
  const foreign=await createLesson({spaceId:'other'});
  const removed=await createLesson({spaceId:'math'});
  await db.lessons.update(lesson.id,{draftMarkdown:'## 草稿\n**猜测**'});
  await confirmLessonNotes(prior.id,'## 变化率\n**函数**的极限与__比值__。\n```\n# 代码\n```');
  await confirmLessonNotes(foreign.id,'## 其它课程');
  await db.lessons.update(removed.id,{notesMarkdown:'**回收站**',deletedAt:1});
  await createKnowledgePoint({spaceId:'other',name:'外语'});
  const hidden=await createKnowledgePoint({spaceId:'math',name:'隐藏'});
  await db.knowledgePoints.update(hidden.id,{deletedAt:1});
  await createKnowledgePoint({spaceId:'math',name:'函数'});
  await createKnowledgePoint({spaceId:'math',name:'微分'});
  await createKnowledgePoint({spaceId:'math',name:'导数'});
  const terms=await courseTerms(lesson.id);
  expect(terms.slice(0,3)).toEqual(['math','微分','函数']);
  expect(terms.sort()).toEqual(['math','微分','函数','变化率','比值','导数'].sort());
  expect(await courseTerms('missing')).toEqual([]);
  expect(fetch).not.toHaveBeenCalled();
});

const encode=(text:string)=>Array.from(text,c=>c.charCodeAt(0));
it('counts actual token IDs, reserves preceding text, and removes duplicate or excess terms',()=>{
  const terms=['函數','函数',...Array.from({length:50},(_,i)=>'知识点'+i)];
  const hint=promptFor(s=>encode(s).flatMap(n=>[n,n]),terms,'这是一句话。'.repeat(30)+'上一段结尾',true);
  expect(hint.ids.length+5).toBeLessThanOrEqual(MAX_PREFIX);
  expect(hint.prompt).toContain(instruction);
  expect(hint.body.split('、').filter(t=>t==='函数')).toHaveLength(1);
  expect(hint.body).not.toContain('知识点49');
  expect(hint.context.endsWith('上一段结尾')).toBe(true);
  expect(promptFor(encode,[],'',true).prompt.trim()).toBe(instruction);
  expect(promptFor(encode,terms,'',false).ids).toEqual([]);
});

it('rejects prompt copies and near copies without deleting a real explanation of a term',()=>{
  const hint=promptFor(encode,['数学分析','函数的极限','求导公式'],'这是一段上文内容。',true);
  expect(promptEcho(hint.prompt.replace('简体','简休'),hint)).toBe(true);
  expect(promptEcho(hint.body,hint)).toBe(true);
  expect(promptEcho(instruction,hint)).toBe(true);
  expect(promptEcho(instruction+instruction,hint)).toBe(true);
  expect(promptEcho(instruction+hint.body,hint)).toBe(true);
  expect(promptEcho('先求函数的极限，再看它是否连续。',hint)).toBe(false);
  expect(promptEcho('求导公式',hint)).toBe(false);
});

function fakeAsr(results:string[],detected=102) {
  const prompts:number[][]=[];
  const pipeline={
    processor:async()=>({input_features:{}}),
    tokenizer:{model:{convert_tokens_to_ids:()=>[110,100,102,101,105,106]},encode,
      decode:(ids:number[])=>String.fromCharCode(...ids)},
    model:{generate:vi.fn(async({decoder_input_ids:ids})=>{
      if (ids.length!==1) prompts.push(ids);
      const tokens=ids.length===1?[detected]:encode(results.shift()!);
      return {data:BigInt64Array.from([...ids,...tokens],BigInt),dispose(){}};
    })}
  };
  return {asr:pipeline as unknown as AutomaticSpeechRecognitionPipeline,prompts};
}

it('decodes only generated tokens, passes a simplified suffix, and drops a hallucinated prompt window',async()=>{
  const {asr,prompts}=fakeAsr(['同學們,以下是第一個例題。',instruction,'現在開始下一題!']);
  const samples=decodedSource([new Float32Array(RATE*60).fill(.2)]);
  const result=await transcribe(samples,'zh',(audio,opts,previous)=>
    recognizeWindow(asr,audio,opts.language,['高等数学'],previous),()=>{});
  expect(result).toBe('[00:00] 同学们，以下是第一个例题。\n[00:56] 现在开始下一题！');
  expect(prompts[0][0]).toBe(110);
  expect(prompts[0].slice(-4)).toEqual([100,102,105,106]);
  expect(String.fromCharCode(...prompts[1].slice(1,-4))).toContain('同学们，以下是第一个例题。');
  expect(fetch).not.toHaveBeenCalled();
});

it('detects Chinese before prompting in auto mode, works with no terms and leaves English unchanged',async()=>{
  const pcm=new Float32Array(16000);
  const {asr,prompts}=fakeAsr(['數學課,開始!']);
  expect(await recognizeWindow(asr,pcm,undefined,[],'')).toBe('数学课，开始！');
  expect(prompts[0].slice(-4)).toEqual([100,102,105,106]);
  for (const lang of ['en',undefined]) {
    const english=fakeAsr(['Read Chapter 2: Warm up, please!'],101);
    expect(await recognizeWindow(english.asr,pcm,lang,['函数'],'')).toBe('Read Chapter 2: Warm up, please!');
    expect(english.prompts).toEqual([[100,101,105,106]]);
  }
});
