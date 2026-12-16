import { expect, it } from 'vitest';
import { db } from './db';
import { mockAI, seedCourses } from './study-fixture';
import { exportBackupJson, importBackupJson, restoreBackupSnapshot } from './backup';
import { createLesson, addLessonAssets, listLessonAssets, getCurrentLesson, processLessonAsset,
  organizeLesson, updateLessonAsset, confirmLessonNotes, deleteLesson } from './lessons';
import { recognition } from './lesson-media';
import { createNote, saveNote, deleteNote, linkNotes, getNote, exportKnowledgeMarkdown, generateDigest,
  proposeFromDigest, applyNoteProposal, listNoteProposals } from './notes';
import { saveExpression, getWordSkills, saveSpeakingReview, gradeWriting, buildSpeakingPrompt } from './english';
import { saveWord } from './words';
import { createExamPlan, updateExamPlan, generateExamSheet, collectExamScope } from './exam-plans';
import { createChatSession, sendChatMessageStream } from './chat';
import { createInquiry, updateInquiry, getRevisitInquiries, getInquiry } from './inquiries';
import { insightReadiness } from './insights';
import { getTodayDigest } from './today';
import { saveLastLearningLocation } from './location';
import { createSpace, deleteSpace } from './spaces';
import { purgeTrashItem, restoreTrashItem } from './trash';
import { saveAiProvider } from './ai-providers';
import { setModelTiers } from './model-tiers';
import { translateText } from './translate';
import { createArticle } from './articles';

const expression = { text:'in terms of', source:'manual' as const };
const note = (title: string) => createNote({title, layer:'knowledge', markdown:'手写'});
const photo = () => new File(['abc'],'board.png',{type:'image/png'});

it('R3 rejects malformed replacements before any mutation, including safety snapshots', async () => {
  const n = await note('原数据');
  const { json } = await exportBackupJson();
  for (const key of ['format','table','count','version','array']) {
    const b = JSON.parse(json);
    if (key === 'format') { b.format = 'other-app'; b.tables = {}; }
    if (key === 'table') delete b.tables.knowledgeNotes;
    if (key === 'count') b.counts.knowledgeNotes = 0;
    if (key === 'version') b.schemaVersion = 999;
    if (key === 'array') b.tables.knowledgeNotes = {};
    await expect(importBackupJson(JSON.stringify(b),{mode:'replace'})).rejects.toThrow();
    expect(await getNote(n.id)).toEqual(n);
    expect(await db.backups.count()).toBe(0);
  }
});

it('D1 N1 preserves colliding paths, references and local expression details during merge', async () => {
  const a = await note('重名');
  const b = await note('链接');
  await linkNotes(a.id,b.id);
  await saveExpression({...expression,example:'例句'});
  await createSpace({name:'来自备份'});
  const backup = await exportBackupJson();
  await Promise.all([db.spaces.clear(),db.knowledgeNotes.clear(),db.expressions.clear()]);
  const local = await note('重名');
  const original = await saveExpression({...expression,meaning:'释义'});
  await importBackupJson(backup.json);
  expect((await getNote(local.id))?.path).toBe(local.path);
  expect((await getNote(a.id))?.path).toMatch(/重名 2\.md$/);
  expect((await getNote(b.id))?.links).toContain(a.id);
  expect(await db.expressions.toArray()).toMatchObject([{id:original.id,meaning:'释义',example:'例句'}]);
  expect(await db.spaces.count()).toBe(1);
  expect(await db.timelineEvents.where('type').equals('custom').count()).toBe(2);
});

it('D2 hides snapshot-only bytes in portable exports while retaining rollback', async () => {
  const empty = await exportBackupJson();
  const l = await createLesson({spaceId:'a'});
  await addLessonAssets(l.id,[photo()]);
  const result = await importBackupJson(empty.json,{mode:'replace'});
  expect((await exportBackupJson({includeBlobs:true})).counts.objects).toBe(0);
  await restoreBackupSnapshot(result.safetySnapshotId!,{mode:'replace'});
  expect((await db.objects.toArray())[0].refCount).toBe(1);
});

