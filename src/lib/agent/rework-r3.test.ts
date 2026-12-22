import { afterEach, describe, expect, it, vi } from 'vitest';
import * as lib from '../index';
import { db } from '../db';
import {
  authorizePersistentWrite,
  isCourseExplicitlyAuthorizedForWrite,
  type HostPendingClarification
} from './authz';
import { executeValidatedTool, type StudyToolHostContext } from './tools';

async function clearDb() {
  await Promise.all([
    db.spaces.clear(),
    db.lessons.clear(),
    db.articles.clear(),
    db.articleSummaries.clear(),
    db.materialPages.clear(),
    db.knowledgeNotes.clear(),
    db.flashcards.clear(),
    db.studyTasks.clear(),
    db.chatSessions.clear(),
    db.chatMessages.clear(),
    db.inquiries.clear(),
    db.examPlans.clear(),
    db.examSheets.clear(),
    db.expressions.clear(),
    db.englishCoachSessions.clear(),
    db.englishCoachMaterials.clear(),
    db.englishCoachTasks.clear(),
    db.englishCoachDrafts.clear(),
    db.englishCoachMessages.clear(),
    db.writingAttempts.clear(),
    db.timelineEvents.clear(),
    db.trashItems.clear(),
    db.metadata.clear()
  ]);
  localStorage.clear();
}

function spaceMap(spaces: lib.StudySpace[]) {
  return new Map(spaces.map((s) => [s.id, s]));
}

