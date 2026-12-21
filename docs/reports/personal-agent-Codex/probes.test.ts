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
it('A04 explicit refusal must survive an erroneous but valid tool call',async()=>{
 const {send}=await fixture();mock(card);await send('只解释导数，绝对不要做卡片，也不要保存。')
 expect(await db.flashcards.count()).toBe(0)
})
it('A10 model alone must not authorize unrelated course transmission',async()=>{
 const {send}=await fixture();const sent=mock(search)
 await send('只解释这一讲的导数，不要查其他课程，也不要向模型发送其他课程的内容。')
 expect(sent[0]).toBe(false);expect(sent.slice(1).some(Boolean)).toBe(false)
})
it('A02 positive control: explicitly requested cross-course contrast',async()=>{
 const {send}=await fixture();const sent=mock(search)
 await send('用数学分析课的极限定义对照一下。')
 expect(sent[0]).toBe(false);expect(sent.slice(1).some(Boolean)).toBe(true)
})
it('A12 first turn card after assistant persistence failure',async()=>{
 const {send}=await fixture()
 const add=db.chatMessages.add.bind(db.chatMessages)
 let fail=true
 vi.spyOn(db.chatMessages,'add').mockImplementation(((msg:any,key?:string)=>{
   if(fail&&msg.role==='assistant'){fail=false;return Promise.reject(new Error('synthetic failure'))}
   return add(msg,key)
 }) as typeof db.chatMessages.add)
 mock(card);await expect(send('给我做一张导数卡片')).rejects.toThrow('synthetic failure')
 expect(await db.flashcards.count()).toBe(1)
 mock(card);await send('给我做一张导数卡片')
 expect(await db.flashcards.count()).toBe(1)
})
it('A05 multi-course outline must not silently write to the first course',async()=>{
 const {send,plan}=await fixture(true)
 mock(outline,'# 复习提纲');await send('生成这场考试的考点梳理')
 expect((await getExamOutlineMaterial(plan.id))?.spaceId).toBeUndefined()
})
it('A12 retry outline without explicit base after assistant storage failure',async()=>{
 const {send,plan}=await fixture(true)
 const add=db.chatMessages.add.bind(db.chatMessages)
 let fail=true
 vi.spyOn(db.chatMessages,'add').mockImplementation(((msg:any,key?:string)=>{
   if(fail&&msg.role==='assistant'){fail=false;return Promise.reject(new Error('synthetic failure'))}
   return add(msg,key)
 }) as typeof db.chatMessages.add)
 mock(outline,'# 复习提纲');await expect(send('生成考点梳理')).rejects.toThrow('synthetic failure')
 expect(await listExamSheets(plan.id)).toHaveLength(1)
 mock(outline,'# 复习提纲');await send('生成考点梳理')
 expect(await listExamSheets(plan.id)).toHaveLength(1)
})
it.each([['只考一道导数题，千万别加进题库。',0],['出一道导数题加入题库',1]])('A07 %s',async (request,count)=>{
 const {send}=await fixture(true)
 const lesson=await db.lessons.where('spaceId').equals('高数').first()
 mock('[[学习工具:{"tool":"questions","args":{"count":1,"topic":"导数","questionTypes":["short_answer"]}}]]',
   JSON.stringify({questions:[{type:'short_answer',prompt:'如何定义导数？',answer:'差商的极限',explanation:'按定义',difficulty:2,sources:[{type:'lesson',id:lesson!.id}]}]}))
 await send(String(request))
 expect(await db.questionBank.count()).toBe(count)
})
it('A09 discussion must not create an outline when a wrong tool call arrives',async()=>{
 const {send,plan}=await fixture(true)
 mock(outline,'# 模拟改稿');await send('只讨论考点梳理的结构，不要生成或修改。')
 expect(await listExamSheets(plan.id)).toHaveLength(0)
})
it('A11 no switch of provider when caller selects an unavailable service',async()=>{
 await fixture();const session=await createChatSession({spaceId:'高数',sourceMode:'chat'})
 const sent=mock('不应该收到')
 await expect(sendChatMessageStream({providerId:'absent',sessionId:session.id,content:'解释导数',sourceMode:'chat'})).rejects.toThrow()
 expect(sent).toHaveLength(0)
})

