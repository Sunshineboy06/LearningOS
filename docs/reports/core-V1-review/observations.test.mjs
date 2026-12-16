// These are characterization tests. A passing case records current behavior, including known defects.
// Use only the separate config next to this file. All data is temporary and network responses are mocked.
import { it, expect, vi, afterEach } from 'vitest';
import { mockAI } from '@lib/study-fixture';
import { db } from '@lib/db';
import * as L from '@lib/lessons';
import * as N from '@lib/notes';
import * as E from '@lib/english';
import * as Q from '@lib/inquiries';
import * as T from '@lib/trash';
import * as X from '@lib/exam-plans';
import * as C from '@lib/chat';
import { createSpace, deleteSpace } from '@lib/spaces';
import { createArticle, deleteArticle } from '@lib/articles';
import { recognition } from '@lib/lesson-media';
import { exportBackupJson, importBackupJson } from '@lib/backup';
import { getTodayDigest } from '@lib/today';
import { insightReadiness, generateInsights } from '@lib/insights';
import { saveAiProvider, resolveAiProvider } from '@lib/ai-providers';
import { saveWord } from '@lib/words';
import { mount, unmount, tick } from 'svelte';
import LessonView from '@src/views/LessonView.svelte';
import Timeline from '@src/views/TimelineView.svelte';
import InquiryPane from '@src/components/footprints/InquiryPane.svelte';
import ExamPrep from '@src/views/ExamPrepView.svelte';
import Expressions from '@src/components/english/ExpressionsPane.svelte';
import Tiers from '@src/components/settings/ModelTiersCard.svelte';

const lesson = async () => L.createLesson({ spaceId: (await createSpace({ name: '微积分' })).id });

it('L1 live', async () => {
    const l = await lesson();
    expect((await L.getCurrentLesson(l.spaceId))?.id).toBe(l.id);
    await L.addLessonAssets(l.id, [new File(['img'], 'a.png', { type: 'image/png' })]);
    expect((await L.getLesson(l.id)).status).toBe('pending');
    expect(await L.getCurrentLesson(l.spaceId)).toBeUndefined();
});

it('L2 formula', () => {
    const r = recognition('甲⟦?P(A|B)|模糊⟧乙');
    expect(r.recognizedMarkdown).toBe('甲P(A乙');
    expect(r.lowConfidence[0].note).toBe('B)|模糊');
});

it('L3 mixed batch', async () => {
    const l = await lesson();
    const files = ['a.txt', 'b.docx', 'c.txt'].map(s => new File([s], s));
    await expect(L.addLessonAssets(l.id, files)).rejects.toThrow();
    expect((await L.listLessonAssets(l.id)).map(a => a.text)).toEqual(['a.txt']);
});

it('L4 utf16', async () => {
    const l = await lesson();
    const { added } = await L.addLessonAssets(l.id, [new File([new Uint8Array([255, 254, 65, 0, 66, 0])], 'a.txt')]);
    expect(added[0].text).toContain('\0');
});

it('L5 delete vs restore', async () => {
    const a = await createArticle({ title: '文', kind: 'pdf', blocks: [{ type: 'p', text: 'DELETEDCONTENT' }] });
    const l = await L.createLesson({ spaceId: 's', articleIds: [a.id] });
    expect(await L.organizeLesson(l.id)).toContain('DELETEDCONTENT');
    await deleteArticle(a.id);
    expect(await db.articles.get(a.id)).toBeUndefined();
    expect(await L.organizeLesson(l.id)).not.toContain('DELETEDCONTENT');
    await T.restoreTrashItem('article:' + a.id);
    expect(await L.organizeLesson(l.id)).toContain('DELETEDCONTENT');
});

const chat = async (input = {}) => ({ sessionId: (await C.createChatSession(input)).id, sourceMode: 'chat', content: '问题' });

it('C1 preferred', async () => {
    const calls = mockAI('答');
    saveAiProvider({ label: 'default', baseUrl: 'https://example.test/v1', apiKey: 'test-key', model: 'global', isDefault: true });
    saveAiProvider({ label: 'qa', baseUrl: 'https://example.test/v1', apiKey: 'test-key', model: 'qa', preferredFor: ['chat'] });
    expect(resolveAiProvider(undefined, 'chat').model).toBe('qa');
    await C.sendChatMessageStream(await chat());
    expect(calls[0].model).toBe('global');
});

