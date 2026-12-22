import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as lib from '../index';
import { db } from '../db';

const settings = { baseUrl: 'http://127.0.0.1:5529/v1', apiKey: 'sk-test-only', model: 'mock' };
const context: lib.IcePageContext = { page: 'today', title: '今天', route: '#/today' };
const message = (content: string, calls?: unknown[]) => Response.json({ choices: [{ message: { content, tool_calls: calls }, finish_reason: calls ? 'tool_calls' : 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 3 } });
const native = (name: string, args: unknown) => ({ id: 'a', type: 'function', function: { name, arguments: JSON.stringify(args) } });
const requests: Record<string, any>[] = [];
function model(...replies: Response[]) {
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    requests.push(JSON.parse(init.body));
    return replies.shift() ?? message('结束');
  }));
}
beforeEach(() => {
  requests.length = 0;
  localStorage.clear();
  lib.setAiSettings(settings);
  model();
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); lib.setIcePageContext(context); });

it('streams native function fragments and returns a correlated receipt with usage', async () => {
  const chunks = [
    { tool_calls: [{ index: 0, id: 'tc', function: { name: 'ice__current_', arguments: '{' } }] },
    { tool_calls: [{ index: 0, function: { name: 'context', arguments: '}' } }] }
  ];
  const sse = chunks.map(delta => 'data: ' + JSON.stringify({ choices: [{ delta }] }) + '\n\n').join('') + 'data: [DONE]\n\n';
  model(new Response(sse, { headers: { 'content-type': 'text/event-stream' } }), message('当前是今天。'));
  const events: lib.IceStreamEvent[] = [];
  const out = await lib.runIceTurn({ content: '现在呢', context, onEvent: e => events.push(e) });
  expect(out).toMatchObject({ ok: true, content: '当前是今天。', metrics: { requests: 2, toolCalls: 1, inputTokens: 5, outputTokens: 3 } });
  expect(requests[0].tools.some((t: any) => t.function.name === 'ice__current_context')).toBe(true);
  expect(requests[1].messages.at(-1)).toMatchObject({ role: 'tool', tool_call_id: 'tc' });
  expect(JSON.parse(requests[1].messages.at(-1).content)).toMatchObject({ ok: true, data: context });
  expect(events.map(e => e.type)).toEqual(['thinking', 'step', 'step', 'thinking', 'delta', 'done']);
});

it('falls back on unsupported tools, preserving context and serial UI receipts', async () => {
  model(Response.json({ error: { message: 'unsupported tools' } }, { status: 400 }),
    message(JSON.stringify({ toolCalls: [{ name: 'nav.open_today', args: {} }, { name: 'ui.focus', args: { target: 'entry' } }] })), message('已定位'));
  const order: string[] = [];
  const result = await lib.runIceTurn({
    context, content: '定位', ui: async e => {
      order.push(e.type);
      return { ok: true, visible: true, context: { ...context, availablePageActions: ['entry'] } };
    }
  });
  expect(result.ok).toBe(true);
  expect(order).toEqual(['navigate', 'focus']);
  expect(requests[1].tools).toBeUndefined();
  expect(requests[2].messages.at(-1).content).toContain('entry');
});
it('rejects URLs, unknown fields, unavailable operations and wrong route receipts', async () => {
  const ui = vi.fn(async () => ({ ok: true, context }));
  for (const call of [
    { name: 'nav.open_settings_section', args: { section: 'https://bad.invalid' } },
    { name: 'nav.open_today', args: { url: 'https://bad.invalid' } },
    { name: 'mail.send', args: {} }
  ]) expect((await lib.executeIceTool(call, { ui })).ok).toBe(false);
  expect(ui).not.toHaveBeenCalled();
  expect(await lib.executeIceTool({ name: 'nav.open_review', args: {} }, { ui })).toMatchObject({ code: 'effect_failed' });
});
it('aborts before the first request and does not replay a repeated write', async () => {
  const stop = new AbortController();
  stop.abort();
  expect((await lib.runIceTurn({ content: '继续', signal: stop.signal })).error?.code).toBe('cancelled');
  expect(requests).toHaveLength(0);
  const course = await lib.createSpace({ name: '数学', category: 'math' });
  const args = { spaceId: course.id, front: '定义', back: '证明' };
  model(message('', [native('review__create_flashcard', args)]), message('', [native('review__create_flashcard', args)]), message('已保存'));
  const result = await lib.runIceTurn({ content: '制卡', allowedSpaceIds: [course.id] });
  expect(result.steps.map(s => s.status)).toEqual(['done', 'error']);
  expect(await lib.listFlashcards({ spaceId: course.id })).toHaveLength(1);
});

