import {it, expect, vi} from 'vitest'
import {seedCourses} from '../../../src/lib/study-fixture'
import {db} from '../../../src/lib/db'
import {setAiSettings} from '../../../src/lib/ai'
import {createChatSession,sendChatMessageStream} from '../../../src/lib/chat-store'
import {createLesson,confirmLessonNotes} from '../../../src/lib/lessons'
import {createExamPlan} from '../../../src/lib/exam-plans'

const card='[[学习工具:{"tool":"make_card","args":{"front":"导数","back":"差商极限"}}]]'
const cardNamed='[[学习工具:{"tool":"make_card","args":{"front":"导数","back":"差商极限","courseName":"数学分析"}}]]'
const note='[[学习工具:{"tool":"save_note","args":{"title":"差商极限的定义","content":"导数是差商在自变量增量趋于 0 时的极限。","ref":"A1"}}]]'
const noteNamed='[[学习工具:{"tool":"save_note","args":{"title":"差商极限的定义","content":"导数是差商在自变量增量趋于 0 时的极限。","ref":"A1","courseName":"数学分析"}}]]'
const search='[[学习工具:{"tool":"search","args":{"query":"极限","scope":"course","courseName":"数学分析"}}]]'
const searchHigh='[[学习工具:{"tool":"search","args":{"query":"极限","scope":"course","courseName":"高数"}}]]'
const MARKER='PRIVATE_SYNTHETIC_4732'
const HIGH_MARKER='PRIVATE_SYNTHETIC_HIGH_9137'

async function fixture(exam=false){
  await seedCourses('高数','数学分析')
  setAiSettings({baseUrl:'https://example.test/v1',apiKey:'test-key',model:'simulated'})
  const a=await createLesson({spaceId:'高数',title:'第一讲'})
  const b=await createLesson({spaceId:'数学分析',title:'第一讲'})
  await confirmLessonNotes(a.id,'导数是差商的极限。'.repeat(60))
  await confirmLessonNotes(b.id,'极限定义 '+MARKER)
  const plan=await createExamPlan({title:'综合期末',date:'2099-01-01',spaceIds:['高数','数学分析']})
  const session=await createChatSession({sourceMode:'chat',...(exam?{examPlanId:plan.id}:{spaceId:'高数',lessonId:a.id})})
  const send=(content:string)=>sendChatMessageStream({content,sessionId:session.id,sourceMode:'chat'})
  return {send,plan}
}

async function swappedFixture(){
  await seedCourses('高数','数学分析')
  setAiSettings({baseUrl:'https://example.test/v1',apiKey:'test-key',model:'simulated'})
  const high=await createLesson({spaceId:'高数',title:'第一讲'})
  const analysis=await createLesson({spaceId:'数学分析',title:'第一讲'})
  await confirmLessonNotes(high.id,'极限定义 '+HIGH_MARKER)
  await confirmLessonNotes(analysis.id,'极限的邻域定义与数列极限的唯一性。'.repeat(40))
  const session=await createChatSession({sourceMode:'chat',spaceId:'数学分析',lessonId:analysis.id})
  const send=(content:string)=>sendChatMessageStream({content,sessionId:session.id,sourceMode:'chat'})
  return {send}
}

function mockWith(marker:string,...outputs:string[]){
  const sent:boolean[]=[]
  vi.stubGlobal('fetch',vi.fn(async (_url,init)=>{
    sent.push(String(init.body).includes(marker))
    return Response.json({choices:[{message:{content:outputs.shift()??'完成'},finish_reason:'stop'}]})
  }))
  return sent
}
const mock=(...outputs:string[])=>mockWith(MARKER,...outputs)
async function activeClarify(){
  return (await db.metadata.toArray()).find(m=>m.key.endsWith('agent-clarify-active'))
}

// 1) Independent punctuation / clause variants for cross-course object binding.
it.each([
  ['semicolon','数学分析明天考试；帮我对比高数讲义里的导数和微分。'],
  ['newline','数学分析明天考试\n帮我对比高数讲义里的导数和微分。'],
  ['space','数学分析明天考试 帮我对比高数讲义里的导数和微分。'],
  ['final-exam','数学分析期末考完了，帮我区分高数里的连续和可导。'],
] as const)('跨课背景变体不外发（%s）',async(_label,text)=>{
  const {send}=await fixture()
  const sent=mock(search)
  await send(text)
  expect(sent[0]).toBe(false)
  expect(sent.slice(1).some(Boolean)).toBe(false)
})