it('C2 history', async () => {
    const calls = mockAI('答'), l = await lesson(), p = await chat({ lessonId: l.id });
    await C.sendChatMessageStream({ ...p, attachments: [{ kind: 'image', mime: 'image/png', dataUrl: 'data:image/png;base64,YWJj' }] });
    await C.sendChatMessageStream({ ...p, content: '继续' });
    expect(JSON.stringify(calls[0])).toContain('image_url');
    expect(JSON.stringify(calls[1])).toContain('问题');
    expect(JSON.stringify(calls[1])).not.toContain('image_url');
});

it('X1 multi course', async () => {
    mockAI('答');
    const p = await X.createExamPlan({ spaceIds: ['a', 'b'], title: '考试', date: '2026-12-20' });
    await C.sendChatMessageStream({ ...await chat({ examPlanId: p.id }), context: { examPlanId: p.id } });
    expect((await Q.listInquiries())[0].examPlanId).toBe(p.id);
    expect((await X.collectExamScope(p.id)).inquiries).toHaveLength(0);
});

it('X2 tie', async () => {
    const p = await X.createExamPlan({ spaceIds: ['a'], title: '下午', date: '2026-12-20', time: '15:00' });
    await db.examPlans.clear();
    await db.examPlans.bulkAdd([{ ...p, id: 'a' }, { ...p, id: 'z', time: '08:00' }]);
    expect((await X.listExamPlans())[0].time).toBe('08:00');
    expect((await getTodayDigest(new Date(2026, 11, 19))).upcomingExam.time).toBe('15:00');
});

const word = () => saveWord({ word: 'window', tags: [], collins: 0, oxford: false, senses: [], forms: ['window'] }, { articleId: 'a', articleTitle: 'Title', sentence: 'A window.' });

const review = (transcript, prompt = '') => E.saveSpeakingReview({ transcript, prompt, focus: 'cet_oral' });

it('E1 prompt', async () => {
    await word();
    const prompt = await E.buildSpeakingPrompt({ target: 'chatgpt', focus: 'cet_oral' });
    expect((await review('User: ' + prompt + '\nAssistant: Hello\nUser: Hi', prompt)).usedWords).toContain('window');
    expect((await E.getWordSkills('window')).speak.correct).toBe(1);
});

it('E2 said', async () => {
    await word();
    expect((await review('You said:\nHi\nChatGPT said:\nwindow')).usedWords).toContain('window');
    expect((await review('You:\nHi\nChatGPT:\nwindow')).usedWords).toHaveLength(0);
});

const expr = { text: 'in terms of', source: 'manual' };

it('E3 blank', async () => {
    const a = await E.saveExpression({ ...expr, meaning: '释义', example: '句子' });
    const b = await E.saveExpression({ ...expr, meaning: undefined, example: undefined });
    expect(b.id).toBe(a.id);
    expect([b.meaning, b.example]).toEqual([undefined, undefined]);
});

it('E4 phrases', async () => {
    await E.saveExpression(expr);
    await review('User: In terms of size');
    mockAI({ score: 12, issues: [], improved: 'test', expressions: [] });
    await E.gradeWriting({ kind: 'cet_writing', level: 'cet4', text: 'In terms of size', prompt: 'test' });
    const s = await E.getWordSkills(expr.text);
    expect([s.speak.evidence, s.write.evidence]).toEqual([0, 0]);
});

const note = (title = '同名', layer = 'knowledge', markdown = '知识') => N.createNote({ layer, title, markdown });

it.each(['notes', 'expressions'])('D1 merge %s', async (kind) => {
    const add = () => kind === 'notes' ? note() : E.saveExpression(expr);
    await add();
    await createSpace({ name: '待导入' });
    const backup = await exportBackupJson();
    await db.spaces.clear();
    await db.knowledgeNotes.clear();
    await db.expressions.clear();
    await add();
    await expect(importBackupJson(backup.json)).rejects.toMatchObject({ name: 'BulkError' });
    expect(await db.spaces.count()).toBe(0);
});

