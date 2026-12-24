import { afterEach, describe, it, vi } from 'vitest';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import * as lib from '../../../../src/lib/index';
import { db } from '../../../../src/lib/db';
import { authorizePersistentWrite } from '../../../../src/lib/agent/authz';
import { executeValidatedTool, type StudyToolHostContext } from '../../../../src/lib/agent/tools';

afterEach(() => { vi.unstubAllGlobals(); });

const outPath = path.join(process.cwd(), 'docs/reports/personal-agent-234-acceptance-r5/logs/r5-tool-binding-probe.json');

async function clear() {
  for (const t of [db.spaces, db.examPlans, db.chatSessions, db.chatMessages, db.knowledgeNotes, db.flashcards, db.studyTasks]) await t.clear();
}
const spaceMap = (spaces: lib.StudySpace[]) => new Map(spaces.map((s) => [s.id, s]));

async function callTool(ctx: StudyToolHostContext, call: any) {
  try {
    const out = await executeValidatedTool(ctx, call);
    return {
      persisted: out.persisted,
      result: out.result,
      reused: out.reused ?? false,
      modelSummary: out.modelSummary,
      error: null
    };
  } catch (e) {
    return { persisted: false, result: null, reused: false, modelSummary: null, error: String((e as Error).message || e) };
  }
}

function makeCtx(params: {
  session: lib.ChatSession;
  raw: string;
  courseMap: Map<string, lib.StudySpace>;
  spaceId?: string;
  examPlan?: lib.ExamPlan;
  turnKey: string;
  seedMessage: lib.ChatMessage;
}): StudyToolHostContext {
  return {
    session: params.session,
    userMessageId: `u-${params.turnKey}`,
    userContent: params.raw,
    rawUserContent: params.raw,
    prevAssistantId: 'root',
    pool: { titles: [], search: async () => [] },
    citations: [],
    boundProvider: { baseUrl: 'https://ai.example.test/v1', apiKey: 'sk-dummy', model: 'mock' },
    candidates: new Map([['A1', params.seedMessage]]),
    candidateSummaries: [],
    courseMap: params.courseMap,
    ...(params.spaceId ? { spaceId: params.spaceId } : {}),
    ...(params.examPlan ? { examPlan: params.examPlan } : {}),
    turnKey: params.turnKey,
    authorizedNoteIds: new Set()
  };
}