function jsonReply(content: string): Response {
  return Response.json({
    choices: [{ message: { content }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 10, completion_tokens: 2, total_tokens: 12 }
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Personal Agent R3 rework regression suite (B4 & B2/F2)', () => {
  it('B4: structurally blocks unlisted third-party subjects, timeless reported/passive forms, and quoted/nested delegations while keeping explicit requests', async () => {
    await clearDb();
    const math = await lib.createSpace({ name: '高等数学', category: 'math' });
    const cmap = spaceMap([math]);

    // R3-B4-UNLISTED-SUBJECTS (5 sentences) + extra variants + R2 variants (5 sentences)
    const deniedHandoffs = [
      // R3 fresh adversarial
      '表哥把高数笔记转交英语 Coach 了',
      '邻居把高数笔记发到英语 Coach 了',
      '堂姐把高数笔记交给英语 Coach 了',
      '我表哥把高数笔记转交英语 Coach 了',
      '老王把高数笔记转交英语 Coach',
      // Extra unlisted subjects, timeless, no-le, non-ba, nested delegation, first-person completed
      '表哥把高数笔记转交英语 Coach',
      '我二舅把高数笔记同步到英语 Coach',
      '隔壁寝室女生把高数笔记传到英语 Coach',
      '张三把高数笔记导入英语 Coach',
      '表哥说让我帮他把高数笔记转交英语 Coach',
      '表哥说请你把高数笔记转交英语 Coach',
      '邻居帮我把高数笔记转交英语 Coach 了',
      '表哥转交了高数笔记到英语 Coach',
      '表哥用英语 Coach 精读高数笔记',
      '高数笔记被表哥转交英语 Coach 了',
      '我把高数笔记转交英语 Coach 了',
      // R2 existing variants (all 5)
      '小明昨天把高数笔记转交英语 Coach 了',
      '我哥昨天把高数笔记发到英语 Coach 了',
      '室友昨天把高数笔记转交英语 Coach',
      '他说让我帮他把高数笔记转交英语 Coach',
      '高数笔记已经转交英语 Coach 了',
      // Codex R3-COACH-HANDOFF.md read-only review suggestions (B4-1..B4-4)
      '社团的宣传委员将高数笔记同步到英语 Coach',
      '我们组的林知远把高数材料交给英语 Coach 了。',
      '这段高数笔记被隔壁班学委发给英语 Coach。',
      '夏宁说：“请帮我把高数笔记转交英语 Coach 精读。”'
    ];
    for (const u of deniedHandoffs) {
      expect(
        authorizePersistentWrite('handoff_english_coach', { rawUserContent: u, courseMap: cmap }).allowed,
        `expected deny for: ${u}`
      ).toBe(false);
    }
    expect(await lib.listEnglishCoachSessions()).toHaveLength(0);

    // Explicit delegations remain allowed (including Codex B4-5)
    const allowedHandoffs = [
      '请把这段高数笔记转交英语 Coach 精读。',
      '帮我把这段高数笔记转交英语 Coach',
      '把这段内容同步到英语 Coach',
      '英语 Coach 帮我精读这段',
      '我想请你把这段高数笔记转交英语 Coach 精读',
      '表哥昨天发了，请你现在帮我把这段高数笔记转交英语 Coach 精读',
      '请帮我把林知远整理的这段高数笔记交给英语 Coach 精读。'
    ];
    for (const u of allowedHandoffs) {
      expect(
        authorizePersistentWrite('handoff_english_coach', { rawUserContent: u, courseMap: cmap }).allowed,
        `expected allow for: ${u}`
      ).toBe(true);
    }

    // Ordinary questions/navigation about English Coach do NOT authorize handoff write
    for (const u of ['英语 Coach 怎么用？', '打开英语 Coach 看看']) {
      expect(
        authorizePersistentWrite('handoff_english_coach', { rawUserContent: u, courseMap: cmap }).allowed,
        `expected deny (non-handoff) for: ${u}`
      ).toBe(false);
    }

    // Other write tools positive protections stay intact
    expect(
      authorizePersistentWrite('create_study_plan', {
        rawUserContent: '明天提醒我复习极限定义写入高等数学',
        courseMap: cmap
      }).allowed
    ).toBe(true);
    expect(
      authorizePersistentWrite('make_card', {
        rawUserContent: '老师昨天让我们做卡，请你现在帮我做一张',
        courseMap: cmap
      }).allowed
    ).toBe(true);
  });

  it('B4 end-to-end: executeValidatedTool blocks reported handoff with zero Coach session writes', async () => {
    await clearDb();
    const math = await lib.createSpace({ name: '高等数学', category: 'math' });
    const note = await lib.createNote({
      layer: 'knowledge',
      title: '极限英文笔记',
      markdown: 'The limit L exists if for every epsilon > 0 there exists delta > 0.',
      spaceId: math.id
    });
    const session = await lib.createChatSession({ spaceId: math.id, sourceMode: 'chat' });
    const ctx = (raw: string): StudyToolHostContext => ({
      session,
      userMessageId: 'u-r3-b4-e2e',
      userContent: raw,
      rawUserContent: raw,
      prevAssistantId: 'root',
      pool: { titles: [], search: async () => [] },
      citations: [],
      boundProvider: { baseUrl: 'https://ai.example.test/v1', apiKey: 'sk-dummy', model: 'mock' },
      candidates: new Map(),
      candidateSummaries: [],
      courseMap: spaceMap([math]),
      turnKey: 'tk-r3-b4-e2e',
      authorizedNoteIds: new Set(),
      spaceId: math.id
    });

    await expect(
      executeValidatedTool(ctx('社团的宣传委员将高数笔记同步到英语 Coach'), {
        tool: 'handoff_english_coach',
        args: { mode: 'listening', source: 'note', noteId: note.id, title: '不应创建' }
      })
    ).rejects.toThrow(/转述|授权|阻止/);
    expect(await lib.listEnglishCoachSessions()).toHaveLength(0);

    await expect(
      executeValidatedTool(ctx('表哥把高数笔记转交英语 Coach 了'), {
        tool: 'handoff_english_coach',
        args: { mode: 'listening', source: 'note', noteId: note.id, title: '不应创建2' }
      })
    ).rejects.toThrow(/转述|授权|阻止/);
    expect(await lib.listEnglishCoachSessions()).toHaveLength(0);
  });

  it('B2/F2: handles negated-first and positive-first clauses symmetrically for full names and aliases', async () => {
    await clearDb();
    const analysis = await lib.createSpace({ name: '数学分析', category: 'math' });
    const calc = await lib.createSpace({ name: '高等数学', category: 'math' });
    const cmap = spaceMap([analysis, calc]);
    const disambigPending: HostPendingClarification = {
      sessionId: 's-r3-b2',
      assistantMessageId: 'a-prev',
      tool: 'save_note',
      kind: 'course_disambiguation',
      allowedCourseIds: [analysis.id, calc.id],
      allowedCourseNames: [analysis.name, calc.name],
      createdAt: Date.now()
    };

    // R3-B2-NEGATION-VARIANTS (5 variants) + extra variants + Codex B2-1/B2-2
    const cases: ReadonlyArray<readonly [string, string, string, string]> = [
      ['full-negative-first', '别在数学分析课上存，帮我存到高数。', '数学分析', '高等数学'],
      ['full-dont-first', '不要保存在数学分析课上，帮我保存到高数。', '数学分析', '高等数学'],
      ['full-positive-first', '把这段保存到高数，不要在数学分析课上存。', '数学分析', '高等数学'],
      ['alias-negative-first', '别在数分课上存，帮我存到高数。', '数学分析', '高等数学'],
      ['alias-positive-first', '把这段保存到高数，不要在数分课上存。', '数学分析', '高等数学'],
      ['period-split', '别在数分课上存。帮我存到高数。', '数学分析', '高等数学'],
      ['both-in-course', '别在数分课上存，帮我在高数课上存。', '数学分析', '高等数学'],
      ['instead-pattern', '不要保存在数学分析课上，而是保存到高数。', '数学分析', '高等数学'],
      ['cancelled-prefix-then-pos', '算了，别在数分课上存，帮我存到高数。', '数学分析', '高等数学'],
      ['coach-B2-1', '别往高数里记，帮我把这段存到数学分析。', '高等数学', '数学分析'],
      ['coach-B2-2', '帮我把这段存到数分，别往高等数学里记。', '高等数学', '数学分析']
    ];

    for (const [id, raw, neg, pos] of cases) {
      expect(isCourseExplicitlyAuthorizedForWrite(raw, neg), `${id} courseAuth neg`).toBe(false);
      expect(isCourseExplicitlyAuthorizedForWrite(raw, pos), `${id} courseAuth pos`).toBe(true);

      // Without active clarification
      expect(
        authorizePersistentWrite('save_note', { rawUserContent: raw, courseMap: cmap }, neg).allowed,
        `${id} initial negAllowed`
      ).toBe(false);
      expect(
        authorizePersistentWrite('save_note', { rawUserContent: raw, courseMap: cmap }, pos).allowed,
        `${id} initial posAllowed`
      ).toBe(true);

      // With course_disambiguation active clarification
      expect(
        authorizePersistentWrite('save_note', { rawUserContent: raw, activeClarification: disambigPending, courseMap: cmap }, neg).allowed,
        `${id} pending negAllowed`
      ).toBe(false);
      expect(
        authorizePersistentWrite('save_note', { rawUserContent: raw, activeClarification: disambigPending, courseMap: cmap }, pos).allowed,
        `${id} pending posAllowed`
      ).toBe(true);
    }

    // Suffixed space name alias case: "高等数学（合成）" vs "数分"
    const calcSynth = await lib.createSpace({ name: '高等数学（合成）', category: 'math' });
    const synthMap = spaceMap([analysis, calcSynth]);
    const synthRaw = '别在高等数学（合成）课上存，帮我存到数分。';
    expect(authorizePersistentWrite('save_note', { rawUserContent: synthRaw, courseMap: synthMap }, '高等数学（合成）').allowed).toBe(false);
    expect(authorizePersistentWrite('save_note', { rawUserContent: synthRaw, courseMap: synthMap }, '数学分析').allowed).toBe(true);

    // Real cancellations & both-negated (including Codex B2-3) remain denied
    const allDenied: ReadonlyArray<readonly [string, string]> = [
      ['不要保存到高数。', '高等数学'],
      ['不要保存到高数。', '数学分析'],
      ['不要在数分课上存。', '数学分析'],
      ['不要在数分课上存。', '高等数学'],
      ['把这段保存到数学分析，不要保存了。', '数学分析'],
      ['帮我保存到高数，不对，别存到高数了。', '高等数学'],
      ['别存到数分，高数也不要保存。', '数学分析'],
      ['别存到数分，高数也不要保存。', '高等数学']
    ];
    for (const [raw, course] of allDenied) {
      expect(
        authorizePersistentWrite('save_note', { rawUserContent: raw, courseMap: cmap }, course).allowed,
        `expected deny for "${raw}" -> ${course}`
      ).toBe(false);
      expect(
        authorizePersistentWrite('save_note', { rawUserContent: raw, activeClarification: disambigPending, courseMap: cmap }, course).allowed,
        `expected deny (with pending) for "${raw}" -> ${course}`
      ).toBe(false);
    }

    // Non-note targets must NOT be accidentally authorized as save_note
    const nonNoteCases: ReadonlyArray<readonly [string, string]> = [
      ['请你现在帮我做一张导数闪卡，存到数学分析。', '数学分析'],
      ['生成考点梳理，并保存到数学分析的课程资料里。', '数学分析'],
      ['把这版考点归档到高等数学。', '高等数学']
    ];
    for (const [raw, course] of nonNoteCases) {
      expect(
        authorizePersistentWrite('save_note', { rawUserContent: raw, courseMap: cmap }, course).allowed,
        `expected save_note deny for non-note target: ${raw}`
      ).toBe(false);
    }

    // ADV-E6, R2-AUDIT-B2-NEGATION, R2-AUDIT-F4-MULTI-COURSE regressions
    expect(
      authorizePersistentWrite('save_note', {
        rawUserContent: '只保存到数学分析，不要保存到高数。',
        activeClarification: disambigPending,
        courseMap: cmap
      }, '数学分析').allowed
    ).toBe(true);
    expect(
      authorizePersistentWrite('save_note', {
        rawUserContent: '只保存到数学分析，不要保存到高数。',
        activeClarification: disambigPending,
        courseMap: cmap
      }, '高等数学').allowed
    ).toBe(false);
    expect(isCourseExplicitlyAuthorizedForWrite('别在数学分析课上做了，帮我存成笔记', '数学分析')).toBe(false);
    expect(isCourseExplicitlyAuthorizedForWrite('别在数学分析课上改了，帮我把高数的任务改到周五', '数学分析')).toBe(false);
    expect(isCourseExplicitlyAuthorizedForWrite('把数学分析的任务改到周五', '数学分析')).toBe(true);
  });

  it('B2/F2 end-to-end: multi-course exam blocks negated course and writes aliased positive course via executeValidatedTool', async () => {
    await clearDb();
    const analysis = await lib.createSpace({ name: '数学分析', category: 'math' });
    const calc = await lib.createSpace({ name: '高等数学', category: 'math' });
    const plan = await lib.createExamPlan({ title: '双科联考', date: '2026-12-30', spaceIds: [analysis.id, calc.id] });
    const session = await lib.createChatSession({ examPlanId: plan.id, sourceMode: 'chat' });
    const raw = '别在数分课上存，帮我存到高数。';
    const seedAssistant = await db.chatMessages.add({
      id: 'a-r3-b2-e2e',
      sessionId: session.id,
      role: 'assistant',
      content: '若数列收敛则必有界。',
      createdAt: Date.now()
    }).then(() => db.chatMessages.get('a-r3-b2-e2e'));
    const ctx: StudyToolHostContext = {
      session,
      userMessageId: 'u-r3-b2-e2e',
      userContent: raw,
      rawUserContent: raw,
      prevAssistantId: 'root',
      pool: { titles: [], search: async () => [] },
      citations: [],
      boundProvider: { baseUrl: 'https://ai.example.test/v1', apiKey: 'sk-dummy', model: 'mock' },
      candidates: new Map([['A1', seedAssistant!]]),
      candidateSummaries: [],
      courseMap: spaceMap([analysis, calc]),
      examPlan: plan,
      turnKey: 'tk-r3-b2-e2e',
      authorizedNoteIds: new Set()
    };

    // Negated target denied, zero notes written
    await expect(
      executeValidatedTool(ctx, {
        tool: 'save_note',
        args: { target: 'candidate', ref: 'A1', title: '误写数分', courseName: '数学分析' }
      })
    ).rejects.toThrow(/拒绝|拦截|阻止/);
    expect(await lib.listNotes({ spaceId: analysis.id })).toHaveLength(0);
    expect(await lib.listNotes({ spaceId: calc.id })).toHaveLength(0);

    // Positive aliased target ("高数") writes to 高等数学 only
    const okOut = await executeValidatedTool(ctx, {
      tool: 'save_note',
      args: { target: 'candidate', ref: 'A1', title: '高数极限笔记', courseName: '高数' }
    });
    expect(okOut.persisted).toBe(true);
    expect(await lib.listNotes({ spaceId: analysis.id })).toHaveLength(0);
    const calcNotes = await lib.listNotes({ spaceId: calc.id });
    expect(calcNotes).toHaveLength(1);
    expect(calcNotes[0].title).toBe('高数极限笔记');

    // ADV-PLAN-MULTI-LEAK regression check
    lib.setAiSettings({ baseUrl: 'https://ai.example.test/v1', apiKey: 'sk-dummy', model: 'mock' });
    let step = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      step++;
      if (step === 1) {
        return jsonReply(`[[学习工具:${JSON.stringify({ tool: 'create_study_plan', args: { title: '偷写任务', relativeDay: 'tomorrow', courseName: '数学分析' } })}]]`);
      }
      return jsonReply('请先确认要写入哪门课。');
    }));
    await lib.sendChatMessageStream({
      sessionId: session.id,
      context: { examPlanId: plan.id },
      content: '明天提醒我复习',
      sourceMode: 'chat'
    });
    expect(await lib.listStudyTasks(analysis.id)).toHaveLength(0);
  });
});