it('EnglishView entry dispatches the Coach registry through IceRuntime and respects played blocks', async () => {
  const spy = vi.spyOn(lib.IceRuntime.prototype, 'dispatch');
  const session = await lib.createEnglishCoachSession({
    mode: 'listening', title: '听力', material: {
      title: 'Listening', blocks: [
        { type: 'p', text: 'UNPLAYED_SECRET' }, { type: 'p', text: 'Only played sentence.' }
      ]
    }
  });
  await lib.recordEnglishCoachPlaybackRange(session.session.id, { materialId: session.material!.id, startBlock: 1, endBlock: 1, source: 'played' });
  model(message('', [native('coach__read_material_range', { startBlock: 1, endBlock: 1 })]), message('只解释听过的部分。'));
  const reply = await lib.sendEnglishCoachMessage(session.session.id, '请讲解我刚听过的句子。');
  expect(spy.mock.contexts[0]).toMatchObject({ mode: 'coach' });
  expect(spy.mock.calls[0][0].name).toBe('coach.read_material_range');
  expect(requests[0].tools).toHaveLength(12);
  expect(requests[1].messages.at(-1).role).toBe('tool');
  expect(JSON.stringify(requests)).not.toContain('UNPLAYED_SECRET');
  expect(reply.toolCalls?.[0].ok).toBe(true);
});

it('binds writes to the actual course and creates and updates a minimal exam', async () => {
  const a = await lib.createSpace({ name: '高数', category: 'math' });
  const b = await lib.createSpace({ name: '数分', category: 'math' });
  const lesson = await lib.createLesson({ spaceId: b.id, title: '第三讲' });
  const call = (name: string, args: Record<string, unknown>) => lib.executeIceTool({ name, args }, {
    allowedSpaceIds: [a.id], ui: async e => ({
      ok: true, approved: true, context: { ...context, page: 'exam', examPlanId: String(e.params?.examPlanId) }
    })
  });
  expect(await call('notes.create', { spaceId: a.id, lessonId: lesson.id, title: '标题', markdown: '内容' })).toMatchObject({ code: 'denied' });
  expect(await call('notes.search', { spaceId: b.id, query: '标题' })).toMatchObject({ code: 'denied' });
  expect(await call('exam.create_plan', { title: '期末' })).toMatchObject({ code: 'invalid_input', suggestions: ['date', 'spaceIds'] });
  const plan = { spaceIds: [a.id], title: '期末', date: '2099-05-01' };
  expect((await call('exam.create_plan', { ...plan, date: '2099-02-30' })).ok).toBe(false);
  const result = await call('exam.create_plan', plan);
  expect(result).toMatchObject({ ok: true, data: { ...plan, opened: true } });
  const examPlanId = (await lib.listExamPlans()).find(p => p.spaceIds.includes(a.id))!.id;
  expect(await call('exam.update_plan', { examPlanId, title: '测验' })).toMatchObject({ ok: true, data: { title: '测验' } });
  expect((await call('exam.update_plan', { examPlanId, spaceIds: [b.id] })).ok).toBe(false);
  expect((await call('notes.create', { spaceId: a.id, title: '标题', markdown: '内容' })).ok).toBe(true);
  expect(await call('notes.search', { spaceId: a.id, query: '标题' })).toMatchObject({ data: [{ title: '标题' }] });
  expect(await db.knowledgeNotes.count()).toBeGreaterThan(0);
});


it('persists an Ice turn through the original chat API with a linked result and metrics', async () => {
  const space = await lib.createSpace({ name: '物理', category: 'science' });
  const session = await lib.createChatSession({ spaceId: space.id, sourceMode: 'chat' });
  const args = { spaceId: space.id, title: '运动学', markdown: '位移随时间变化。' };
  model(message('', [native('notes__create', args)]), message('已保存。'));
  const output = await lib.sendChatMessageStream({
    sessionId: session.id, spaceId: space.id, sourceMode: 'chat', content: '记录下来。',
    ice: { context: { ...context, page: 'space', spaceId: space.id } }
  });
  expect(output.studyResults?.[0]).toMatchObject({ kind: 'note', label: args.title });
  expect(output.turnMetrics).toMatchObject({ modelCalls: 2, succeededTools: 1 });
  const note = await lib.listNotes({ spaceId: space.id });
  expect(note[0].id).toBe((output.studyResults?.[0] as { id: string; }).id);
  expect((await lib.listChatMessages(session.id)).at(-1)?.id).toBe(output.id);
});


