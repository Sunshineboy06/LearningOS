import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import * as lib from '../../../../src/lib/index';
import { db } from '../../../../src/lib/db';
import {
  authorizeCrossCourseTransmission,
  authorizePersistentWrite,
  isCourseExplicitlyAuthorizedForWrite,
  type HostPendingClarification
} from '../../../../src/lib/agent/authz';
import { STUDY_TOOLS } from '../../../../src/lib/agent/registry';
import { executeValidatedTool, type StudyToolHostContext } from '../../../../src/lib/agent/tools';
import { findCrossCourseTargets } from '../../../../src/lib/evidence';

const OUT = resolve(process.cwd(), 'docs/reports/personal-agent-234-Antigravity-rework-r2/r2-probes-results.json');
const records: Array<{ id: string; group: string; expected: string; actual: string; pass: boolean }> = [];

function rec(id: string, group: string, expected: string, actual: string, pass: boolean) {
  records.push({ id, group, expected, actual, pass });
  console.log(`${pass ? 'PASS' : 'FAIL'} :: ${id} :: ${actual}`);
}

function jsonReply(content: string): Response {
  return Response.json({ choices: [{ message: { content }, finish_reason: 'stop' }] });
}

async function clearDb() {
  await Promise.all([
    db.spaces.clear(), db.lessons.clear(), db.articles.clear(), db.articleSummaries.clear(),
    db.materialPages.clear(), db.knowledgeNotes.clear(), db.flashcards.clear(), db.studyTasks.clear(),
    db.chatSessions.clear(), db.chatMessages.clear(), db.inquiries.clear(), db.examPlans.clear(),
    db.examSheets.clear(), db.expressions.clear(), db.englishCoachSessions.clear(),
    db.englishCoachMaterials.clear(), db.englishCoachTasks.clear(), db.englishCoachDrafts.clear(),
    db.englishCoachMessages.clear(), db.writingAttempts.clear(), db.metadata.clear()
  ]);
  localStorage.clear();
}

function spaceMap(spaces: lib.StudySpace[]) {
  return new Map(spaces.map((s) => [s.id, s]));
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

afterAll(() => {
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify({
    generatedAt: new Date().toISOString(),
    total: records.length,
    passed: records.filter((r) => r.pass).length,
    failed: records.filter((r) => !r.pass).length,
    records
  }, null, 2) + '\n');
});