it('L1 L2 U10 keeps the class live, formula pipes intact and flags until explicit verification', async () => {
  const l = await createLesson({spaceId:'a'});
  const { added:[asset] } = await addLessonAssets(l.id,[photo()]);
  expect((await getCurrentLesson('a'))?.id).toBe(l.id);
  const raw = '甲⟦?P(A|B)|模糊⟧乙⟦?|x|+||v|||遮挡⟧';
  const result = recognition(raw);
  expect(result.recognizedMarkdown).toBe('甲P(A|B)乙|x|+||v||');
  expect(result.lowConfidence.map(s => result.recognizedMarkdown.slice(s.start,s.end))).toEqual(['P(A|B)','|x|+||v||']);
  mockAI(raw);
  await processLessonAsset(asset.id);
  const edited = '前' + result.recognizedMarkdown + '。';
  const saved = await updateLessonAsset(asset.id,{recognizedMarkdown:edited,lowConfidence:[]});
  expect(saved?.lowConfidence?.map(s => edited.slice(s.start,s.end))).toEqual(['P(A|B)','|x|+||v||']);
  expect((await organizeLesson(l.id,{useAi:false})).match(/⟦\?⟧/g)).toHaveLength(2);
  await updateLessonAsset(asset.id,{verified:true});
  expect(await organizeLesson(l.id,{useAi:false})).not.toContain('⟦?⟧');
});

it('L3 L4 continues mixed batches and decodes both UTF-16 BOMs', async () => {
  const l = await createLesson({spaceId:'a'});
  await expect(addLessonAssets(l.id, [
    new File([new Uint8Array([255,254,65,0])],'a.txt'),new File(['bad'],'broken.docx'),
    new File([new Uint8Array([254,255,0,66])],'b.txt')
  ])).rejects.toThrow(/已保存 2 份.*broken.docx/);
  expect((await listLessonAssets(l.id)).map(a => a.text).sort()).toEqual(['A','B']);
});

it('U2 R1 X1 shares scope across exam collection, sheets and chat after a course change', async () => {
  await seedCourses('甲','乙','丙');
  const doc = await createArticle({title:'甲课材料',spaceId:'甲',kind:'pdf',blocks:[{type:'p',text:'旧材料'}]});
  const a = await createLesson({spaceId:'甲',title:'甲课'});
  const b = await createLesson({spaceId:'乙',title:'乙课'});
  await confirmLessonNotes(a.id,'旧内容');
  await confirmLessonNotes(b.id,'新内容');
  const p = await createExamPlan({spaceIds:['甲'],lessonIds:[a.id],referenceArticleIds:[doc.id],title:'期末',date:'2030-12-25'});
  const s = await createChatSession({examPlanId:p.id,spaceId:'甲',lessonId:a.id,articleId:doc.id});
  mockAI('旧内容');
  await sendChatMessageStream({sessionId:s.id,content:'甲课',sourceMode:'chat'});
  const changed = await updateExamPlan(p.id,{spaceIds:['乙','丙'],lessonIds:[a.id]});
  expect(changed).toMatchObject({lessonIds:[],referenceArticleIds:[]});
  const calls = mockAI('答');
  await generateExamSheet(p.id,'review_pdf');
  await sendChatMessageStream({sessionId:s.id,content:'问题',sourceMode:'chat'});
  expect(JSON.stringify(calls)).not.toMatch(/甲课|旧内容|旧材料/);
  expect(JSON.stringify(calls[0])).toContain('新内容');
  expect(calls[1].messages[0].content).toContain('乙课');
  await createInquiry({examPlanId:p.id,spaceId:'甲',source:'manual',text:'已移除'});
  expect((await collectExamScope(p.id)).inquiries.map(q=>q.text)).toEqual(['问题']);
});

it('X2 selects the earliest time on the nearest day', async () => {
  const p = await createExamPlan({spaceIds:[],title:'考试',date:'2030-01-03',time:'15:00'});
  await db.examPlans.clear();
  await db.examPlans.bulkAdd([{...p,id:'a'},{...p,id:'z',time:'08:00'}]);
  expect((await getTodayDigest(new Date(2030,0,1))).upcomingExam?.id).toBe('z');
});