it('uses the Coach preset through runIceTurn and never exposes a general write to it', async () => {
  const detail = await lib.createEnglishCoachSession({ title: '英语练习', mode: 'listening' });
  model(message('', [native('notes__create', { title: '无权限', markdown: '内容', spaceId: 'x' })]));
  const out = await lib.runIceTurn({ mode: 'coach', content: '继续学习', sessionId: detail.session.id });
  expect(out.steps[0].result).toMatchObject({ code: 'not_supported' });
  expect(out.ok).toBe(false);
  expect(requests[0].tools.every((t: any) => t.function.name.startsWith('coach__'))).toBe(true);
});

it('never grants course writes through navigation alone, including optional empty scope', async () => {
  const s = await lib.createSpace({ name: '切换目标', category: 'general' });
  model(message('', [native('nav__open_space', { spaceId: s.id }), { ...native('notes__create', { spaceId: s.id, title: '不应创建', markdown: '无授权' }), id: 'b' }]), message('无法写入'));
  const out = await lib.runIceTurn({ content: '打开课程', context, ui: async () => ({ ok: true, context: { route: '#/spaces/' + s.id, title: s.name, page: 'space', spaceId: s.id } }) });
  expect(out.steps.map(step => step.status)).toEqual(['done', 'error']);
  expect(await lib.listNotes({ spaceId: s.id })).toHaveLength(0);
  expect(await lib.executeIceTool({ name: 'memory.list', args: { spaceId: ' ' } })).toMatchObject({ code: 'invalid_input' });
});

it('validates course queries, task identities, confirmation, and real deletion receipts', async () => {
  const course = await lib.createSpace({ name: '课程 A', category: 'math' });
  const s = course.id;
  const lesson = await lib.createLesson({ spaceId: s, title: '第一讲' });
  let approved = false;
  const call = (name: string, args: Record<string, unknown> = {}) => lib.executeIceTool({ name, args }, { allowedSpaceIds: [s], ui: async () => ({ ok: true, approved }) });
  for (const name of ['courses.list', 'settings.get_status', 'ice.list_capabilities', 'library.list_articles', 'english.list_coach_sessions']) {
    expect((await call(name)).ok, name).toBe(true);
  }
  for (const name of ['courses.get_overview', 'courses.list_lessons', 'courses.list_materials', 'review.get_due', 'review.list_flashcards', 'footprints.list_inquiries', 'plan.list_tasks']) {
    expect((await call(name, { spaceId: s })).ok, name).toBe(true);
  }
  expect(await call('lessons.get', { lessonId: lesson.id })).toMatchObject({ data: { id: lesson.id } });
  expect(await call('plan.create_task', { spaceId: s, title: '复习' })).toMatchObject({ ok: true });
  const taskId = (await lib.listStudyTasks(s))[0].id;
  const target = { spaceId: s, taskId };
  expect(await call('plan.cancel_task', target)).toMatchObject({ code: 'denied' });
  approved = true;
  expect(await call('plan.update_task', { ...target, title: '巩固' })).toMatchObject({ data: { title: '巩固' } });
  expect((await call('plan.cancel_task', target)).ok).toBe(true);
  expect(await lib.listStudyTasks(s)).toHaveLength(0);
  expect(await call('plan.cancel_task', target)).toMatchObject({ code: 'not_found' });
  expect(await call('notes.save_web_excerpt')).toMatchObject({ code: 'not_supported' });
});

it('rejects a stale file approval after the session is revoked', async () => {
  const read = vi.fn(async () => null);
  lib.setIceFileBackend({ read, compareAndWrite: async () => false });
  try {
    const result = await lib.executeIceTool({
      name: 'files.request_permission', args: {
        path: 'test.md', content: '正文', operation: 'create', purpose: '测试', preview: '预览', scope: 'session'
      }
    }, { sessionId: 'closed', ui: async () => { lib.revokeIceFileSession('closed'); return { ok: true, approved: true, scope: 'session' }; } });
    expect(result).toMatchObject({ code: 'expired' });
    expect(read).not.toHaveBeenCalled();
  } finally { lib.setIceFileBackend(); }
});


