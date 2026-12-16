// Replay the public UI paths with post-fix expectations, keeping the original observations intact.
import { it, expect, vi, afterEach } from 'vitest';
import { mockAI } from '@lib/study-fixture';
import { db } from '@lib/db';
import * as L from '@lib/lessons';
import * as X from '@lib/exam-plans';
import { createSpace } from '@lib/spaces';
import { mount, unmount, tick } from 'svelte';
import LessonView from '@src/views/LessonView.svelte';
import ExamPrep from '@src/views/ExamPrepView.svelte';

const lesson = async () => L.createLesson({ spaceId: (await createSpace({ name: '微积分' })).id });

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
    console.log('换课后保存前的课堂选项', { 甲: !!button('课堂甲'), 乙: !!button('课堂乙') });
    button('保存').click();
    await vi.waitFor(async () => expect((await X.getExamPlan(p.id)).spaceIds).toEqual([b.spaceId]));
    const scope = await X.collectExamScope(p.id);
    expect(scope.lessons.map(l => l.id)).toEqual([b.id]);
    const calls = mockAI('复习资料');
    await X.generateExamSheet(p.id, 'review_pdf');
    expect(JSON.stringify(calls)).not.toContain('旧课程内容');
    expect(JSON.stringify(calls)).toContain('新课程内容');
});

it('U10 board ordinary save', async () => {
    const l = await lesson();
    const { added: [a] } = await L.addLessonAssets(l.id, [new File(['abc'], 'q.png', { type: 'image/png' })]);
    mockAI('甲⟦?x|遮挡⟧乙⟦?y|模糊⟧');
    await L.processLessonAsset(a.id);
    expect(await L.organizeLesson(l.id, { useAi: false })).toContain('y⟦?⟧');
    render(LessonView, { lessonId: l.id, onBack: vi.fn() });
    await vi.waitFor(() => expect(button('下课了，去整理')).toBeTruthy());
    button('下课了，去整理').click();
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
    expect(await L.organizeLesson(l.id, { useAi: false })).toContain('x⟦?⟧乙y⟦?⟧。');
});


it('I1 2+1 references with existing courses and 9+3 total evidence', async () => {
    const { createInquiry, updateInquiry } = await import('@lib/inquiries');
    const { generateInsights } = await import('@lib/insights');
    const a = await createSpace({ name: '甲' });
    const b = await createSpace({ name: '乙' });
    const ids = [];
    for (let i = 0; i < 12; i++) {
        const q = await createInquiry({ spaceId: i < 9 ? a.id : b.id, text: '问题' + i, source: 'manual' });
        ids.push(q.id);
        await updateInquiry(q.id, { gapKind: 'fluency' });
    }
    mockAI([{ title: '追问', summary: '小结', gapKind: 'fluency', evidenceIds: [ids[0], ids[1], ids[11]] }]);
    expect((await generateInsights())[0].spaceIds).toEqual([a.id, b.id]);
});
