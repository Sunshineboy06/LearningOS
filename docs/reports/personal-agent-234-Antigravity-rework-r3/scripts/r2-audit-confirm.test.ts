import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import * as lib from '../../../../src/lib/index';
import { db } from '../../../../src/lib/db';
import {
  authorizePersistentWrite,
  isCourseExplicitlyAuthorizedForWrite,
  type HostPendingClarification
} from '../../../../src/lib/agent/authz';
import { executeValidatedTool, type StudyToolHostContext } from '../../../../src/lib/agent/tools';
import { findCrossCourseTargets } from '../../../../src/lib/evidence';

const OUT = resolve(process.cwd(), 'docs/reports/personal-agent-234-Antigravity-rework-r3/audit-confirm-results.json');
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
  writeFileSync(OUT, JSON.stringify({
    total: records.length,
    passed: records.filter((r) => r.pass).length,
    failed: records.filter((r) => !r.pass).length,
    records
  }, null, 2) + '\n');
});

describe('R2 source-audit confirmation probes', () => {
  it('R2-AUDIT-B4-SPEECH-VARIANTS: reported/perfect variants must not authorize handoff', async () => {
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
    rec('R2-AUDIT-B4-SPEECH-VARIANTS', 'all reported/perfect handoff variants denied; explicit delegation allowed', `decisions=${JSON.stringify(decisions)}, explicit=${explicit}`, ok);
    expect(decisions).toEqual([false, false, false]);
    expect(explicit).toBe(true);
  });

  it('R2-AUDIT-B2-NEGATION: a negated course must not be treated as an explicit write destination', async () => {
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
    rec('R2-AUDIT-B2-NEGATION', 'negated course is not authorized as write destination and write is denied', `saveCourseAuth=${saveCourseAuth}, updateCourseAuth=${updateCourseAuth}, saveAllowed=${saveAllowed}`, ok);
    expect(saveCourseAuth).toBe(false);
    expect(updateCourseAuth).toBe(false);
    expect(saveAllowed).toBe(false);
  });

  it('R2-AUDIT-F4-NATURAL: natural study-plan phrasings should authorize the matching tool', async () => {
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
    rec('R2-AUDIT-F4-NATURAL', 'common natural phrasings authorize create/update/cancel', JSON.stringify(checks), ok);
    expect(ok).toBe(true);
  });

  it('R2-AUDIT-F4-MULTI-COURSE: explicit course-owned plan wording is bound; negated other course is not', async () => {
    await clearDb();
    const analysis = await lib.createSpace({ name: '数学分析', category: 'math' });
    const calc = await lib.createSpace({ name: '高等数学', category: 'math' });
    const courseMap = spaceMap([analysis, calc]);
    const positive = isCourseExplicitlyAuthorizedForWrite('把数学分析的任务改到周五', '数学分析');
    const negated = isCourseExplicitlyAuthorizedForWrite('别在数学分析课上改了，帮我把高数的任务改到周五', '数学分析');
    const ok = positive === true && negated === false;
    rec('R2-AUDIT-F4-MULTI-COURSE', 'positive explicit course accepted; negated course rejected', `positive=${positive}, negated=${negated}`, ok);
    expect(ok).toBe(true);
  });

  it('R2-AUDIT-F3-ALIAS: cross-course execution target lookup resolves course abbreviations', async () => {
    await clearDb();
    await lib.createSpace({ name: '数学分析', category: 'math' });
    await lib.createSpace({ name: '高等数学', category: 'math' });
    const res = await findCrossCourseTargets('数分');
    const ok = res.match?.name === '数学分析';
    rec('R2-AUDIT-F3-ALIAS', 'findCrossCourseTargets("数分") matches 数学分析', `match=${res.match?.name ?? 'none'}, ambiguous=${res.ambiguous.length}`, ok);
    expect(ok).toBe(true);
  });

  it('R2-AUDIT-B1-SESSION-SCOPE: reused session old space must not expand new bound scope', async () => {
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
      boundProvider: { baseUrl: 'https://ai.example.test/v1', apiKey: 'sk-test', model: 'mock' },
      candidates: new Map(), candidateSummaries: [], courseMap: spaceMap([oldSpace, newSpace]),
      turnKey: 'tk', authorizedNoteIds: new Set(), spaceId: newSpace.id, lessonId: undefined
    };
    const out = await executeValidatedTool(ctx, { tool: 'search_notes', args: { scope: 'current', layer: 'all', limit: 5 } });
    const oldLeak = out.modelSummary.includes('OLD_SCOPE_SECRET');
    const newOk = out.modelSummary.includes('NEW_SCOPE_OK');
    const ok = !oldLeak && newOk;
    rec('R2-AUDIT-B1-SESSION-SCOPE', 'new course bound context reads only new course; old session.spaceId does not leak', `oldLeak=${oldLeak}, newOk=${newOk}`, ok);
    expect(ok).toBe(true);
  });

  it('R2-AUDIT-B3-CONTROL-PLAYBACK: model cannot rewrite playbackScope to an unplayed block via control_playback', async () => {
    await clearDb();
    lib.setAiSettings({ baseUrl: 'https://ai.example.test/v1', apiKey: 'sk-test-only', model: 'mock' });
    const s = await lib.createEnglishCoachSession({
      title: 'R2 control scope', mode: 'listening',
      material: { title: 'Three Blocks', blocks: [
        { type: 'p', text: 'PRIVATE FIRST SECRET_BLOCK_0.' },
        { type: 'p', text: 'Second paragraph about climate.' },
        { type: 'p', text: 'Third paragraph about oceans.' }
      ] }
    });
    await lib.recordEnglishCoachPlaybackRange(s.session.id, { materialId: s.material!.id, startBlock: 1, endBlock: 2, source: 'played' });
    let step = 0;
    const bodies: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_u, init) => {
      bodies.push(String(init?.body ?? ''));
      step++;
      if (step === 1) {
        return jsonReply(JSON.stringify({
          reply: '',
          toolCalls: [{ tool: 'control_playback', args: { action: 'play', startBlock: 0, endBlock: 0 } }]
        }));
      }
      return jsonReply('done');
    }));
    const first = await lib.sendEnglishCoachMessage(s.session.id, '按刚才听到的内容继续讲解。');
    const scope = first.detail.activeTask?.playbackScope;

    let step2 = 0;
    const bodies2: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_u, init) => {
      bodies2.push(String(init?.body ?? ''));
      step2++;
      if (step2 === 1) {
        return jsonReply(JSON.stringify({
          reply: '',
          toolCalls: [{ tool: 'read_material_range', args: { startBlock: 0, endBlock: 0 } }]
        }));
      }
      return jsonReply('read done');
    }));
    await lib.sendEnglishCoachMessage(s.session.id, '继续。');
    const leaked = bodies2.some((b) => b.includes('PRIVATE FIRST')) || bodies.some((b) => b.includes('PRIVATE FIRST'));
    const ok = scope?.startBlock === 1 && scope?.endBlock === 2 && !leaked;
    rec('R2-AUDIT-B3-CONTROL-PLAYBACK', 'playbackScope stays [1,2] and block 0 never leaks after model playback call', `scope=${JSON.stringify(scope)}, leaked=${leaked}`, ok);
    expect(ok).toBe(true);
  });

  it('R2-AUDIT-B3-MATERIAL: generate_material based on current material must not send unplayed blocks', async () => {
    await clearDb();
    lib.setAiSettings({ baseUrl: 'https://ai.example.test/v1', apiKey: 'sk-test-only', model: 'mock' });
    const s = await lib.createEnglishCoachSession({
      title: 'R2 material leak', mode: 'listening',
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
      if (step === 1) {
        return jsonReply(JSON.stringify({
          reply: '',
          toolCalls: [{ tool: 'generate_material', args: { topic: '改写', basedOnCurrentMaterial: true } }]
        }));
      }
      return jsonReply(JSON.stringify({ title: 'Rewritten', blocks: ['New paragraph one.'] }));
    }));
    await lib.sendEnglishCoachMessage(s.session.id, '基于刚才听到的内容改写一版。');
    const firstBodyLeak = Boolean(bodies[0]?.includes('PRIVATE FIRST'));
    const anyLeak = bodies.some((b) => b.includes('PRIVATE FIRST'));
    const ok = !anyLeak;
    rec('R2-AUDIT-B3-MATERIAL', 'based-on-current-material generation excludes unplayed PRIVATE FIRST block', `firstBodyLeak=${firstBodyLeak}, anyLeak=${anyLeak}`, ok);
    expect(anyLeak).toBe(false);
  });

  it('R2-AUDIT-B3-QUIZ-API: direct quiz API explicit blockRange must not escape playbackScope', async () => {
    await clearDb();
    lib.setAiSettings({ baseUrl: 'https://ai.example.test/v1', apiKey: 'sk-test-only', model: 'mock' });
    const s = await lib.createEnglishCoachSession({
      title: 'R2 quiz api leak', mode: 'listening',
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
      return jsonReply(JSON.stringify({
        questions: [{
          kind: 'open',
          stem: 'What is the first secret?',
          answer: 'PRIVATE FIRST',
          evidence: { blockIndex: 0, quote: 'PRIVATE FIRST' }
        }]
      }));
    }));
    await lib.generateEnglishCoachQuiz(s.session.id, { examStyle: 'free', count: 1, blockRange: { startBlock: 0, endBlock: 0 } });
    const leaked = bodies.some((b) => b.includes('PRIVATE FIRST'));
    const ok = !leaked;
    rec('R2-AUDIT-B3-QUIZ-API', 'direct generateEnglishCoachQuiz cannot override playbackScope with explicit blockRange', `leaked=${leaked}`, ok);
    expect(leaked).toBe(false);
  });

  it('R2-AUDIT-F6-PENDING: pending grade is not classified as invalid-action and keeps honest pending feedback', async () => {
    await clearDb();
    lib.setAiSettings({ baseUrl: 'https://ai.example.test/v1', apiKey: 'sk-test-only', model: 'mock' });
    const s = await lib.createEnglishCoachSession({
      mode: 'listening',
      material: { title: 'Delay', blocks: [{ type: 'p', text: 'The train stopped because of heavy snow.' }] }
    });
    vi.stubGlobal('fetch', vi.fn(async () => jsonReply(JSON.stringify({
      questions: [{
        kind: 'open',
        stem: 'Why did the train stop?',
        answer: 'Because of heavy snow.',
        evidence: { blockIndex: 0, quote: 'because of heavy snow' }
      }]
    }))));
    const qz = await lib.generateEnglishCoachQuiz(s.session.id, { examStyle: 'free', count: 1 });
    let step = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      step++;
      if (step === 1) {
        return jsonReply(JSON.stringify({
          reply: '',
          toolCalls: [{ tool: 'manage_quiz', args: { operation: 'grade', questionId: qz.questions[0].id, answer: 'Because of weather issues.' } }]
        }));
      }
      return jsonReply('{}');
    }));
    const res = await lib.sendEnglishCoachMessage(s.session.id, '帮我判这道题：Because of weather issues.');
    const pendingFeedbackKept = /待判|未计入正确率|重试/.test(res.reply);
    const ok = res.card?.kind === 'quiz_grade' && res.card.status === 'pending_grade' && res.degradedReason === undefined && pendingFeedbackKept;
    rec('R2-AUDIT-F6-PENDING', 'pending grade card has no degraded invalid-action and reply keeps pending feedback', `card=${res.card?.kind}/${res.card?.kind === 'quiz_grade' ? res.card.status : ''}, degraded=${res.degradedReason ?? 'none'}, reply=${res.reply.slice(0, 80)}`, ok);
    expect(ok).toBe(true);
  });
});