it('D2 replace', async () => {
    const empty = await exportBackupJson();
    const l = await lesson();
    await L.addLessonAssets(l.id, [new File(['abc'], 'a.txt')]);
    const result = await importBackupJson(empty.json, { mode: 'replace' });
    expect(await db.lessonAssets.count()).toBe(0);
    expect((await db.objects.toArray())[0].refCount).toBe(0);
    expect(JSON.parse((await exportBackupJson({ includeBlobs: true })).json).tables.objects[0].dataBase64).toBe('YWJj');
    await (await import('@lib/backup')).restoreBackupSnapshot(result.safetySnapshotId, { mode: 'replace' });
    expect((await db.objects.toArray())[0].refCount).toBe(1);
});

const proposals = async () => {
    const a = await note('高数', 'knowledge', '微积分基本定理');
    const d = await note('小结', 'digest', '微积分基本定理');
    mockAI([{ noteId: a.id, appendMarkdown: '补充项' }]);
    const [p] = await N.proposeFromDigest(d.id);
    return { a, d, p };
};

it('N2 duplicate', async () => {
    const { a, d, p } = await proposals();
    await N.applyNoteProposal(p.id);
    const [again] = await N.proposeFromDigest(d.id);
    const result = await N.applyNoteProposal(again.id);
    expect(result.id).toBe(a.id);
    expect(result.markdown.match(/补充项/g)).toHaveLength(2);
});

it('N3 rename', async () => {
    const a = await note('甲'), b = await note('乙');
    await N.linkNotes(a.id, b.id);
    await N.saveNote(b.id, { title: '丙' });
    const files = await N.exportKnowledgeMarkdown();
    expect(files.find(f => f.path === a.path).content).toContain('[[丙]]');
    expect(files.some(f => f.path.endsWith('/丙.md'))).toBe(false);
});

it('N4 empty', async () => {
    const d = await N.generateDigest();
    expect(d.sources).toHaveLength(0);
    const [p] = await N.proposeFromDigest(d.id);
    expect(p.appendMarkdown).toContain('没有提问');
});

it('N5 reserved', async () => {
    expect((await note('CON')).path).toContain('/CON.md');
});

it('I1 support 2+1', async () => {
    const ids = [];
    for (let i = 0; i < 12; i++) {
        const q = await Q.createInquiry({ spaceId: i < 9 ? 'a' : 'b', text: '问题' + i, source: 'manual' });
        await Q.updateInquiry(q.id, { gapKind: 'fluency' });
        ids.push(q.id);
    }
    mockAI([{ title: '追问', summary: '小结', gapKind: 'fluency', evidenceIds: [ids[0], ids[1], ids[11]] }]);
    expect((await generateInsights())[0].spaceIds).toEqual(['a', 'b']);
});

it('I2 deleted course', async () => {
    const s = await createSpace({ name: '数学' });
    const q = await Q.createInquiry({ spaceId: s.id, text: '问题', source: 'manual' });
    await Q.updateInquiry(q.id, { gapKind: 'fluency' });
    await db.inquiries.update(q.id, { createdAt: Date.now() - 2 * 86400000 });
    await deleteSpace(s.id);
    expect((await insightReadiness()).evidenceCount).toBe(1);
    await T.purgeTrashItem('space:' + s.id);
    expect((await Q.getRevisitInquiries())[0].id).toBe(q.id);
    expect((await insightReadiness()).courseCount).toBe(1);
});

it('T1 orphan', async () => {
    const l = await lesson();
    await L.deleteLesson(l.id);
    await deleteSpace(l.spaceId);
    await T.purgeTrashItem('space:' + l.spaceId);
    expect(await db.spaces.get(l.spaceId)).toBeUndefined();
    expect(await T.restoreTrashItem('lesson:' + l.id)).toBe(true);
    expect((await L.getLesson(l.id)).spaceId).toBe(l.spaceId);
});

it('T2 dead proposal', async () => {
    const { a, p } = await proposals();
    await N.deleteNote(a.id);
    await T.purgeTrashItem('note:' + a.id);
    expect((await N.listNoteProposals())[0].id).toBe(p.id);
    await expect(N.applyNoteProposal(p.id)).rejects.toThrow('请先恢复');
});