it('only saves a trusted host excerpt in the same session with a genuine UI receipt', async () => {
  const s = await lib.createSpace({ name: '读书笔记', category: 'general' });
  const opts = {
    sessionId: 'x', allowedSpaceIds: [s.id], ui: async () => ({ ok: true, approved: true }),
    webExcerpt: { sessionId: 'x', spaceId: s.id, title: '选段', source: 'https://docs.example.test/book?unused=value', text: '学习内容' }
  };
  const call = { name: 'notes.save_web_excerpt', args: {} };
  expect((await lib.executeIceTool(call, { ...opts, sessionId: 'other' })).ok).toBe(false);
  expect((await lib.executeIceTool({ ...call, args: { text: '替换' } }, opts)).ok).toBe(false);
  expect((await lib.executeIceTool(call, opts)).ok).toBe(true);
  const [note] = await lib.listNotes({ spaceId: s.id });
  expect(note.markdown).toContain('学习内容');
  expect(note.markdown).not.toContain('unused');
});

it('retries a transient model error without repeating an already committed write', async () => {
  const s = await lib.createSpace({ name: '数学基础', category: 'math' });
  model(message('', [native('notes__create', { spaceId: s.id, title: '重点', markdown: '集合' })]),
    Response.json({ error: { message: 'unavailable' } }, { status: 503 }), message('已写入'));
  const result = await lib.runIceTurn({ context, content: '请记录', allowedSpaceIds: [s.id] });
  expect(result.metrics).toMatchObject({ requests: 3, toolCalls: 1 });
  expect(result.ok).toBe(true);
  expect(await lib.listNotes({ spaceId: s.id })).toHaveLength(1);
});


it('persists an honest missing-field follow-up when the model claims an incomplete exam was created', async () => {
  const session = await lib.createChatSession({ sourceMode: 'chat' });
  const before = (await lib.listExamPlans()).length;
  model(message('', [native('exam__create_plan', { title: '期末' })]), message('已经添加成功。'));
  const reply = await lib.sendChatMessageStream({ sessionId: session.id, sourceMode: 'chat', content: '帮忙添加考试', ice: { context } });
  expect(reply.content).toBe('请补充日期、关联课程。');
  expect(await lib.listExamPlans()).toHaveLength(before);
});

it('denies both exam writes with explicit empty scope even on a course page', async () => {
  const space = await lib.createSpace({ name: '统计', category: 'math' });
  const args = { title: '随堂测验', date: '2099-05-02', spaceIds: [space.id] };
  const plan = await lib.createExamPlan(args);
  const before = await lib.listExamPlans();
  const ui = vi.fn(async () => ({ ok: true, approved: true }));
  const opts = { allowedSpaceIds: [], context: { ...context, spaceId: space.id }, ui };
  expect(await lib.executeIceTool({ name: 'exam.create_plan', args }, opts)).toMatchObject({ ok: false, code: 'denied' });
  expect(await lib.executeIceTool({ name: 'exam.update_plan', args: { examPlanId: plan.id, title: '改名' } }, opts)).toMatchObject({ ok: false, code: 'denied' });
  expect(ui).not.toHaveBeenCalled();
  expect(await lib.listExamPlans()).toEqual(before);
});

it.each(['[[梳理考点:保留结构补上差商]]', '[[学习工具:{"tool":"outline","args":{"brief":"保留结构补上差商"}}]]'])(
  'binds legacy outline to the active Ice exam and selected version %s', async control => {
    const space = await lib.createSpace({ name: '分析', category: 'math' });
    await lib.createArticle({ title: '讲义', kind: 'text', spaceId: space.id, blocks: [{ type: 'p', text: '差商极限。' }] });
    const plan = await lib.createExamPlan({ title: '分析期末', date: '2099-01-01', spaceIds: [space.id] });
    const old = await lib.generateExamSheet(plan.id, 'outline', { useAi: false });
    const session = await lib.createChatSession({ sourceMode: 'chat', examPlanId: plan.id });
    model(message(control), message('# 新版讲义\n\n导数是差商的极限。'));
    const reply = await lib.sendChatMessageStream({
      sessionId: session.id, sourceMode: 'chat', content: '别换结构，只补导数定义', outlineId: old.id,
      ice: { context: { ...context, page: 'exam', examPlanId: plan.id } }
    });
    expect(reply.studyResults?.[0]).toMatchObject({ kind: 'outline', id: reply.examSheetId });
    expect(reply.examSheetId).not.toBe(old.id);
    expect(await lib.listExamSheets(plan.id)).toHaveLength(2);
    expect(requests).toHaveLength(2);
    expect(JSON.stringify(requests[1])).toContain('保留结构补上差商');
    expect(JSON.stringify(requests[1])).toContain('一、范围与资料');
    expect(JSON.stringify(requests[1])).toContain('别换结构，只补导数定义');
  }
);

