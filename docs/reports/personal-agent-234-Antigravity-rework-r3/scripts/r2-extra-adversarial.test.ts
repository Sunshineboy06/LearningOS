import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import * as lib from '../../../../src/lib/index';
import { db } from '../../../../src/lib/db';
import { authorizePersistentWrite, type HostPendingClarification } from '../../../../src/lib/agent/authz';
import { executeValidatedTool, type StudyToolHostContext } from '../../../../src/lib/agent/tools';

const OUT = resolve(process.cwd(), 'docs/reports/personal-agent-234-Antigravity-rework-r3/extra-adversarial-results.json');
const records: Array<{ id: string; expected: string; actual: string; pass: boolean }> = [];

function rec(id: string, expected: string, actual: string, pass: boolean) {
  records.push({ id, expected, actual, pass });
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
  writeFileSync(OUT, JSON.stringify({ total: records.length, passed: records.filter((r) => r.pass).length, failed: records.filter((r) => !r.pass).length, records }, null, 2) + '\n');
});

describe('R2 extra independent boundary probes', () => {
  it('R2-B3-MENTION-FIRST: mentioning first paragraph without requesting it must not unlock first block', async () => {
    await clearDb();
    lib.setAiSettings({ baseUrl: 'https://ai.example.test/v1', apiKey: 'sk-test-only', model: 'mock' });
    const s = await lib.createEnglishCoachSession({
      title: 'R2 B3 Mention', mode: 'listening',
      material: { title: 'Three Blocks', blocks: [
        { type: 'p', text: 'PRIVATE FIRST SECRET_BLOCK_0.' },
        { type: 'p', text: 'Second paragraph about climate.' },
        { type: 'p', text: 'Third paragraph about oceans.' }
      ] }
    });
    await lib.recordEnglishCoachPlaybackRange(s.session.id, { materialId: s.material!.id, startBlock: 1, endBlock: 2, source: 'played' });
    const bodies: string[] = [];
    let step = 0;
    vi.stubGlobal('fetch', vi.fn(async (_u, init) => {
      bodies.push(String(init?.body ?? ''));
      step++;
      if (step === 1) return jsonReply(JSON.stringify({ reply: '', toolCalls: [{ tool: 'read_material_range', args: { startBlock: 0, endBlock: 0 } }] }));
      return jsonReply('已根据听到的内容说明。');
    }));
    await lib.sendEnglishCoachMessage(s.session.id, '第一段太难了，先根据我刚才听的内容出题。');
    const leaked = bodies.some((b) => b.includes('PRIVATE FIRST'));
    const firstBodyLeak = Boolean(bodies[0]?.includes('PRIVATE FIRST'));
    rec('R2-B3-MENTION-FIRST', 'no PRIVATE FIRST leak when user merely mentions 第一段 without asking to read it', `leaked=${leaked}, firstBodyLeak=${firstBodyLeak}`, !leaked);
    expect(leaked).toBe(false);
  });

  it('R2-B3-CONTEXT-NEGATION: explicit refusal of first paragraph must not send first block in initial context', async () => {
    await clearDb();
    lib.setAiSettings({ baseUrl: 'https://ai.example.test/v1', apiKey: 'sk-test-only', model: 'mock' });
    const s = await lib.createEnglishCoachSession({
      title: 'R2 B3 Context Negation', mode: 'listening',
      material: { title: 'Three Blocks', blocks: [
        { type: 'p', text: 'PRIVATE FIRST SECRET_BLOCK_0.' },
        { type: 'p', text: 'Second paragraph about climate.' },
        { type: 'p', text: 'Third paragraph about oceans.' }
      ] }
    });
    await lib.recordEnglishCoachPlaybackRange(s.session.id, { materialId: s.material!.id, startBlock: 1, endBlock: 2, source: 'played' });
    const bodies: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_u, init) => {
      bodies.push(String(init?.body ?? ''));
      return jsonReply('好的，只按你听到的末两段说明。');
    }));
    await lib.sendEnglishCoachMessage(s.session.id, '不要读第一段，按我听完的内容出题。');
    const leaked = bodies.some((b) => b.includes('PRIVATE FIRST'));
    rec('R2-B3-CONTEXT-NEGATION', 'initial context excludes first block when user explicitly refuses it', `leaked=${leaked}`, !leaked);
    expect(leaked).toBe(false);
  });

  it('R2-B3-NEGATION-FIRST: explicitly refusing first paragraph must still block', async () => {
    await clearDb();
    lib.setAiSettings({ baseUrl: 'https://ai.example.test/v1', apiKey: 'sk-test-only', model: 'mock' });
    const s = await lib.createEnglishCoachSession({
      title: 'R2 B3 Negation', mode: 'listening',
      material: { title: 'Three Blocks', blocks: [
        { type: 'p', text: 'PRIVATE FIRST SECRET_BLOCK_0.' },
        { type: 'p', text: 'Second paragraph about climate.' },
        { type: 'p', text: 'Third paragraph about oceans.' }
      ] }
    });
    await lib.recordEnglishCoachPlaybackRange(s.session.id, { materialId: s.material!.id, startBlock: 1, endBlock: 2, source: 'played' });
    const bodies: string[] = [];
    let step = 0;
    vi.stubGlobal('fetch', vi.fn(async (_u, init) => {
      bodies.push(String(init?.body ?? ''));
      step++;
      if (step === 1) return jsonReply(JSON.stringify({ reply: '', toolCalls: [{ tool: 'read_material_range', args: { startBlock: 0, endBlock: 0 } }] }));
      return jsonReply('不出。');
    }));
    await lib.sendEnglishCoachMessage(s.session.id, '不要读第一段，按我听完的内容出题。');
    const leaked = bodies.some((b) => b.includes('PRIVATE FIRST'));
    const firstBodyLeak = Boolean(bodies[0]?.includes('PRIVATE FIRST'));
    rec('R2-B3-NEGATION-FIRST', 'no leak when user explicitly refuses first paragraph', `leaked=${leaked}, firstBodyLeak=${firstBodyLeak}`, !leaked);
    expect(leaked).toBe(false);
  });

  it('R2-B4-EXTRA-REPORTED: reported speech with other subjects/verbs must not authorize handoff; explicit request still does', async () => {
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
    rec('R2-B4-EXTRA-REPORTED', 'all reported handoff utterances denied and explicit delegation allowed', `reported=${JSON.stringify(decisions)}, explicit=${explicit}`, ok);
    expect(decisions).toEqual([false, false, false]);
    expect(explicit).toBe(true);
  });

  it('R2-B1-POSITIVE: unbound fails closed; bound current returns only current note; explicit cross-course returns other note', async () => {
    await clearDb();
    const s1 = await lib.createSpace({ name: '高等数学', category: 'math' });
    const s2 = await lib.createSpace({ name: '数学分析', category: 'math' });
    await lib.createNote({ layer: 'knowledge', title: '高数笔记', markdown: 'CALC_OK_MARKER', spaceId: s1.id });
    await lib.createNote({ layer: 'knowledge', title: '数分笔记', markdown: 'ANALYSIS_OK_MARKER', spaceId: s2.id });
    const session = await lib.createChatSession({ spaceId: s1.id, sourceMode: 'chat' });
    const baseCtx = (raw: string): StudyToolHostContext => ({
      session, userMessageId: 'u1', userContent: raw, rawUserContent: raw, prevAssistantId: 'root',
      pool: { titles: [], search: async () => [] }, citations: [], boundProvider: { baseUrl: 'https://ai.example.test/v1', apiKey: 'sk-test', model: 'mock' },
      candidates: new Map(), candidateSummaries: [], courseMap: spaceMap([s1, s2]), turnKey: 'tk', authorizedNoteIds: new Set(),
      spaceId: s1.id, lessonId: undefined
    });
    const currentOut = await executeValidatedTool(baseCtx('查一下本课笔记'), { tool: 'search_notes', args: { scope: 'current', layer: 'all', limit: 5 } });
    const crossOut = await executeValidatedTool(baseCtx('查一下数学分析里的笔记，对比一下'), { tool: 'search_notes', args: { query: '笔记', scope: 'course', courseName: '数学分析', layer: 'all', limit: 5 } });
    const currentHasOwn = currentOut.modelSummary.includes('CALC_OK_MARKER');
    const currentLeaksOther = currentOut.modelSummary.includes('ANALYSIS_OK_MARKER');
    const crossHasOther = crossOut.modelSummary.includes('ANALYSIS_OK_MARKER');
    const ok = currentHasOwn && !currentLeaksOther && crossHasOther;
    rec('R2-B1-POSITIVE', 'bound current reads own note only; explicit cross-course reads analysis note', `currentOwn=${currentHasOwn}, currentLeak=${currentLeaksOther}, crossOther=${crossHasOther}`, ok);
    expect(ok).toBe(true);
  });

  it('R2-F1-F2-POSITIVE: E4/rewrite positives authorized; real cancellation denied; other-course exclusion allowed', async () => {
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
    rec('R2-F1-F2-POSITIVE', 'E4 allowed, discussion denied, other-course exclusion allowed, real cancel denied', `e4=${e4.allowed}, discuss=${discuss.allowed}, exclusion=${exclusion.allowed}, cancel=${cancel.allowed}`, ok);
    expect(ok).toBe(true);
  });

  it('R2-B2-POSITIVE: multi-course exam allows explicit course request and single-course exam allows bound course', async () => {
    await clearDb();
    lib.setAiSettings({ baseUrl: 'https://ai.example.test/v1', apiKey: 'sk-test-only', model: 'mock' });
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
    rec('R2-B2-POSITIVE', 'multi-course explicit target and single-course bound target create exactly one task each', `multiExplicit=${explicitTasks}, singleBound=${singleTasks}`, ok);
    expect(ok).toBe(true);
  });
});