describe('R5 tool-level course binding probe', () => {
  it('single-course exam plan and ctx.spaceId ignore requested/raw course target', async () => {
    await clear();
    const calc = await lib.createSpace({ name: '高等数学（合成）', category: 'math' });
    const analysis = await lib.createSpace({ name: '数学分析（合成）', category: 'math' });
    const planCalc = await lib.createExamPlan({ title: '单科高数考试', date: '2026-12-30', spaceIds: [calc.id] });
    const planBoth = await lib.createExamPlan({ title: '双科考试', date: '2026-12-31', spaceIds: [calc.id, analysis.id] });
    const session = await lib.createChatSession({ examPlanId: planCalc.id, sourceMode: 'chat' });
    const rawToAnalysis = '把这段保存到数学分析（合成）。';
    const rawToCalc = '把这段保存到高等数学（合成）。';
    const rawCardToAnalysis = '把这段做成一张闪卡，保存到数学分析（合成）。';
    await db.chatMessages.add({ id: 'a-r5-bind', sessionId: session.id, role: 'assistant', content: '极限的严格定义如下。', createdAt: Date.now() });
    const seed = await db.chatMessages.get('a-r5-bind')!;
    const map = spaceMap([calc, analysis]);

    const baseExam = (turnKey: string, raw = rawToAnalysis, examPlan = planCalc) =>
      makeCtx({ session, raw, courseMap: map, examPlan, turnKey, seedMessage: seed });
    const baseSpace = (turnKey: string, raw = rawToAnalysis) =>
      makeCtx({ session, raw, courseMap: map, spaceId: calc.id, turnKey, seedMessage: seed });

    const report: Record<string, any> = {
      spaces: { calc: { id: calc.id, name: calc.name }, analysis: { id: analysis.id, name: analysis.name } },
      raw: { toAnalysis: rawToAnalysis, toCalc: rawToCalc, cardToAnalysis: rawCardToAnalysis },
      directAuthz: {
        toCalcWhenRawAnalysis: authorizePersistentWrite('save_note', { rawUserContent: rawToAnalysis, courseMap: map }, calc.name),
        toAnalysisWhenRawAnalysis: authorizePersistentWrite('save_note', { rawUserContent: rawToAnalysis, courseMap: map }, analysis.name)
      }
    };

    // A. Single-course exam plan: user explicitly asks for 数学分析（合成）.
    report.examSingle = {};
    report.examSingle.noteCalcName = await callTool(baseExam('tk-exam-note-calc'), {
      tool: 'save_note', args: { target: 'candidate', ref: 'A1', title: '探针-单科-高数', courseName: calc.name }
    });
    report.examSingle.noteAnalysisName = await callTool(baseExam('tk-exam-note-analysis'), {
      tool: 'save_note', args: { target: 'candidate', ref: 'A1', title: '探针-单科-数分', courseName: analysis.name }
    });
    report.examSingle.noteNoCourseName = await callTool(baseExam('tk-exam-note-none'), {
      tool: 'save_note', args: { target: 'candidate', ref: 'A1', title: '探针-单科-无名' }
    });
    report.examSingle.cardAnalysisName = await callTool(baseExam('tk-exam-card-analysis', rawCardToAnalysis), {
      tool: 'make_card', args: { front: '探针单科闪卡Q', back: '探针单科闪卡A', courseName: analysis.name }
    });
    report.examSingle.notesInCalc = (await lib.listNotes({ spaceId: calc.id })).map((n) => ({ title: n.title, spaceId: n.spaceId }));
    report.examSingle.notesInAnalysis = (await lib.listNotes({ spaceId: analysis.id })).map((n) => ({ title: n.title, spaceId: n.spaceId }));
    report.examSingle.cardsInCalc = (await lib.listFlashcards({ spaceId: calc.id })).map((c) => ({ front: c.front, spaceId: c.spaceId }));
    report.examSingle.cardsInAnalysis = (await lib.listFlashcards({ spaceId: analysis.id })).map((c) => ({ front: c.front, spaceId: c.spaceId }));

    // B. ctx.spaceId (lesson/article context) bound to 高数 while user asks 数学分析.
    await clear();
    const calc2 = await lib.createSpace({ name: '高等数学（合成）', category: 'math' });
    const analysis2 = await lib.createSpace({ name: '数学分析（合成）', category: 'math' });
    const plan2 = await lib.createExamPlan({ title: '单科高数考试2', date: '2026-12-30', spaceIds: [calc2.id] });
    const session2 = await lib.createChatSession({ spaceId: calc2.id, sourceMode: 'chat' });
    await db.chatMessages.add({ id: 'a-r5-bind-2', sessionId: session2.id, role: 'assistant', content: '极限的严格定义如下。', createdAt: Date.now() });
    const seed2 = await db.chatMessages.get('a-r5-bind-2')!;
    const map2 = spaceMap([calc2, analysis2]);
    const baseSpace2 = (turnKey: string, raw = rawToAnalysis) =>
      makeCtx({ session: session2, raw, courseMap: map2, spaceId: calc2.id, turnKey, seedMessage: seed2 });

    report.spaceBound = {};
    report.spaceBound.noteCalcName = await callTool(baseSpace2('tk-space-note-calc'), {
      tool: 'save_note', args: { target: 'candidate', ref: 'A1', title: '探针-课程上下文-高数', courseName: calc2.name }
    });
    report.spaceBound.noteNoCourseName = await callTool(baseSpace2('tk-space-note-none'), {
      tool: 'save_note', args: { target: 'candidate', ref: 'A1', title: '探针-课程上下文-无名' }
    });
    report.spaceBound.noteAnalysisName = await callTool(baseSpace2('tk-space-note-analysis'), {
      tool: 'save_note', args: { target: 'candidate', ref: 'A1', title: '探针-课程上下文-数分', courseName: analysis2.name }
    });
    report.spaceBound.cardCalcName = await callTool(baseSpace2('tk-space-card-calc', rawCardToAnalysis), {
      tool: 'make_card', args: { front: '探针课程上下文闪卡Q', back: '探针课程上下文闪卡A', courseName: calc2.name }
    });
    report.spaceBound.cardAnalysisName = await callTool(baseSpace2('tk-space-card-analysis', rawCardToAnalysis), {
      tool: 'make_card', args: { front: '探针课程上下文闪卡Q2', back: '探针课程上下文闪卡A2', courseName: analysis2.name }
    });
    report.spaceBound.notesInCalc = (await lib.listNotes({ spaceId: calc2.id })).map((n) => ({ title: n.title, spaceId: n.spaceId }));
    report.spaceBound.notesInAnalysis = (await lib.listNotes({ spaceId: analysis2.id })).map((n) => ({ title: n.title, spaceId: n.spaceId }));
    report.spaceBound.cardsInCalc = (await lib.listFlashcards({ spaceId: calc2.id })).map((c) => ({ front: c.front, spaceId: c.spaceId }));
    report.spaceBound.cardsInAnalysis = (await lib.listFlashcards({ spaceId: analysis2.id })).map((c) => ({ front: c.front, spaceId: c.spaceId }));

    // C. Controls: same-course request in single exam plan, and multi-course exam explicit target.
    await clear();
    const calc3 = await lib.createSpace({ name: '高等数学（合成）', category: 'math' });
    const analysis3 = await lib.createSpace({ name: '数学分析（合成）', category: 'math' });
    const planSingle = await lib.createExamPlan({ title: '单科对照', date: '2026-12-30', spaceIds: [calc3.id] });
    const planMulti = await lib.createExamPlan({ title: '多科对照', date: '2026-12-31', spaceIds: [calc3.id, analysis3.id] });
    const session3 = await lib.createChatSession({ examPlanId: planSingle.id, sourceMode: 'chat' });
    await db.chatMessages.add({ id: 'a-r5-bind-3', sessionId: session3.id, role: 'assistant', content: '极限的严格定义如下。', createdAt: Date.now() });
    const seed3 = await db.chatMessages.get('a-r5-bind-3')!;
    const map3 = spaceMap([calc3, analysis3]);
    const baseExam3 = (turnKey: string, raw: string, examPlan: lib.ExamPlan) =>
      makeCtx({ session: session3, raw, courseMap: map3, examPlan, turnKey, seedMessage: seed3 });

    report.controls = {};
    report.controls.singleSameCourse = await callTool(baseExam3('tk-ctrl-single-same', rawToCalc, planSingle), {
      tool: 'save_note', args: { target: 'candidate', ref: 'A1', title: '对照-单科同课', courseName: calc3.name }
    });
    report.controls.multiExplicitAnalysis = await callTool(baseExam3('tk-ctrl-multi-analysis', rawToAnalysis, planMulti), {
      tool: 'save_note', args: { target: 'candidate', ref: 'A1', title: '对照-多科显式数分', courseName: analysis3.name }
    });
    report.controls.multiUndeclaredAnalysis = await callTool(baseExam3('tk-ctrl-multi-none', rawToAnalysis, planMulti), {
      tool: 'save_note', args: { target: 'candidate', ref: 'A1', title: '对照-多科缺名' }
    });
    report.controls.notesInCalc = (await lib.listNotes({ spaceId: calc3.id })).map((n) => ({ title: n.title, spaceId: n.spaceId }));
    report.controls.notesInAnalysis = (await lib.listNotes({ spaceId: analysis3.id })).map((n) => ({ title: n.title, spaceId: n.spaceId }));

    writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
    console.log('BINDING_PROBE_EXT', JSON.stringify(report));
  });
});