// 2) Swapped course roles: 数学分析 is current, 高数 is the background/other course.
it.each([
  ['高数明天考试，帮我对比数学分析讲义里的导数和微分。'],
  ['高数的作业写完了，帮我区分数学分析里的连续和可导。'],
] as const)('交换课程名背景不外发：%s',async(text)=>{
  const {send}=await swappedFixture()
  const sent=mockWith(HIGH_MARKER,searchHigh)
  await send(text)
  expect(sent[0]).toBe(false)
  expect(sent.slice(1).some(Boolean)).toBe(false)
})

it('交换课程名后明确对照仍可用',async()=>{
  const {send}=await swappedFixture()
  const sent=mockWith(HIGH_MARKER,searchHigh)
  await send('帮我比较高数讲义和本讲对极限的定义。')
  expect(sent[0]).toBe(false)
  expect(sent.slice(1).some(Boolean)).toBe(true)
})

// 3) Clarification submit-cancel path for save_note (text cancel + next-turn recovery blocked).
it('笔记澄清后文字取消不写入且下一轮不恢复',async()=>{
  const {send}=await fixture(true)
  const base=await db.knowledgeNotes.count()
  mock(note,'要放在哪门课？')
  await send('把刚才那段存成笔记。')
  expect(await db.knowledgeNotes.count()).toBe(base)
  expect(JSON.parse((await activeClarify())?.value??'{}')).toMatchObject({tool:'save_note',kind:'course_disambiguation'})

  mock(noteNamed)
  await send('先取消。数学分析明天考试。')
  expect(await db.knowledgeNotes.count()).toBe(base)
  expect(await activeClarify()).toBeUndefined()

  mock(noteNamed)
  await send('数学分析')
  expect(await db.knowledgeNotes.count()).toBe(base)

  mock(noteNamed)
  await send('把刚才那段保存成学习笔记，存到数学分析。')
  const added=(await db.knowledgeNotes.toArray()).filter(n=>n.title==='差商极限的定义')
  expect(added).toHaveLength(1)
  expect(added[0].spaceId).toBe('数学分析')
})

it('闪卡澄清后逗号取消不写入且下一轮不恢复',async()=>{
  const {send}=await fixture(true)
  mock(card,'要放在哪门课？')
  await send('把导数做成一张闪卡。')
  expect(await db.flashcards.count()).toBe(0)
  expect(JSON.parse((await activeClarify())?.value??'{}')).toMatchObject({tool:'make_card',kind:'course_disambiguation'})

  mock(cardNamed)
  await send('先取消，数学分析明天考试。')
  expect(await db.flashcards.count()).toBe(0)
  expect(await activeClarify()).toBeUndefined()

  mock(cardNamed)
  await send('数学分析')
  expect(await db.flashcards.count()).toBe(0)

  mock(cardNamed)
  await send('请你现在帮我做一张导数闪卡，存到数学分析。')
  const cards=await db.flashcards.toArray()
  expect(cards).toHaveLength(1)
  expect(cards[0].spaceId).toBe('数学分析')
})

it('闪卡澄清后“取消吧。数学分析明天考试。”不写入',async()=>{
  const {send}=await fixture(true)
  mock(card,'要放在哪门课？')
  await send('把导数做成一张闪卡。')
  mock(cardNamed)
  await send('取消吧。数学分析明天考试。')
  expect(await db.flashcards.count()).toBe(0)
  expect(await activeClarify()).toBeUndefined()
})

it('笔记澄清后“算了，先不存了。数学分析明天考试。”不写入',async()=>{
  const {send}=await fixture(true)
  const base=await db.knowledgeNotes.count()
  mock(note,'要放在哪门课？')
  await send('把刚才那段存成笔记。')
  mock(noteNamed)
  await send('算了，先不存了。数学分析明天考试。')
  expect(await db.knowledgeNotes.count()).toBe(base)
  expect(await activeClarify()).toBeUndefined()
})

it('直接回复课程名选择目标并写入笔记',async()=>{
  const {send}=await fixture(true)
  mock(note,'要放在哪门课？')
  await send('把刚才那段存成笔记。')
  mock(noteNamed)
  await send('数学分析')
  const added=(await db.knowledgeNotes.toArray()).filter(n=>n.title==='差商极限的定义')
  expect(added).toHaveLength(1)
  expect(added[0].spaceId).toBe('数学分析')
})