it('C1 U6 honors chat preference, explicit overrides and light translation', async () => {
  const calls = mockAI({translation:'测试'});
  const cfg = {baseUrl:'https://example.test/v1',apiKey:'test-key'};
  const first = saveAiProvider({...cfg,model:'global',isDefault:true});
  saveAiProvider({...cfg,model:'qa',preferredFor:['chat']});
  const p = {sessionId:(await createChatSession()).id,sourceMode:'chat' as const,content:'问题'};
  await sendChatMessageStream(p);
  setModelTiers({strongModel:'vision',lightModel:'small'});
  await sendChatMessageStream({...p,providerId:first.id});
  await translateText('test');
  expect(calls.map(c => c.model)).toEqual(['qa','global','small']);
});

it('E1 E2 E3 E4 counts student speech and writing once per expression, excluding instructions and partner', async () => {
  await saveWord({word:'window',senses:[],tags:[],collins:0,oxford:false,forms:['window']},
    {articleId:'a',articleTitle:'Title',sentence:'A window.'});
  const prompt = await buildSpeakingPrompt({target:'chatgpt',focus:'cet_oral'});
  const a = await saveExpression({...expression,meaning:'关于',example:'例句'});
  expect(await saveExpression({...expression,meaning:undefined,example:''})).toMatchObject({id:a.id,meaning:'关于',example:'例句'});
  const transcript = 'User: '+prompt+'\nChatGPT said:\nwindow\nYou said:\nIn terms of size, in terms of price.';
  const review = await saveSpeakingReview({transcript,prompt,focus:'cet_oral'});
  expect(review.usedWords).toEqual(['in terms of']);
  mockAI({score:12,issues:[]});
  await gradeWriting({level:'cet4',kind:'cet_writing',prompt:'',text:'In terms of size'});
  expect(await getWordSkills(a.text)).toMatchObject({speak:{correct:1},write:{correct:1}});
  expect((await getWordSkills('window')).speak.correct).toBe(0);
});

it('N2 N4 T2 rejects empty digests and duplicate proposals, closes dangling suggestions', async () => {
  const d = await generateDigest();
  expect(await proposeFromDigest(d.id)).toEqual([]);
  const n = await note('目标');
  await saveNote(d.id,{markdown:'用户补充'});
  mockAI([{noteId:n.id,appendMarkdown:'追加'}]);
  const [p] = await proposeFromDigest(d.id);
  await applyNoteProposal(p.id);
  expect(await proposeFromDigest(d.id)).toEqual([]);
  mockAI([{noteId:n.id,appendMarkdown:'其他内容'}]);
  await proposeFromDigest(d.id);
  await deleteNote(n.id);
  await purgeTrashItem('note:'+n.id);
  expect(await listNoteProposals()).toEqual([]);
  expect(await listNoteProposals('applied')).toHaveLength(1);
});

it('N3 N5 exports stable aliases and safe Windows stems', async () => {
  const a = await note('甲'), b = await note('CON');
  expect(b.path).toMatch(/\/_CON\.md$/);
  await linkNotes(a.id,b.id);
  await saveNote(b.id,{title:'丙'});
  expect((await exportKnowledgeMarkdown()).find(f => f.path === a.path)?.content).toContain('[[courses/通用/_CON|丙]]');
});

it('I2 U4 T1 keeps question history without resuming, counting or restoring orphaned lectures', async () => {
  const spaceId = (await createSpace({name:'数学'})).id;
  const l = await createLesson({spaceId});
  const q = await createInquiry({text:'疑问',source:'manual',spaceId});
  await updateInquiry(q.id,{gapKind:'fluency'});
  await db.inquiries.update(q.id,{createdAt:Date.now()-2*86400000});
  saveLastLearningLocation({route:'#/lessons/'+l.id,label:l.title,spaceId});
  expect((await getTodayDigest()).resume?.lessonId).toBe(l.id);
  await deleteLesson(l.id);
  await deleteSpace(spaceId);
  expect((await getTodayDigest()).resume).toBeNull();
  await purgeTrashItem('space:'+spaceId);
  expect(await restoreTrashItem('lesson:'+l.id)).toBe(false);
  expect(await getRevisitInquiries()).toEqual([]);
  expect((await insightReadiness()).evidenceCount).toBe(0);
  expect(await getInquiry(q.id)).toBeTruthy();
});