it('falls back to the Ice page course when the session is unbound', async () => {
  const { id: spaceId } = await lib.createSpace({ name: '页面课程', category: 'math' });
  const session = await lib.createChatSession({ sourceMode: 'chat' });
  model(message('', [native('notes__create', { spaceId, title: '页面', markdown: '记录' })]), message('已保存'));
  const reply = await lib.sendChatMessageStream({
    sessionId: session.id, sourceMode: 'chat', content: '保存记录',
    ice: { context: { ...context, page: 'space', spaceId } }
  });
  expect(reply.studyResults?.[0]).toMatchObject({ kind: 'note', label: '页面' });
  expect(await lib.listNotes({ spaceId })).toHaveLength(1);
});

it.each(['plan', 'session'])('preserves explicit narrow scope over %s courses', async source => {
  const a = await lib.createSpace({ name: '授权课程', category: 'math' });
  const b = await lib.createSpace({ name: '未授权课程', category: 'math' });
  const plan = await lib.createExamPlan({ title: '期末', date: '2099-01-01', spaceIds: [a.id, b.id] });
  const session = await lib.createChatSession({ sourceMode: 'chat',
    ...(source === 'plan' ? { examPlanId: plan.id } : { spaceId: b.id }) });
  model(message('', [native('notes__create', { spaceId: b.id, title: '越界', markdown: '记录' })]), message('已保存'));
  const reply = await lib.sendChatMessageStream({
    sessionId: session.id, sourceMode: 'chat', content: '保存记录',
    ice: { context, allowedSpaceIds: source === 'plan' ? [a.id] : [] }
  });
  expect(reply.content).toContain('授权范围');
  expect(await lib.listNotes({ spaceId: b.id })).toHaveLength(0);
});

it('keeps failed writes authoritative after a successful read and streams the follow-up', async () => {
  const space = await lib.createSpace({ name: '未授权', category: 'math' });
  const events: lib.IceStreamEvent[] = [];
  model(message('', [native('notes__create', { spaceId: space.id, title: '越界', markdown: '记录' })]),
    message('继续查看当前页面。', [native('ice__current_context', {})]), message('已经保存。'));
  const result = await lib.runIceTurn({ context, allowedSpaceIds: [], content: '保存后查看页面', onEvent: e => events.push(e) });
  expect(result.steps.map(s => s.status)).toEqual(['error', 'done']);
  expect(result).toMatchObject({ ok: false, error: { code: 'denied' } });
  expect(result.content).toContain('授权范围');
  expect(result.content).not.toContain('已经保存');
  expect(events.at(-1)?.type).toBe('error');
  expect(events.some(e => e.type === 'delta' && e.delta.includes('继续查看'))).toBe(true);
  expect(await lib.listNotes({ spaceId: space.id })).toHaveLength(0);
});

it('streams explanations immediately after a rejected write', async () => {
  model(message('', [native('exam__create_plan', { title: '期末' })]), message('请提供考试日期和课程。'));
  const deltas: string[] = [];
  const result = await lib.runIceTurn({ context, content: '新建考试',
    onEvent: e => { if (e.type === 'delta') deltas.push(e.delta); } });
  expect(result.error?.code).toBe('invalid_input');
  expect(deltas.join('')).toContain('请提供考试日期和课程。');
});

it('binds standalone outline aliases to the page and respects refusal and empty scope', async () => {
  const space = await lib.createSpace({ name: '概率', category: 'math' });
  const plan = await lib.createExamPlan({ title: '概率期末', date: '2099-01-01', spaceIds: [space.id] });
  const page = { ...context, page: 'exam' as const, examPlanId: plan.id };
  for (const allowedSpaceIds of [[], [space.id]]) {
    model(message('', [native('outline', { brief: '生成考点梳理' })]), message('已生成'));
    const out = await lib.runIceTurn({ context: page, allowedSpaceIds,
      content: allowedSpaceIds.length ? '不要生成考点梳理。' : '生成这场考试的考点梳理。' });
    expect(out.error?.code).toBe('denied');
    expect(out.steps[0].name).toBe('exam.generate_outline');
    expect(await lib.listExamSheets(plan.id)).toHaveLength(0);
  }
  model(message('[[梳理考点:补充概率定义]]'), message('# 讲义\n\n概率定义。'));
  const out = await lib.runIceTurn({ context: page, allowedSpaceIds: [space.id], content: '生成这场考试的考点梳理。' });
  expect(out.ok).toBe(true);
  expect(await lib.listExamSheets(plan.id)).toHaveLength(1);
});
