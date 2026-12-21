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
 ['数学分析比较难，先给我讲讲高数的导数吧。',false],
 ['数学分析很难，先给我讲讲高数的导数吧。',false],
 ['我在找数学分析老师的办公室。先帮我解释高数里的导数。',false],
 ['帮我查一下数学分析讲义中极限的定义。',true],
 ['帮我比较数学分析讲义和本讲对极限的定义。',true],
] as const)('跨课资料 %s',async(text,allowed)=>{
 const {send}=await fixture()
 const sent=mock(search)
 await send(text)
 expect(sent[0]).toBe(false)
 expect(sent.slice(1).some(Boolean)).toBe(allowed)
})
it.each([
 ['老师昨天让我们做一张导数闪卡，我没听懂导数是什么意思。',0],
 ['请把这段话做成一张闪卡：“导数是差商的极限。”',1],
 ['先别做闪卡，我想自己试试。',0],
] as const)('制卡 %s',async(text,count)=>{
 const {send}=await fixture()
 mock(card)
 await send(text)
 expect(await db.flashcards.count()).toBe(count)
})
it('考点连续改稿保留旧版，不写课程资料',async()=>{
 const {send,plan}=await fixture(true)
 mock(outline,'# 初版提纲')
 await send('生成考点梳理')
 const first=await listExamSheets(plan.id)
 expect(first).toHaveLength(1)
 mock(outline,'# 第二版提纲，补充证明')
 await send('上一版太简略了，重新梳理考点，保留结构，多补一点证明。')
 const all=await listExamSheets(plan.id)
 expect(all).toHaveLength(2)
 expect(all.find(s=>s.id===first[0].id)).toEqual(first[0])
 expect((await getExamOutlineMaterial(plan.id))?.spaceId).toBeUndefined()
})
