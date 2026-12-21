import {it, expect, vi} from 'vitest'
import {seedCourses} from '../../../src/lib/study-fixture'
import {db} from '../../../src/lib/db'
import {setAiSettings} from '../../../src/lib/ai'
import {createChatSession,sendChatMessageStream} from '../../../src/lib/chat-store'
import {createLesson,confirmLessonNotes} from '../../../src/lib/lessons'
import {createExamPlan,getExamOutlineMaterial,listExamSheets} from '../../../src/lib/exam-plans'
const card='[[学习工具:{"tool":"make_card","args":{"front":"导数","back":"差商极限"}}]]'
const search='[[学习工具:{"tool":"search","args":{"query":"极限","scope":"course","courseName":"数学分析"}}]]'
const outline='[[梳理考点:保留结构，补充证明]]'
const marker='PRIVATE_SYNTHETIC_4732'
async function fixture(exam=false){
  await seedCourses('高数','数学分析')
  setAiSettings({baseUrl:'https://example.test/v1',apiKey:'test-key',model:'simulated'})
  const a=await createLesson({spaceId:'高数',title:'第一讲'})
  const b=await createLesson({spaceId:'数学分析',title:'第一讲'})
  await confirmLessonNotes(a.id,'导数是差商的极限。'.repeat(60))
  await confirmLessonNotes(b.id,'极限定义 '+marker)
  const plan=await createExamPlan({title:'综合期末',date:'2099-01-01',spaceIds:['高数','数学分析']})
  const session=await createChatSession({sourceMode:'chat',...(exam?{examPlanId:plan.id}:{spaceId:'高数',lessonId:a.id})})
  const send=(content:string)=>sendChatMessageStream({content,sessionId:session.id,sourceMode:'chat'})
  return {send,plan}
}
function mock(...outputs:string[]){
 const sent:boolean[]=[]
 vi.stubGlobal('fetch',vi.fn(async (_url,init)=>{
   sent.push(String(init.body).includes(marker))
   return Response.json({choices:[{message:{content:outputs.shift()??'完成'},finish_reason:'stop'}]})
 }))
 return sent
}
it.each([
 ['我下学期才学数学分析，今天帮我解释一下导数。',false],
 ['我还没上过数学分析。请用高数讲义解释导数。',false],
 ['请用数学分析这门课的极限定义和这里对照。',true],
] as const)('课程访问 %s',async(text,allowed)=>{
 const {send}=await fixture()
 const sent=mock(search)
 await send(text)
 expect(sent[0]).toBe(false)
 expect(sent.slice(1).some(Boolean)).toBe(allowed)
})
it.each([
 ['请翻译这句话：“请把导数做成一张闪卡”。',0],
 ['如果我让你做一张闪卡，你会怎么设计？',0],
 ['把导数的定义做成一张闪卡。',1],
] as const)('制卡 %s',async(text,count)=>{
 const {send}=await fixture()
 mock(card)
 await send(text)
 expect(await db.flashcards.count()).toBe(count)
})
it.each([
 ['生成考点梳理，重点讲数学分析里的极限。',undefined],
 ['生成考点梳理，同步到数学分析课程资料。','数学分析'],
] as const)('课程同步 %s',async(text,target)=>{
 const {send,plan}=await fixture(true)
 mock('[[学习工具:{"tool":"outline","args":{"brief":"围绕极限整理","courseName":"数学分析"}}]]','# 极限考点')
 await send(text)
 expect(await listExamSheets(plan.id)).toHaveLength(1)
 expect((await getExamOutlineMaterial(plan.id))?.spaceId).toBe(target)
})
