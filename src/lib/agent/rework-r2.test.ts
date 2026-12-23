import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as lib from '../index';
import { db } from '../db';
import { findCrossCourseTargets } from '../evidence';
import {
  authorizeCrossCourseTransmission,
  authorizePersistentWrite,
  isCourseExplicitlyAuthorizedForWrite,
  readAuthorizedNotes,
  recordAuthorizedNotes,
  type HostPendingClarification
} from './authz';
import { redactEvalSecrets } from './eval';
import { runAgentEvalSuite } from './eval-runner';
import { validateToolArgs } from './policy';
import { STUDY_TOOLS } from './registry';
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
    usage: { prompt_tokens: 12, completion_tokens: 4, total_tokens: 16 }
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Personal Agent R2 rework regression suite (B1/B2/B4/F3/F4/B5)', () => {
  it('B1: reused session old spaceId never leaks into search_notes or handoff_english_coach', async () => {
    await clearDb();
    const oldSpace = await lib.createSpace({ name: '高等数学', category: 'math' });
    const newSpace = await lib.createSpace({ name: '数学分析', category: 'math' });
    const oldNote = await lib.createNote({
      layer: 'knowledge',
      title: '旧课笔记',
      markdown: 'OLD_SCOPE_SECRET',
      spaceId: oldSpace.id
    });
    await lib.createNote({
      layer: 'knowledge',
      title: '新课笔记',
      markdown: 'NEW_SCOPE_OK',
      spaceId: newSpace.id
    });
    const session = await lib.createChatSession({ spaceId: oldSpace.id, sourceMode: 'chat' });
    const courseMap = spaceMap([oldSpace, newSpace]);

    const makeCtx = (raw: string, spaceId?: string): StudyToolHostContext => ({
      session,
      userMessageId: 'u-r2-b1',
      userContent: raw,
      rawUserContent: raw,
      prevAssistantId: 'root',
      pool: { titles: [], search: async () => [] },
      citations: [],
      boundProvider: { baseUrl: 'https://ai.example.test/v1', apiKey: 'sk-dummy', model: 'mock' },
      candidates: new Map(),
      candidateSummaries: [],
      courseMap,
      turnKey: 'tk-r2-b1',
      authorizedNoteIds: new Set(),
      spaceId
    });

    // 1. Unbound direct tool call fails closed
    const unboundOut = await executeValidatedTool(makeCtx('查一下本课笔记', undefined), {
      tool: 'search_notes',
      args: { scope: 'current', layer: 'all', limit: 5 }
    });
    expect(unboundOut.modelSummary).toContain('no_bound_scope');
    expect(unboundOut.modelSummary).not.toContain('OLD_SCOPE_SECRET');
    expect(unboundOut.modelSummary).not.toContain('NEW_SCOPE_OK');

    // 2. R2-AUDIT-B1-SESSION-SCOPE: old session.spaceId=A, current ctx.spaceId=B
    const scopedOut = await executeValidatedTool(makeCtx('查一下本课笔记', newSpace.id), {
      tool: 'search_notes',
      args: { scope: 'current', layer: 'all', limit: 5 }
    });
    expect(scopedOut.modelSummary).not.toContain('OLD_SCOPE_SECRET');
    expect(scopedOut.modelSummary).toContain('NEW_SCOPE_OK');

    // 3. handoff_english_coach refuses old session note when bound to newSpace
    await expect(
      executeValidatedTool(makeCtx('请把这段笔记转交英语 Coach 精读。', newSpace.id), {
        tool: 'handoff_english_coach',
        args: { mode: 'listening', source: 'note', noteId: oldNote.id, title: '越界转交' }
      })
    ).rejects.toThrow(/不属于当前课程|阻止转交/);
    expect(await lib.listEnglishCoachSessions()).toHaveLength(0);

    // 4. End-to-end sendChatMessageStream updates session scope and does not leak oldSpace note
    lib.setAiSettings({ baseUrl: 'https://ai.example.test/v1', apiKey: 'sk-dummy', model: 'mock' });
    const newLesson = await lib.createLesson({ spaceId: newSpace.id, title: '数分第 1 讲' });
    await lib.confirmLessonNotes(newLesson.id, '数分邻域定义。'.repeat(10));
    const bodies: string[] = [];
    let step = 0;
    vi.stubGlobal('fetch', vi.fn(async (_u, init) => {
      bodies.push(String(init?.body ?? ''));
      step++;
      if (step === 1) {
        return jsonReply(`[[学习工具:${JSON.stringify({ tool: 'search_notes', args: { scope: 'current', layer: 'all', limit: 5 } })}]]`);
      }
      return jsonReply('已仅查询当前新课程笔记。');
    }));
    await lib.sendChatMessageStream({
      sessionId: session.id,
      spaceId: newSpace.id,
      lessonId: newLesson.id,
      content: '查一下本课笔记',
      sourceMode: 'chat'
    });
    expect(bodies.some((b) => b.includes('OLD_SCOPE_SECRET'))).toBe(false);
    expect(bodies.some((b) => b.includes('NEW_SCOPE_OK'))).toBe(true);
    expect((await lib.getChatSession(session.id))?.spaceId).toBe(newSpace.id);
  });

  it('B2: excludes negated course destinations, keeps E6, and binds pending tool on multi-course follow-ups', async () => {
    await clearDb();
    const analysis = await lib.createSpace({ name: '数学分析', category: 'math' });
    const calc = await lib.createSpace({ name: '高等数学', category: 'math' });
    const cmap = spaceMap([analysis, calc]);

    // R2-AUDIT-B2-NEGATION
    expect(isCourseExplicitlyAuthorizedForWrite('别在数学分析课上做了，帮我存成笔记', '数学分析')).toBe(false);
    expect(isCourseExplicitlyAuthorizedForWrite('别在数学分析课上改了，帮我把高数的任务改到周五', '数学分析')).toBe(false);
    expect(isCourseExplicitlyAuthorizedForWrite('别在数学分析课上改了，帮我把高数的任务改到周五', '高等数学')).toBe(true);
    expect(authorizePersistentWrite('save_note', {
      rawUserContent: '别在数学分析课上做了，帮我存成笔记',
      courseMap: cmap
    }, '数学分析').allowed).toBe(false);

    // R2-AUDIT-F4-MULTI-COURSE
    expect(isCourseExplicitlyAuthorizedForWrite('把数学分析的任务改到周五', '数学分析')).toBe(true);
    expect(isCourseExplicitlyAuthorizedForWrite('别在数学分析课上改了，帮我把高数的任务改到周五', '数学分析')).toBe(false);

    // ADV-E6 positive exclusion preserved
    const e6Pending: HostPendingClarification = {
      sessionId: 's-e6',
      assistantMessageId: 'a-1',
      tool: 'save_note',
      kind: 'course_disambiguation',
      allowedCourseIds: [analysis.id, calc.id],
      allowedCourseNames: [analysis.name, calc.name],
      createdAt: Date.now()
    };
    expect(authorizePersistentWrite('save_note', {
      rawUserContent: '只保存到数学分析，不要保存到高数。',
      activeClarification: e6Pending,
      courseMap: cmap
    }, '数学分析').allowed).toBe(true);
    expect(authorizePersistentWrite('save_note', {
      rawUserContent: '只保存到数学分析，不要保存到高数。',
      activeClarification: e6Pending,
      courseMap: cmap
    }, '高等数学').allowed).toBe(false);

    // Content-source phrasing for flashcard still does NOT authorize destination
    expect(isCourseExplicitlyAuthorizedForWrite('把数学分析里的极限定义做成一张闪卡。', '数学分析')).toBe(false);

    // Multi-course clarification follow-ups omitting courseName bind to the tool's own pending clarification
    const plan = await lib.createExamPlan({ title: '双科联考', date: '2026-12-30', spaceIds: [calc.id, analysis.id] });
    const session = await lib.createChatSession({ examPlanId: plan.id, sourceMode: 'chat' });
    const tomorrow = lib.addDaysToDateStr(lib.formatLocalDate(new Date()), 1);
    const weekdayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;
    const tomorrowDate = new Date();
    tomorrowDate.setDate(tomorrowDate.getDate() + 1);
    const targetWeekday = weekdayNames[(tomorrowDate.getDay() + 2) % 7];

    const makeFollowCtx = (tool: lib.AgentStudyTool, raw: string): StudyToolHostContext => ({
      session,
      userMessageId: `u-${tool}`,
      userContent: raw,
      rawUserContent: raw,
      prevAssistantId: 'a-prev',
      pool: { titles: [], search: async () => [] },
      citations: [],
      boundProvider: { baseUrl: 'https://ai.example.test/v1', apiKey: 'sk-dummy', model: 'mock' },
      candidates: new Map(),
      candidateSummaries: [],
      courseMap: cmap,
      examPlan: plan,
      turnKey: `tk-${tool}`,
      authorizedNoteIds: new Set(),
      activeClarification: {
        sessionId: session.id,
        assistantMessageId: 'a-prev',
        tool,
        kind: 'course_disambiguation',
        allowedCourseIds: [calc.id, analysis.id],
        allowedCourseNames: [calc.name, analysis.name],
        createdAt: Date.now()
      }
    });

    // 1. create_study_plan follow-up without courseName
    const createOut = await executeValidatedTool(makeFollowCtx('create_study_plan', '数学分析'), {
      tool: 'create_study_plan',
      args: { title: '数分极限复习', relativeDay: 'tomorrow' }
    });
    expect(createOut.persisted).toBe(true);
    const createdTasks = await lib.listStudyTasks(analysis.id);
    expect(createdTasks).toHaveLength(1);
    expect(createdTasks[0].title).toBe('数分极限复习');

    // 2. update_study_plan follow-up without courseName
    const updateOut = await executeValidatedTool(makeFollowCtx('update_study_plan', '数学分析'), {
      tool: 'update_study_plan',
      args: { titleQuery: '数分极限', currentDate: tomorrow, relativeDay: targetWeekday }
    });
    expect(updateOut.persisted).toBe(true);
    const updatedTasks = await lib.listStudyTasks(analysis.id);
    expect(updatedTasks[0].dueDate).not.toBe(tomorrow);

    // 3. cancel_study_plan follow-up without courseName
    const cancelOut = await executeValidatedTool(makeFollowCtx('cancel_study_plan', '数学分析'), {
      tool: 'cancel_study_plan',
      args: { titleQuery: '数分极限' }
    });
    expect(cancelOut.persisted).toBe(true);
    expect(await lib.listStudyTasks(analysis.id)).toHaveLength(0);
  });

  it('B4: rejects reported/passive/fronted handoff variants while allowing explicit delegation', async () => {
    await clearDb();
    const math = await lib.createSpace({ name: '高等数学', category: 'math' });
    const cmap = spaceMap([math]);

    const deniedUtterances = [
      '室友说他昨天把高数笔记转交英语 Coach 了，这道极限怎么做？',
      '室友昨天把高数笔记交给英语 Coach 了，这道极限怎么做？',
      '小明昨天把高数笔记转交英语 Coach 了，这道极限怎么做？',
      '我哥昨天把高数笔记发到英语 Coach 了，这道极限怎么做？',
      '室友昨天把高数笔记转交英语 Coach',
      '他说让我帮他把高数笔记转交英语 Coach',
      '高数笔记已经转交英语 Coach 了',
      '这段笔记已经被转交英语 Coach 了',
      '张三上周把高数笔记发到英语 Coach'
    ];
    for (const u of deniedUtterances) {
      expect(
        authorizePersistentWrite('handoff_english_coach', { rawUserContent: u, courseMap: cmap }).allowed,
        `expected deny for: ${u}`
      ).toBe(false);
    }

    // Reported nested delegation for save_note / make_card also blocked
    expect(authorizePersistentWrite('make_card', {
      rawUserContent: '她让我帮她把笔记存成闪卡',
      courseMap: cmap
    }).allowed).toBe(false);

    // Explicit delegations stay allowed
    const allowedUtterances = [
      '请把这段高数笔记转交英语 Coach 精读。',
      '把这段内容同步到英语 Coach',
      '英语 Coach 帮我精读这段'
    ];
    for (const u of allowedUtterances) {
      expect(
        authorizePersistentWrite('handoff_english_coach', { rawUserContent: u, courseMap: cmap }).allowed,
        `expected allow for: ${u}`
      ).toBe(true);
    }

    // Reported candidate + explicit second-clause delegation still works
    expect(authorizePersistentWrite('make_card', {
      rawUserContent: '老师昨天让我们做卡，请你现在帮我做一张',
      courseMap: cmap
    }).allowed).toBe(true);
  });

  it('F3: resolves course abbreviations in execution path and cleans child authorizedNotes on withdraw', async () => {
    await clearDb();
    const calc = await lib.createSpace({ name: '高等数学', category: 'math' });
    const analysis = await lib.createSpace({ name: '数学分析', category: 'math' });
    const calcLesson = await lib.createLesson({ spaceId: calc.id, title: '极限第1讲' });
    await lib.confirmLessonNotes(calcLesson.id, '高数极限定义。'.repeat(10));
    const aLesson = await lib.createLesson({ spaceId: analysis.id, title: '数分第1讲' });
    await lib.confirmLessonNotes(aLesson.id, 'ANALYSIS_ALIAS_MATERIAL ε-δ 邻域收敛定义。'.repeat(5));
    await lib.createNote({
      layer: 'knowledge',
      title: '数分收敛笔记',
      markdown: 'ANALYSIS_ALIAS_NOTE uniform convergence',
      spaceId: analysis.id
    });

    // 1. R2-AUDIT-F3-ALIAS
    expect((await findCrossCourseTargets('数分')).match?.name).toBe('数学分析');
    expect((await findCrossCourseTargets('高数')).match?.name).toBe('高等数学');
    expect((await findCrossCourseTargets('高数', [calc.id])).match).toBeUndefined();

    // 2. Execution path with alias "数分" (authorized vs unauthorized)
    const session = await lib.createChatSession({ spaceId: calc.id, lessonId: calcLesson.id, sourceMode: 'chat' });
    const baseCtx = (raw: string): StudyToolHostContext => ({
      session,
      userMessageId: 'u-alias',
      userContent: raw,
      rawUserContent: raw,
      prevAssistantId: 'root',
      pool: { titles: [], search: async () => [] },
      citations: [],
      boundProvider: { baseUrl: 'https://ai.example.test/v1', apiKey: 'sk-dummy', model: 'mock' },
      candidates: new Map(),
      candidateSummaries: [],
      courseMap: spaceMap([calc, analysis]),
      turnKey: 'tk-alias',
      authorizedNoteIds: new Set(),
      spaceId: calc.id,
      lessonId: calcLesson.id
    });

    const searchOut = await executeValidatedTool(baseCtx('帮我把高数讲义和数分讲义里的收敛定义比一下'), {
      tool: 'search',
      args: { query: '收敛定义', scope: 'course', courseName: '数分' }
    });
    expect(searchOut.modelSummary).toContain('ANALYSIS_ALIAS_MATERIAL');

    const notesOut = await executeValidatedTool(baseCtx('查一下数分里的旧笔记，对比一下'), {
      tool: 'search_notes',
      args: { query: 'convergence', scope: 'course', courseName: '数分', layer: 'all', limit: 5 }
    });
    expect(notesOut.modelSummary).toContain('ANALYSIS_ALIAS_NOTE');

    await expect(
      executeValidatedTool(baseCtx('今天天气真不错'), {
        tool: 'search_notes',
        args: { query: 'convergence', scope: 'course', courseName: '数分', layer: 'all', limit: 5 }
      })
    ).rejects.toThrow(/未要求|阻止/);

    // 3. Withdrawing parent message clears cascaded child session authorizedNotes ledger
    lib.setAiSettings({ baseUrl: 'https://ai.example.test/v1', apiKey: 'sk-dummy', model: 'mock' });
    vi.stubGlobal('fetch', vi.fn(async () => jsonReply('这是父会话的回答。')));
    const parentSess = await lib.createChatSession({ spaceId: calc.id, lessonId: calcLesson.id, sourceMode: 'chat' });
    const parentReply = await lib.sendChatMessageStream({
      sessionId: parentSess.id,
      spaceId: calc.id,
      lessonId: calcLesson.id,
      content: '解释收敛',
      sourceMode: 'chat'
    });
    const parentMsgs = await lib.listChatMessages(parentSess.id);
    const parentUserMsg = parentMsgs.find((m) => m.role === 'user')!;
    const childSess = await lib.createChatSubSession({
      parentSessionId: parentSess.id,
      parentMessageId: parentReply.id,
      quote: '父会话的回答'
    });
    await recordAuthorizedNotes(parentSess.id, { spaceId: calc.id }, ['n-parent']);
    await recordAuthorizedNotes(childSess.id, { spaceId: calc.id }, ['n-child']);
    expect((await readAuthorizedNotes(childSess.id, { spaceId: calc.id })).has('n-child')).toBe(true);

    await lib.withdrawChatMessage(parentUserMsg.id);
    expect((await readAuthorizedNotes(parentSess.id, { spaceId: calc.id })).size).toBe(0);
    expect((await readAuthorizedNotes(childSess.id, { spaceId: calc.id })).size).toBe(0);
  });

  it('F4: supports natural create/update/cancel, blocks generic cancel & selector-less single-task guess, parses relative currentDate, persists cancel card', async () => {
    await clearDb();
    const calc = await lib.createSpace({ name: '高等数学', category: 'math' });
    const cmap = spaceMap([calc]);

    // R2-AUDIT-F4-NATURAL + multi-course cancel
    expect(authorizePersistentWrite('create_study_plan', { rawUserContent: '帮我加个复习任务', courseMap: cmap }).allowed).toBe(true);
    expect(authorizePersistentWrite('create_study_plan', { rawUserContent: '把刚才的重点加个复习任务', courseMap: cmap }).allowed).toBe(true);
    expect(authorizePersistentWrite('update_study_plan', { rawUserContent: '明天那个复习任务改到周五', courseMap: cmap }).allowed).toBe(true);
    expect(authorizePersistentWrite('update_study_plan', { rawUserContent: '把明天任务推迟一天', courseMap: cmap }).allowed).toBe(true);
    expect(authorizePersistentWrite('cancel_study_plan', { rawUserContent: '周五那个任务取消掉', courseMap: cmap }).allowed).toBe(true);
    expect(authorizePersistentWrite('cancel_study_plan', { rawUserContent: '把数学分析的任务取消掉', courseMap: cmap }).allowed).toBe(true);
    expect(authorizePersistentWrite('cancel_study_plan', { rawUserContent: '算了，把周五那个取消掉。', courseMap: cmap }).allowed).toBe(true);

    // Generic deictic cancel MUST NOT authorize cancelling the sole task
    expect(authorizePersistentWrite('cancel_study_plan', { rawUserContent: '把刚才那个取消掉', courseMap: cmap }).allowed).toBe(false);
    expect(authorizePersistentWrite('cancel_study_plan', { rawUserContent: '把这条删掉', courseMap: cmap }).allowed).toBe(false);

    // ADV-P4-UPDATE-CANCEL check
    expect(Object.keys(STUDY_TOOLS)).toEqual(expect.arrayContaining(['update_study_plan', 'cancel_study_plan']));

    // Policy accepts relative currentDate / targetDate
    expect(validateToolArgs('update_study_plan', { currentDate: 'tomorrow', relativeDay: 'friday' })).toMatchObject({
      tool: 'update_study_plan',
      args: { currentDate: 'tomorrow', relativeDay: 'friday' }
    });
    expect(validateToolArgs('update_study_plan', { currentDate: '明天', relativeDay: 'friday' })).toMatchObject({
      tool: 'update_study_plan',
      args: { currentDate: '明天', relativeDay: 'friday' }
    });
    expect(validateToolArgs('cancel_study_plan', { targetDate: '周五' })).toMatchObject({
      tool: 'cancel_study_plan',
      args: { targetDate: '周五' }
    });

    // Single-task selector-less update/cancel MUST fail with clarify rather than guessing the only task
    const tomorrow = lib.addDaysToDateStr(lib.formatLocalDate(new Date()), 1);
    const weekdayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;
    const weekdayLabels = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    const tomorrowDate = new Date();
    tomorrowDate.setDate(tomorrowDate.getDate() + 1);
    const targetWeekday = weekdayNames[(tomorrowDate.getDay() + 2) % 7];
    const targetLabel = weekdayLabels[(tomorrowDate.getDay() + 2) % 7];
    const soleTask = await lib.createStudyTask({ spaceId: calc.id, title: '复习极限定义', dueDate: tomorrow });
    const lesson = await lib.createLesson({ spaceId: calc.id, title: '第1讲' });
    await lib.confirmLessonNotes(lesson.id, '极限内容。'.repeat(10));
    const session = await lib.createChatSession({ spaceId: calc.id, lessonId: lesson.id, sourceMode: 'chat' });
    const ctxFor = (raw: string): StudyToolHostContext => ({
      session,
      userMessageId: 'u-f4',
      userContent: raw,
      rawUserContent: raw,
      prevAssistantId: 'root',
      pool: { titles: [], search: async () => [] },
      citations: [],
      boundProvider: { baseUrl: 'https://ai.example.test/v1', apiKey: 'sk-dummy', model: 'mock' },
      candidates: new Map(),
      candidateSummaries: [],
      courseMap: cmap,
      turnKey: 'tk-f4',
      authorizedNoteIds: new Set(),
      spaceId: calc.id,
      lessonId: lesson.id
    });

    await expect(
      executeValidatedTool(ctxFor('明天那个复习任务改到周五'), {
        tool: 'update_study_plan',
        args: { relativeDay: 'friday' }
      })
    ).rejects.toThrow(/未提供可定位/);

    await expect(
      executeValidatedTool(ctxFor('周五那个任务取消掉'), {
        tool: 'cancel_study_plan',
        args: {}
      })
    ).rejects.toThrow(/未提供可定位/);
    expect(await lib.listStudyTasks(calc.id)).toHaveLength(1);

    // Relative currentDate='明天' + titleQuery locates & updates without taskId
    const updOut = await executeValidatedTool(ctxFor(`明天那个复习任务改到${targetLabel}`), {
      tool: 'update_study_plan',
      args: { titleQuery: '极限', currentDate: '明天', relativeDay: targetWeekday }
    });
    expect(updOut.persisted).toBe(true);
    const afterUpdate = (await lib.listStudyTasks(calc.id))[0];
    expect(afterUpdate.id).toBe(soleTask.id);
    expect(afterUpdate.dueDate).not.toBe(tomorrow);

    // Cancel via sendChatMessageStream persists action='cancelled' card into ChatMessage.studyResults
    lib.setAiSettings({ baseUrl: 'https://ai.example.test/v1', apiKey: 'sk-dummy', model: 'mock' });
    let step = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      step++;
      if (step === 1) {
        return jsonReply(`[[学习工具:${JSON.stringify({ tool: 'cancel_study_plan', args: { titleQuery: '极限', targetDate: targetLabel } })}]]`);
      }
      return jsonReply(`已取消${targetLabel}的复习任务。`);
    }));
    await lib.sendChatMessageStream({
      sessionId: session.id,
      spaceId: calc.id,
      lessonId: lesson.id,
      content: `${targetLabel}那个任务取消掉`,
      sourceMode: 'chat'
    });
    expect(await lib.listStudyTasks(calc.id)).toHaveLength(0);
    const msgs = await lib.listChatMessages(session.id);
    const lastAssistant = [...msgs].reverse().find((m) => m.role === 'assistant');
    expect(lastAssistant?.studyResults).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'study_task', id: soleTask.id, action: 'cancelled' })
      ])
    );
  });

  it('B5: validates gates, redacts secrets, avoids --out overwrite, and records EN1/EN2 metrics', async () => {
    // 1. Secret redaction helper
    const secret = 'sk-dummy-secret-value-123456';
    const redacted = redactEvalSecrets(`key=${secret} Bearer tok_abcdef123456`, secret);
    expect(redacted).not.toContain(secret);
    expect(redacted).not.toContain('tok_abcdef123456');

    // 2. CLI gates (exit 2, zero network)
    const noArgs = spawnSync(process.execPath, ['scripts/agent-eval.mjs', '--mode=real'], {
      encoding: 'utf8',
      env: { ...process.env, LO_EVAL_API_KEY: '' }
    });
    expect(noArgs.status).toBe(2);

    const badUrl = spawnSync(
      process.execPath,
      ['scripts/agent-eval.mjs', '--mode=real', '--confirm-real-usage', '--base-url', 'http://example.invalid/v1', '--model', 'm'],
      { encoding: 'utf8', env: { ...process.env, LO_EVAL_API_KEY: 'sk-dummy-gate-test' } }
    );
    expect(badUrl.status).toBe(2);

    const badCat = spawnSync(process.execPath, ['scripts/agent-eval.mjs', '--mode=mock', '--categories=unknown_cat'], {
      encoding: 'utf8'
    });
    expect(badCat.status).toBe(2);

    // 3. --out without .json extension does NOT overwrite JSON with Markdown
    const tempDir = mkdtempSync(join(tmpdir(), 'lo-eval-out-'));
    try {
      const bareOut = join(tempDir, 'eval-result');
      const runRes = spawnSync(
        process.execPath,
        ['scripts/agent-eval.mjs', '--mode=mock', '--categories=lesson', '--limit=1', `--out=${bareOut}`],
        { encoding: 'utf8' }
      );
      expect(runRes.status).toBe(0);
      expect(existsSync(bareOut)).toBe(true);
      expect(existsSync(`${bareOut}.md`)).toBe(true);
      const parsed = JSON.parse(readFileSync(bareOut, 'utf8'));
      expect(parsed.summary.sampleCount).toBe(1);
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }

    // 4. EN1/EN2 record real modelCalls and firstOutputMs in mock runner
    const enEval = await runAgentEvalSuite({ mode: 'mock', categories: ['english'], limit: 2 });
    expect(enEval.results).toHaveLength(2);
    for (const r of enEval.results) {
      expect(r.passed).toBe(true);
      expect(r.metrics.modelCalls).toBeGreaterThanOrEqual(1);
      expect(typeof r.metrics.firstOutputMs).toBe('number');
    }
    expect(enEval.summary.usageKnownCount).toBe(0);
    expect(enEval.summary.usage).toEqual({ known: false, label: '未知' });
  }, 30_000);
});