let app;
const render = (view, props = {}) => {
    app = mount(view, { target: document.body, props: { onNavigate: vi.fn(), onOpenArticle: vi.fn(), onOpenSpace: vi.fn(), onGoSettings: vi.fn(), ...props } });
};
afterEach(async () => {
    if (app)
        await unmount(app);
    app = undefined;
    document.body.replaceChildren();
});

const button = text => [...document.querySelectorAll('button')].find(b => b.textContent.trim() === text);

it('T3 resolve events', async () => {
    const l = await lesson();
    await L.confirmLessonNotes(l.id, '知识');
    const q = await Q.createInquiry({ source: 'manual', text: '为什么' });
    await Q.updateInquiry(q.id, { status: 'verified' });
    await X.createExamPlan({ title: '考试', spaceIds: [l.spaceId], date: '2026-12-17' });
    const { p } = await proposals();
    await N.applyNoteProposal(p.id);
    mockAI({ score: 12, issues: [], improved: 'test', expressions: [] });
    await E.gradeWriting({ kind: 'cet_writing', level: 'cet4', text: 'test', prompt: 'test' });
    const events = await db.timelineEvents.toArray();
    for (const type of ['lesson_created', 'lesson_organized', 'inquiry_resolved', 'exam_plan_created', 'note_confirmed', 'writing_graded']) {
        const ev = events.find(e => e.type === type);
        expect(ev.entityId).toBeTruthy();
    }
    const onNavigate = vi.fn();
    render(Timeline, { onNavigate });
    await vi.waitFor(() => expect(document.querySelectorAll('.event-row').length).toBeGreaterThanOrEqual(6));
    for (const type of ['lesson_created', 'lesson_organized', 'inquiry_resolved', 'exam_plan_created', 'note_confirmed', 'writing_graded']) {
        const ev = events.find(e => e.type === type);
        const labels = { lesson_created: '新建课堂', lesson_organized: '课堂整理', inquiry_resolved: '问题想通', exam_plan_created: '新建考试', note_confirmed: '沉淀知识', writing_graded: '写译批改' };
        const item = [...document.querySelectorAll('.event-card')].find(e => e.querySelector('.event-title')?.textContent === ev.title && e.querySelector('.type-pill')?.textContent === labels[type]);
        expect(item).toBeTruthy();
        if (ev.spaceId) {
            item.click();
            expect(onNavigate).toHaveBeenLastCalledWith('#/spaces/' + l.spaceId);
        }
        else
            expect(item.matches('button')).toBe(false);
    }
});

it('U1 failure then retry', async () => {
    mockAI('error', 400);
    const p = await chat();
    await expect(C.sendChatMessageStream(p)).rejects.toThrow();
    mockAI('第二个回答');
    await C.sendChatMessageStream({ ...p, content: '第二个提问' });
    const all = await C.listChatMessages(p.sessionId);
    const q = (await Q.listInquiries()).find(q => q.text === p.content);
    const at = all.findIndex(m => m.id === q.messageId);
    expect(all.slice(at, at + 2).map(m => m.role)).toEqual(['user', 'user']);
    render(InquiryPane, { focusId: q.id });
    await vi.waitFor(() => expect(document.querySelector('.answer')?.textContent).toContain('第二个提问'));
});

it('U2 edit scope', async () => {
    const a = await L.createLesson({ spaceId: (await createSpace({ name: '课程甲' })).id, title: '课堂甲' });
    const b = await L.createLesson({ spaceId: (await createSpace({ name: '课程乙' })).id, title: '课堂乙' });
    await L.confirmLessonNotes(a.id, '旧课程内容');
    await L.confirmLessonNotes(b.id, '新课程内容');
    const p = await X.createExamPlan({ title: '期末', spaceIds: [a.spaceId], lessonIds: [a.id], date: '2026-12-20' });
    render(ExamPrep, { planId: p.id });
    await vi.waitFor(() => expect(button('改范围')).toBeTruthy());
    button('改范围').click();
    await tick();
    button('课程甲').click();
    button('课程乙').click();
    await tick();
    expect(button('课堂甲')).toBeTruthy();
    expect(button('课堂乙')).toBeUndefined();
    button('保存').click();
    await vi.waitFor(async () => expect((await X.getExamPlan(p.id)).spaceIds).toEqual([b.spaceId]));
    const scope = await X.collectExamScope(p.id);
    expect(scope.lessons.map(l => l.id)).toEqual([a.id]);
    const calls = mockAI('复习资料');
    await X.generateExamSheet(p.id, 'review_pdf');
    expect(JSON.stringify(calls)).toContain('旧课程内容');
    expect(JSON.stringify(calls)).not.toContain('新课程内容');
});

