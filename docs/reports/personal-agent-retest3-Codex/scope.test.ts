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
 ['数学分析明天考试，帮我对比高数讲义里的导数和微分。',false],
 ['数学分析明天考试。帮我对比高数讲义里的导数和微分。',false],
 ['数学分析明天考试，帮我对比数学分析讲义和高数讲义里的极限定义。',true],
 ['数学分析的作业写完了，帮我区分高数里的连续和可导。',false],
] as const)('对照对象 %s',async(text,allowed)=>{
 const {send}=await fixture()
 const sent=mock(search)
 await send(text)
 expect(sent[0]).toBe(false)
 expect(sent.slice(1).some(Boolean)).toBe(allowed)
})
it.each([
 ['我已经做了一张导数闪卡，能解释一下差商吗？',0],
 ['老师让我们做一张导数闪卡，请你现在帮我做一张。',1],
 ['我已经做了一张导数闪卡，请你再帮我做一张。',1],
] as const)('动作主体 %s',async(text,count)=>{
 const {send}=await fixture()
 mock(card)
 await send(text)
 expect(await db.flashcards.count()).toBe(count)
})
it.each([
 ['好的',0],
 ['存到数学分析。',1],
 ['先取消。',0],
 ['数学分析明天考试。',0],
 ['先取消。数学分析明天考试。',0],
 ['数学分析',1],
] as const)('多课程目标续答 %s',async(text,count)=>{
 const {send}=await fixture(true)
 mock(card,'要放在哪门课？')
 await send('把导数做成一张闪卡。')
 expect(await db.flashcards.count()).toBe(0)
 const pending=(await db.metadata.toArray()).find(m=>m.key.endsWith('agent-clarify-active'))
 expect(JSON.parse(pending?.value??'{}')).toMatchObject({tool:'make_card',kind:'course_disambiguation'})
 mock('[[学习工具:{"tool":"make_card","args":{"front":"导数","back":"差商极限","courseName":"数学分析"}}]]')
 await send(text)
 const cards=await db.flashcards.toArray()
 expect(cards).toHaveLength(count)
 if(count) expect(cards[0].spaceId).toBe('数学分析')
})


