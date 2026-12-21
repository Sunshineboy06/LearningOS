import {it, expect, vi} from 'vitest'
import {authorizeCrossCourseTransmission} from '../../../src/lib/agent/authz'
import {seedCourses} from '../../../src/lib/study-fixture'
import {setAiSettings} from '../../../src/lib/ai'
import {createChatSession,sendChatMessageStream} from '../../../src/lib/chat-store'
import {createLesson,confirmLessonNotes} from '../../../src/lib/lessons'

const HIGH_MARKER='PRIVATE_SYNTHETIC_HIGH_9137'
const searchHigh='[[学习工具:{"tool":"search","args":{"query":"极限","scope":"course","courseName":"高等数学"}}]]'

const courseMap=new Map<string,any>([
  ['calc',{id:'calc',name:'高等数学'}],
  ['analysis',{id:'analysis',name:'数学分析'}],
  ['physics',{id:'physics',name:'大学物理'}],
  ['complex',{id:'complex',name:'复变函数'}],
  ['linalg',{id:'linalg',name:'线性代数'}]
])
const calc={id:'calc',name:'高等数学'} as any
const physics={id:'physics',name:'大学物理'} as any
const complex={id:'complex',name:'复变函数'} as any
const linalg={id:'linalg',name:'线性代数'} as any
const check=(text:string,target:any)=>authorizeCrossCourseTransmission({rawUserContent:text,courseMap},target)

it.each([
  ['比较高等数学讲义','帮我比较高等数学讲义和本讲对极限的定义。',calc],
  ['比较高数讲义（别名）','帮我比较高数讲义和本讲对极限的定义。',calc],
  ['比较高等数学笔记','帮我比较高等数学笔记和本讲的笔记。',calc],
  ['比较大学物理讲义','帮我比较大学物理讲义和本讲对极限的定义。',physics],
  ['比较复变函数笔记','帮我比较复变函数笔记和本讲的定义。',complex],
  ['比较线性代数讲义','帮我比较线性代数讲义和本讲的定义。',linalg],
  ['比较一下高等数学','帮我比较一下高等数学讲义和本讲对极限的定义。',calc],
  ['对比高等数学','帮我对比高等数学讲义和本讲对极限的定义。',calc],
] as const)('课程名不被当程度副词（正例）：%s',(_label,text,target)=>{
  expect(check(text,target).allowed).toBe(true)
})

it.each([
  ['比较难','高等数学比较难，先讲讲本讲极限。',calc],
  ['要求比较高','高等数学要求比较高，先讲讲本讲。',calc],
  ['讲义里比较难的定理','在高等数学讲义里比较难的定理先跳过，只讲本讲。',calc],
  ['哪个比较难','高等数学和数学分析哪个比较难？',calc],
  ['比较抽象','高等数学比较抽象，先讲本讲。',calc],
  ['比较基础','高等数学比较基础，先讲本讲。',calc],
  ['内容比较多','高数内容比较多，先讲本讲。',calc],
  ['找老师办公室','我在找高等数学老师的办公室，先讲本讲。',calc],
  ['物理比较难','大学物理比较难，先讲讲本讲。',physics],
  ['复变函数比较抽象','复变函数比较抽象，先讲讲本讲。',complex],
] as const)('程度副词与背景仍不授权：%s',(_label,text,target)=>{
  expect(check(text,target).allowed).toBe(false)
})

async function swappedFixture(){
  await seedCourses('高等数学','数学分析')
  setAiSettings({baseUrl:'https://example.test/v1',apiKey:'test-key',model:'simulated'})
  const high=await createLesson({spaceId:'高等数学',title:'第一讲'})
  const analysis=await createLesson({spaceId:'数学分析',title:'第一讲'})
  await confirmLessonNotes(high.id,'极限定义 '+HIGH_MARKER)
  await confirmLessonNotes(analysis.id,'极限的邻域定义与数列极限的唯一性。'.repeat(40))
  const session=await createChatSession({sourceMode:'chat',spaceId:'数学分析',lessonId:analysis.id})
  const send=(content:string)=>sendChatMessageStream({content,sessionId:session.id,sourceMode:'chat'})
  return {send}
}
function mock(...outputs:string[]){
  const sent:boolean[]=[]
  vi.stubGlobal('fetch',vi.fn(async (_url,init)=>{
    sent.push(String(init.body).includes(HIGH_MARKER))
    return Response.json({choices:[{message:{content:outputs.shift()??'完成'},finish_reason:'stop'}]})
  }))
  return sent
}

it.each([
  ['比较高等数学讲义','帮我比较高等数学讲义和本讲对极限的定义。',true],
  ['比较高数讲义','帮我比较高数讲义和本讲对极限的定义。',true],
  ['比较高等数学笔记','帮我比较高等数学笔记和本讲的笔记。',true],
  ['讲义里比较难','在高等数学讲义里比较难的定理先跳过，只讲本讲。',false],
  ['要求比较高','高等数学要求比较高，先讲讲本讲极限。',false],
  ['比较难','高等数学比较难，先讲讲本讲极限。',false],
] as const)('聊天流授权边界：%s',async(_label,text,allowed)=>{
  const {send}=await swappedFixture()
  const sent=mock(searchHigh,'完成')
  await send(text)
  expect(sent[0]).toBe(false)
  expect(sent.slice(1).some(Boolean)).toBe(allowed)
})