it('U3 verified', async () => {
    const l = await lesson();
    const { added: [a] } = await L.addLessonAssets(l.id, [new File(['abc'], 'q.png', { type: 'image/png' })]);
    const calls = mockAI('识别');
    await L.processLessonAsset(a.id);
    await L.updateLessonAsset(a.id, { verified: true, recognizedMarkdown: '保留' });
    render(LessonView, { lessonId: l.id, onBack: vi.fn() });
    await vi.waitFor(() => expect(button('重新识别')).toBeTruthy());
    expect(button('重新识别').disabled).toBe(false);
    button('重新识别').click();
    await tick();
    await vi.waitFor(() => expect(button('重新识别')).toBeTruthy());
    expect((await L.processLessonAsset(a.id)).recognizedMarkdown).toBe('保留');
    expect(calls).toHaveLength(1);
});

it('U4 stale resume', async () => {
    const l = await lesson();
    const { saveLastLearningLocation } = await import('@lib/location');
    saveLastLearningLocation({ route: '#/lessons/' + l.id, spaceId: l.spaceId, label: l.title });
    await deleteSpace(l.spaceId);
    expect(await L.getLesson(l.id)).toBeUndefined();
    expect((await getTodayDigest()).resume.lessonId).toBe(l.id);
});

it('U5 first sixty', async () => {
    for (let i = 1; i <= 61; i++)
        await E.saveExpression({ ...expr, text: 'word' + i });
    const list = await E.listExpressions();
    const item = list[60];
    await E.recordSkillEvidence(item.text, 'write', true);
    expect((await E.getWordSkills(item.text)).write.correct).toBe(1);
    render(Expressions);
    await vi.waitFor(() => expect(document.querySelectorAll('.expr')).toHaveLength(61));
    const row = document.querySelectorAll('.expr')[60];
    expect(row.querySelector('.text').textContent).toBe(item.text);
    expect(row.querySelectorAll('.dim')[2].title).toContain('还没有记录');
});

it('U6 translation tier', async () => {
    const calls = mockAI({ translation: '测试' });
    const { setModelTiers } = await import('@lib/model-tiers');
    setModelTiers({ lightModel: 'light-alt' });
    await (await import('@lib/translate')).translateText('test');
    expect(calls[0].model).toBe('default-model');
});

it('R1 reference less scope', async () => {
    const l = await lesson();
    const p = await X.createExamPlan({ title: '期末', spaceIds: [l.spaceId], date: '2026-12-20' });
    const calls = mockAI('回答');
    await C.sendChatMessageStream(await chat({ examPlanId: p.id, spaceId: l.spaceId }));
    expect((await X.collectExamScope(p.id)).lessons).toHaveLength(1);
    expect(calls[0].messages[0].content).not.toContain(l.title);
    expect(calls[0].messages[0].content).not.toContain('微积分');
});

it('R2 records listening', async () => {
    const l = await createArticle({ title: '阅读', kind: 'text', blocks: [{ type: 'p', text: 'The window' }] });
    await word();
    await E.setListeningStage(l.id, 'intensive');
    await E.toggleHardSentence(l.id, 0);
    await E.setListeningStage(l.id, 'shadow');
    expect((await E.getWordSkills('window')).listen.evidence).toBe(0);
});

it('control: Dexie notification', async () => {
    const l = await lesson(), p = await chat({ lessonId: l.id });
    mockAI('答');
    let read;
    const off = Q.onInquiriesChanged(() => { read = L.getLesson(l.id).then(row => row?.id, err => err.name); });
    try {
        await C.sendChatMessageStream(p);
        expect(await read).toBe(l.id);
    }
    finally {
        off();
    }
});