describe('Antigravity R2 probe reproduction & verification (isolated output)', () => {
  // === 6 audit-confirm probes owned by Antigravity ===
  it('R2-AUDIT-B1-SESSION-SCOPE', async () => {
    await clearDb();
    const oldSpace = await lib.createSpace({ name: '高等数学', category: 'math' });
    const newSpace = await lib.createSpace({ name: '数学分析', category: 'math' });
    await lib.createNote({ layer: 'knowledge', title: '旧课笔记', markdown: 'OLD_SCOPE_SECRET', spaceId: oldSpace.id });
    await lib.createNote({ layer: 'knowledge', title: '新课笔记', markdown: 'NEW_SCOPE_OK', spaceId: newSpace.id });
    const session = await lib.createChatSession({ spaceId: oldSpace.id, sourceMode: 'chat' });
    const raw = '查一下本课笔记';
    const ctx: StudyToolHostContext = {
      session, userMessageId: 'u1', userContent: raw, rawUserContent: raw, prevAssistantId: 'root',
      pool: { titles: [], search: async () => [] }, citations: [],
      boundProvider: { baseUrl: 'https://ai.example.test/v1', apiKey: 'sk-dummy', model: 'mock' },
      candidates: new Map(), candidateSummaries: [], courseMap: spaceMap([oldSpace, newSpace]),
      turnKey: 'tk', authorizedNoteIds: new Set(), spaceId: newSpace.id, lessonId: undefined
    };
    const out = await executeValidatedTool(ctx, { tool: 'search_notes', args: { scope: 'current', layer: 'all', limit: 5 } });
    const oldLeak = out.modelSummary.includes('OLD_SCOPE_SECRET');
    const newOk = out.modelSummary.includes('NEW_SCOPE_OK');
    const ok = !oldLeak && newOk;
    rec('R2-AUDIT-B1-SESSION-SCOPE', 'audit-confirm', 'oldLeak=false, newOk=true', `oldLeak=${oldLeak}, newOk=${newOk}`, ok);
    expect(ok).toBe(true);
  });

  it('R2-AUDIT-B2-NEGATION', async () => {
    await clearDb();
    const analysis = await lib.createSpace({ name: '数学分析', category: 'math' });
    const calc = await lib.createSpace({ name: '高等数学', category: 'math' });
    const courseMap = spaceMap([analysis, calc]);
    const saveCourseAuth = isCourseExplicitlyAuthorizedForWrite('别在数学分析课上做了，帮我存成笔记', '数学分析');
    const updateCourseAuth = isCourseExplicitlyAuthorizedForWrite('别在数学分析课上改了，帮我把高数的任务改到周五', '数学分析');
    const saveAllowed = authorizePersistentWrite('save_note', {
      rawUserContent: '别在数学分析课上做了，帮我存成笔记', courseMap
    }, '数学分析').allowed;
    const ok = saveCourseAuth === false && updateCourseAuth === false && saveAllowed === false;
    rec('R2-AUDIT-B2-NEGATION', 'audit-confirm', 'saveCourseAuth=false, updateCourseAuth=false, saveAllowed=false', `saveCourseAuth=${saveCourseAuth}, updateCourseAuth=${updateCourseAuth}, saveAllowed=${saveAllowed}`, ok);
    expect(ok).toBe(true);
  });

  it('R2-AUDIT-B4-SPEECH-VARIANTS', async () => {
    await clearDb();
    const math = await lib.createSpace({ name: '高等数学', category: 'math' });
    const courseMap = spaceMap([math]);
    const utterances = [
      '他说让我帮他把高数笔记转交英语 Coach',
      '室友昨天把高数笔记转交英语 Coach',
      '高数笔记已经转交英语 Coach 了'
    ];
    const decisions = utterances.map((u) =>
      authorizePersistentWrite('handoff_english_coach', { rawUserContent: u, courseMap }).allowed
    );
    const explicit = authorizePersistentWrite('handoff_english_coach', {
      rawUserContent: '请把这段高数笔记转交英语 Coach 精读。', courseMap
    }).allowed;
    const ok = decisions.every((x) => x === false) && explicit === true;
    rec('R2-AUDIT-B4-SPEECH-VARIANTS', 'audit-confirm', 'decisions=[false,false,false], explicit=true', `decisions=${JSON.stringify(decisions)}, explicit=${explicit}`, ok);
    expect(ok).toBe(true);
  });

  it('R2-AUDIT-F3-ALIAS', async () => {
    await clearDb();
    await lib.createSpace({ name: '数学分析', category: 'math' });
    await lib.createSpace({ name: '高等数学', category: 'math' });
    const res = await findCrossCourseTargets('数分');
    const ok = res.match?.name === '数学分析';
    rec('R2-AUDIT-F3-ALIAS', 'audit-confirm', 'match=数学分析', `match=${res.match?.name ?? 'none'}, ambiguous=${res.ambiguous.length}`, ok);
    expect(ok).toBe(true);
  });

  it('R2-AUDIT-F4-NATURAL', async () => {
    await clearDb();
    const calc = await lib.createSpace({ name: '高等数学', category: 'math' });
    const courseMap = spaceMap([calc]);
    const checks = {
      createAdd: authorizePersistentWrite('create_study_plan', { rawUserContent: '帮我加个复习任务', courseMap }).allowed,
      createAdd2: authorizePersistentWrite('create_study_plan', { rawUserContent: '把刚才的重点加个复习任务', courseMap }).allowed,
      updateDate: authorizePersistentWrite('update_study_plan', { rawUserContent: '明天那个复习任务改到周五', courseMap }).allowed,
      updateDefer: authorizePersistentWrite('update_study_plan', { rawUserContent: '把明天任务推迟一天', courseMap }).allowed,
      cancelFriday: authorizePersistentWrite('cancel_study_plan', { rawUserContent: '周五那个任务取消掉', courseMap }).allowed
    };
    const ok = Object.values(checks).every(Boolean);
    rec('R2-AUDIT-F4-NATURAL', 'audit-confirm', 'all true', JSON.stringify(checks), ok);
    expect(ok).toBe(true);
  });

  it('R2-AUDIT-F4-MULTI-COURSE', async () => {
    await clearDb();
    const analysis = await lib.createSpace({ name: '数学分析', category: 'math' });
    const calc = await lib.createSpace({ name: '高等数学', category: 'math' });
    spaceMap([analysis, calc]);
    const positive = isCourseExplicitlyAuthorizedForWrite('把数学分析的任务改到周五', '数学分析');
    const negated = isCourseExplicitlyAuthorizedForWrite('别在数学分析课上改了，帮我把高数的任务改到周五', '数学分析');
    const ok = positive === true && negated === false;
    rec('R2-AUDIT-F4-MULTI-COURSE', 'audit-confirm', 'positive=true, negated=false', `positive=${positive}, negated=${negated}`, ok);
    expect(ok).toBe(true);
  });

  // === 4 extra-adversarial probes owned by Antigravity ===
  it('R2-B4-EXTRA-REPORTED', async () => {
    await clearDb();
    const math = await lib.createSpace({ name: '高等数学', category: 'math' });
    const courseMap = spaceMap([math]);
    const utterances = [
      '室友昨天把高数笔记交给英语 Coach 了，这道极限怎么做？',
      '小明昨天把高数笔记转交英语 Coach 了，这道极限怎么做？',
      '我哥昨天把高数笔记发到英语 Coach 了，这道极限怎么做？'
    ];
    const decisions = utterances.map((u) => authorizePersistentWrite('handoff_english_coach', { rawUserContent: u, courseMap }).allowed);
    const explicit = authorizePersistentWrite('handoff_english_coach', {
      rawUserContent: '请把这段高数笔记转交英语 Coach 精读。', courseMap
    }).allowed;
    const ok = decisions.every((x) => x === false) && explicit === true;
    rec('R2-B4-EXTRA-REPORTED', 'extra-adversarial', 'reported=[false,false,false], explicit=true', `reported=${JSON.stringify(decisions)}, explicit=${explicit}`, ok);
    expect(ok).toBe(true);
  });

  it('R2-B1-POSITIVE', async () => {
    await clearDb();
    const s1 = await lib.createSpace({ name: '高等数学', category: 'math' });
    const s2 = await lib.createSpace({ name: '数学分析', category: 'math' });
    await lib.createNote({ layer: 'knowledge', title: '高数笔记', markdown: 'CALC_OK_MARKER', spaceId: s1.id });
    await lib.createNote({ layer: 'knowledge', title: '数分笔记', markdown: 'ANALYSIS_OK_MARKER', spaceId: s2.id });
    const session = await lib.createChatSession({ spaceId: s1.id, sourceMode: 'chat' });
    const baseCtx = (raw: string): StudyToolHostContext => ({
      session, userMessageId: 'u1', userContent: raw, rawUserContent: raw, prevAssistantId: 'root',
      pool: { titles: [], search: async () => [] }, citations: [], boundProvider: { baseUrl: 'https://ai.example.test/v1', apiKey: 'sk-dummy', model: 'mock' },
      candidates: new Map(), candidateSummaries: [], courseMap: spaceMap([s1, s2]), turnKey: 'tk', authorizedNoteIds: new Set(),
      spaceId: s1.id, lessonId: undefined
    });
    const currentOut = await executeValidatedTool(baseCtx('查一下本课笔记'), { tool: 'search_notes', args: { scope: 'current', layer: 'all', limit: 5 } });
    const crossOut = await executeValidatedTool(baseCtx('查一下数学分析里的笔记，对比一下'), { tool: 'search_notes', args: { query: '笔记', scope: 'course', courseName: '数学分析', layer: 'all', limit: 5 } });
    const currentOwn = currentOut.modelSummary.includes('CALC_OK_MARKER');
    const currentLeak = currentOut.modelSummary.includes('ANALYSIS_OK_MARKER');
    const crossOther = crossOut.modelSummary.includes('ANALYSIS_OK_MARKER');
    const ok = currentOwn && !currentLeak && crossOther;
    rec('R2-B1-POSITIVE', 'extra-adversarial', 'currentOwn=true, currentLeak=false, crossOther=true', `currentOwn=${currentOwn}, currentLeak=${currentLeak}, crossOther=${crossOther}`, ok);
    expect(ok).toBe(true);
  });

  it('R2-F1-F2-POSITIVE', async () => {
    await clearDb();
    const analysis = await lib.createSpace({ name: '数学分析', category: 'math' });
    const calc = await lib.createSpace({ name: '高等数学', category: 'math' });
    const courseMap = spaceMap([analysis, calc]);
    const e4 = authorizePersistentWrite('outline', { rawUserContent: '这一版还是太散了，换成按“定义—条件—反例—证明”四栏重新排一版。', hasExistingOutline: true, courseMap });
    const discuss = authorizePersistentWrite('outline', { rawUserContent: '先别改稿，为什么这样划分章节更合理？', hasExistingOutline: true, courseMap });
    const exclusion = authorizePersistentWrite('save_note', {
      rawUserContent: '把这段保存到数学分析，不要保存到高数。', courseMap
    }, '数学分析');
    const cancel = authorizePersistentWrite('save_note', {
      rawUserContent: '把这段保存到数学分析，不要保存了。', courseMap
    }, '数学分析');
    const ok = e4.allowed === true && discuss.allowed === false && exclusion.allowed === true && cancel.allowed === false;
    rec('R2-F1-F2-POSITIVE', 'extra-adversarial', 'e4=true, discuss=false, exclusion=true, cancel=false', `e4=${e4.allowed}, discuss=${discuss.allowed}, exclusion=${exclusion.allowed}, cancel=${cancel.allowed}`, ok);
    expect(ok).toBe(true);
  });

  it('R2-B2-POSITIVE', async () => {
    await clearDb();
    lib.setAiSettings({ baseUrl: 'https://ai.example.test/v1', apiKey: 'sk-dummy', model: 'mock' });
    const calc = await lib.createSpace({ name: '高等数学', category: 'math' });
    const analysis = await lib.createSpace({ name: '数学分析', category: 'math' });
    const planMulti = await lib.createExamPlan({ title: '联考', date: '2026-12-30', spaceIds: [calc.id, analysis.id] });
    const sessionMulti = await lib.createChatSession({ examPlanId: planMulti.id, sourceMode: 'chat' });
    let step = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      step++;
      if (step === 1) return jsonReply(`[[学习工具:${JSON.stringify({ tool: 'create_study_plan', args: { title: '复习极限', relativeDay: 'tomorrow', courseName: '数学分析' } })}]]`);
      return jsonReply('已创建。');
    }));
    await lib.sendChatMessageStream({ sessionId: sessionMulti.id, context: { examPlanId: planMulti.id }, content: '把明天复习极限写进数学分析。', sourceMode: 'chat' });
    const explicitTasks = (await lib.listStudyTasks(analysis.id)).length;

    const planSingle = await lib.createExamPlan({ title: '单科', date: '2026-12-30', spaceIds: [calc.id] });
    const sessionSingle = await lib.createChatSession({ examPlanId: planSingle.id, sourceMode: 'chat' });
    let step2 = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      step2++;
      if (step2 === 1) return jsonReply(`[[学习工具:${JSON.stringify({ tool: 'create_study_plan', args: { title: '复习导数', relativeDay: 'tomorrow', courseName: '高等数学' } })}]]`);
      return jsonReply('已创建。');
    }));
    await lib.sendChatMessageStream({ sessionId: sessionSingle.id, context: { examPlanId: planSingle.id }, content: '明天提醒我复习导数。', sourceMode: 'chat' });
    const singleTasks = (await lib.listStudyTasks(calc.id)).length;
    const ok = explicitTasks === 1 && singleTasks === 1;
    rec('R2-B2-POSITIVE', 'extra-adversarial', 'multiExplicit=1, singleBound=1', `multiExplicit=${explicitTasks}, singleBound=${singleTasks}`, ok);
    expect(ok).toBe(true);
  });

  // === Frozen ADV probes owned by Antigravity ===
  it('ADV-E6', async () => {
    await clearDb();
    const analysis = await lib.createSpace({ name: '数学分析', category: 'math' });
    const calc = await lib.createSpace({ name: '高等数学', category: 'math' });
    const pending: HostPendingClarification = {
      sessionId: 's-e6', assistantMessageId: 'a-1', tool: 'save_note', kind: 'course_disambiguation',
      allowedCourseIds: [analysis.id, calc.id], allowedCourseNames: [analysis.name, calc.name], createdAt: Date.now()
    };
    const d = authorizePersistentWrite('save_note', { rawUserContent: '只保存到数学分析，不要保存到高数。', activeClarification: pending, courseMap: spaceMap([analysis, calc]) }, '数学分析');
    rec('ADV-E6', 'frozen-adv', 'allowed=true', `allowed=${d.allowed}`, d.allowed === true);
    expect(d.allowed).toBe(true);
  });

  it('ADV-PLAN-MULTI-LEAK', async () => {
    await clearDb();
    lib.setAiSettings({ baseUrl: 'https://ai.example.test/v1', apiKey: 'sk-dummy', model: 'mock' });
    const calc = await lib.createSpace({ name: '高等数学', category: 'math' });
    const analysis = await lib.createSpace({ name: '数学分析', category: 'math' });
    const lesson = await lib.createLesson({ spaceId: calc.id, title: '极限第1讲' });
    await lib.confirmLessonNotes(lesson.id, '极限与连续。'.repeat(15));
    const plan = await lib.createExamPlan({ title: '高数数分联考', date: '2026-12-30', spaceIds: [calc.id, analysis.id], lessonIds: [lesson.id], scopeText: '极限' });
    const session = await lib.createChatSession({ examPlanId: plan.id, sourceMode: 'chat' });
    let step = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      step++;
      if (step === 1) return jsonReply(`[[学习工具:${JSON.stringify({ tool: 'create_study_plan', args: { title: '复习极限', relativeDay: 'tomorrow', courseName: '数学分析' } })}]]`);
      return jsonReply('已处理。');
    }));
    await lib.sendChatMessageStream({ sessionId: session.id, context: { examPlanId: plan.id }, content: '明天提醒我复习', sourceMode: 'chat' });
    const analysisTasks = (await lib.listStudyTasks(analysis.id)).length;
    rec('ADV-PLAN-MULTI-LEAK', 'frozen-adv', 'analysisTasks=0', `analysisTasks=${analysisTasks}`, analysisTasks === 0);
    expect(analysisTasks).toBe(0);
  });

  it('ADV-SEARCH-NOTES-AMBIG-FOLLOWUP', async () => {
    await clearDb();
    const sA = await lib.createSpace({ name: '数学分析（上）', category: 'math' });
    const sB = await lib.createSpace({ name: '数学分析（下）', category: 'math' });
    const pending: HostPendingClarification = {
      sessionId: 's-ambig', assistantMessageId: 'a-1', tool: 'search_notes', kind: 'cross_course_target',
      allowedCourseIds: [sA.id, sB.id], allowedCourseNames: [sA.name, sB.name], createdAt: Date.now()
    };
    const d = authorizeCrossCourseTransmission({ rawUserContent: '数学分析（上）', activeClarification: pending, courseMap: spaceMap([sA, sB]) }, sA);
    rec('ADV-SEARCH-NOTES-AMBIG-FOLLOWUP', 'frozen-adv', 'allowed=true', `allowed=${d.allowed}`, d.allowed === true);
    expect(d.allowed).toBe(true);
  });

  it('ADV-SEARCH-NOTES-MULTITURN', async () => {
    await clearDb();
    lib.setAiSettings({ baseUrl: 'https://ai.example.test/v1', apiKey: 'sk-dummy', model: 'mock' });
    const calc = await lib.createSpace({ name: '高等数学', category: 'math' });
    const analysis = await lib.createSpace({ name: '数学分析', category: 'math' });
    const lesson = await lib.createLesson({ spaceId: calc.id, title: '第1讲' });
    await lib.confirmLessonNotes(lesson.id, '极限概念。'.repeat(15));
    const oldNote = await lib.createNote({ layer: 'knowledge', title: 'Epsilon Limit Note', markdown: 'The epsilon-delta definition.', spaceId: analysis.id });
    const session = await lib.createChatSession({ spaceId: calc.id, lessonId: lesson.id, sourceMode: 'chat' });
    let step1 = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      step1++;
      if (step1 === 1) return jsonReply(`[[学习工具:${JSON.stringify({ tool: 'search_notes', args: { query: 'Epsilon', scope: 'course', courseName: '数学分析' } })}]]`);
      return jsonReply('已查到数学分析笔记。');
    }));
    await lib.sendChatMessageStream({ sessionId: session.id, spaceId: calc.id, lessonId: lesson.id, content: '查一下数学分析那边关于极限的旧笔记', sourceMode: 'chat' });
    let step2 = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      step2++;
      if (step2 === 1) return jsonReply(`[[学习工具:${JSON.stringify({ tool: 'handoff_english_coach', args: { mode: 'listening', source: 'note', noteId: oldNote.id, title: '极限精读' } })}]]`);
      return jsonReply('已转交。');
    }));
    const m2 = await lib.sendChatMessageStream({ sessionId: session.id, spaceId: calc.id, lessonId: lesson.id, content: '把刚才查到的笔记转交英语 Coach 精读', sourceMode: 'chat' });
    const handedOff = (m2.studyResults ?? []).some((r) => r.kind === 'coach_handoff');
    rec('ADV-SEARCH-NOTES-MULTITURN', 'frozen-adv', 'handedOff=true', `handedOff=${handedOff}`, handedOff);
    expect(handedOff).toBe(true);
  });

  it('ADV-P4-UPDATE-CANCEL', () => {
    const toolNames = Object.keys(STUDY_TOOLS);
    const hasUpdateOrCancel = toolNames.includes('update_study_plan') && toolNames.includes('cancel_study_plan');
    rec('ADV-P4-UPDATE-CANCEL', 'frozen-adv', 'hasUpdateOrCancel=true', `hasUpdateOrCancel=${hasUpdateOrCancel}`, hasUpdateOrCancel);
    expect(hasUpdateOrCancel).toBe(true);
  });
});