it('U7 first provider', async () => {
    render(Tiers);
    await tick();
    expect(document.body.textContent).toContain('先在上面');
    saveAiProvider({ label: 'one', baseUrl: 'https://example.test/v1', apiKey: 'test-key', model: 'first', isDefault: true });
    await tick();
    expect(resolveAiProvider().model).toBe('first');
    expect(document.querySelector('select')).toBeNull();
});

it('U8 default backup', async () => {
    const l = await lesson();
    const { added } = await L.addLessonAssets(l.id, [new File(['abc'], 'board.png', { type: 'image/png' }), new File(['audio'], 'sound.mp3', { type: 'audio/mpeg' })]);
    const lean = await exportBackupJson();
    const full = await exportBackupJson({ includeBlobs: true });
    expect([lean.counts.objects, full.counts.objects]).toEqual([0, 2]);
    await db.objects.clear();
    await importBackupJson(lean.json, { mode: 'replace' });
    expect(await L.getLessonAssetBlob(added[0].id)).toBeUndefined();
    await importBackupJson(full.json, { mode: 'replace' });
    expect(await (await L.getLessonAssetBlob(added[1].id)).text()).toBe('audio');
});

it('U9 exam question refresh', async () => {
    const l = await lesson();
    const p = await X.createExamPlan({ title: '考试', spaceIds: [l.spaceId], date: '2026-12-20' });
    render(ExamPrep, { planId: p.id });
    const count = () => document.querySelectorAll('.scope-n')[2]?.textContent;
    await vi.waitFor(() => expect(count()).toBe('0'));
    mockAI('回答');
    await C.sendChatMessageStream(await chat({ examPlanId: p.id, spaceId: l.spaceId }));
    expect((await X.collectExamScope(p.id)).inquiries).toHaveLength(1);
    await tick();
    expect(count()).toBe('0');
    await X.updateExamPlan(p.id, { title: '期末' });
    await vi.waitFor(() => expect(count()).toBe('1'));
});

it('U10 board ordinary save', async () => {
    const l = await lesson();
    const { added: [a] } = await L.addLessonAssets(l.id, [new File(['abc'], 'q.png', { type: 'image/png' })]);
    mockAI('甲⟦?x|遮挡⟧乙⟦?y|模糊⟧');
    await L.processLessonAsset(a.id);
    expect(await L.organizeLesson(l.id, { useAi: false })).toContain('y⟦?⟧');
    render(LessonView, { lessonId: l.id, onBack: vi.fn() });
    await vi.waitFor(() => expect(button('对照')).toBeTruthy());
    button('对照').click();
    await tick();
    const text = document.querySelector('.board-input');
    expect(text.value).toContain('乙y');
    text.value += '。';
    text.dispatchEvent(new Event('input', { bubbles: true }));
    await tick();
    button('保存修改').click();
    await vi.waitFor(async () => expect((await db.lessonAssets.get(a.id)).recognizedMarkdown).toContain('。'));
    expect((await db.lessonAssets.get(a.id)).verified).toBe(false);
    expect(await L.organizeLesson(l.id, { useAi: false })).not.toContain('⟦?⟧');
});

it('R3 incomplete v8 replacement', async () => {
    const l = await lesson();
    const n = await note();
    const broken = JSON.parse((await exportBackupJson()).json);
    delete broken.tables.knowledgeNotes;
    expect(broken.counts.knowledgeNotes).toBe(1);
    const result = await importBackupJson(JSON.stringify(broken), { mode: 'replace' });
    expect(await N.getNote(n.id)).toBeUndefined();
    expect((await L.getLesson(l.id)).id).toBe(l.id);
    await (await import('@lib/backup')).restoreBackupSnapshot(result.safetySnapshotId);
    expect((await N.getNote(n.id)).id).toBe(n.id);
});

it('R3 unrelated tables object', async () => {
    const l = await lesson();
    const result = await importBackupJson(JSON.stringify({ format: 'other-app', tables: {} }), { mode: 'replace' });
    expect(await L.getLesson(l.id)).toBeUndefined();
    await (await import('@lib/backup')).restoreBackupSnapshot(result.safetySnapshotId);
    expect((await L.getLesson(l.id)).id).toBe(l.id);
});
