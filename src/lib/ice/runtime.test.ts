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
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); lib.setIcePageContext(context); lib.setIceFileBackend(); });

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
  expect(events.map(e => e.type)).toEqual(['thinking', 'step', 'step', 'step', 'thinking', 'delta', 'done']);
});

it('emits a preparing step when a tool name appears and throttles argument progress', async () => {
  const args = JSON.stringify({ path: '讲义.md', content: '讲义正文内容'.repeat(300) });
  const head = args.slice(0, 40);
  const rest = args.slice(head.length);
  const chunkSize = Math.ceil(rest.length / 24);
  const chunks = [
    'data: ' + JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_prep', function: { name: 'files__write', arguments: head } }] } }] }) + '\n\n',
    ...Array.from({ length: Math.ceil(rest.length / chunkSize) }, (_, i) =>
      'data: ' + JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: rest.slice(i * chunkSize, (i + 1) * chunkSize) } }] } }] }) + '\n\n'
    ),
    'data: ' + JSON.stringify({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] }) + '\n\n',
    'data: [DONE]\n\n'
  ].join('');
  model(new Response(chunks, { headers: { 'content-type': 'text/event-stream' } }), message('完成'));
  const events: lib.IceStreamEvent[] = [];
  const out = await lib.runIceTurn({
    content: '写讲义', context, sessionId: 'prep-progress', onEvent: e => events.push(e),
    ui: async (effect) => effect.target === 'document.format'
      ? { ok: true, approved: true, scope: 'once', choice: 'html' }
      : { ok: true, approved: false }
  });
  expect(out.steps).toHaveLength(1);
  const prepIndex = events.findIndex(e => e.type === 'step' && e.step.status === 'running' && e.step.name === 'files.write' && Boolean(e.step.progress?.label));
  expect(prepIndex).toBeGreaterThan(0);
  const prep = events[prepIndex];
  if (prep.type !== 'step') throw new Error('expected preparing step');
  expect(prep.step.id).toBe('call_prep');
  expect(prep.step.progress?.label).toMatch(/正在撰写讲义.*已生成 \d+ 字/);
  const dispatchIndex = events.findIndex((e, i) => i > prepIndex && e.type === 'step' && e.step.id === 'call_prep' && Boolean(e.step.args));
  const preparingEvents = dispatchIndex > 0 ? events.slice(prepIndex, dispatchIndex) : events.slice(prepIndex);
  const progress = preparingEvents.flatMap(e => e.type === 'step_progress' && e.id === 'call_prep' ? [e.progress.label ?? ''] : []);
  expect(progress.length).toBeGreaterThan(0);
  expect(progress.length).toBeLessThan(24);
  expect(progress.at(-1)).toContain(`已生成 ${args.length} 字`);
});

it('keeps staged progress notes in the final reply and separates stages', async () => {
  model(
    message('我先看一下当前页面，再回答你。', [native('ice__current_context', {})]),
    message('当前在「今天」。')
  );
  const events: lib.IceStreamEvent[] = [];
  const out = await lib.runIceTurn({ content: '现在在哪', context, onEvent: e => events.push(e) });
  expect(out.ok).toBe(true);
  expect(out.content).toBe('我先看一下当前页面，再回答你。\n\n当前在「今天」。');
  const visible = events.flatMap(e => e.type === 'delta' ? [e.delta] : []).join('');
  expect(visible).toBe(out.content);
});

it('streams staged progress text before tool calls and keeps it in history', async () => {
  const first = [
    { choices: [{ delta: { content: '我先读一下页面。' } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, id: 's1', function: { name: 'ice__current_context', arguments: '{}' } }] } }] },
    { choices: [{ delta: {}, finish_reason: 'tool_calls' }] }
  ].map(c => 'data: ' + JSON.stringify(c) + '\n\n').join('') + 'data: [DONE]\n\n';
  const second = [
    { choices: [{ delta: { content: '现在在「今天」。' } }] },
    { choices: [{ delta: {}, finish_reason: 'stop' }] }
  ].map(c => 'data: ' + JSON.stringify(c) + '\n\n').join('') + 'data: [DONE]\n\n';
  model(
    new Response(first, { headers: { 'content-type': 'text/event-stream' } }),
    new Response(second, { headers: { 'content-type': 'text/event-stream' } })
  );
  const snapshots: string[] = [];
  const out = await lib.runIceTurn({
    content: '现在在哪', context,
    onEvent: e => { if (e.type === 'delta') snapshots.push(e.delta); }
  });
  expect(out.ok).toBe(true);
  expect(out.content).toBe('我先读一下页面。\n\n现在在「今天」。');
  expect(snapshots.join('')).toBe(out.content);
});

it('stops repeated fruitless global searches and answers without tools instead of looping to a step limit', async () => {
  model(
    message('', [native('search__global', { query: '作业 第一次' })]),
    message('', [native('search__global', { query: '作业 第二次' })]),
    message('', [native('search__global', { query: '作业 第三次' })]),
    message('目前没有找到这份作业的原文，无法判断具体题目；请把作业题目或文件发给我。')
  );
  const out = await lib.runIceTurn({
    content: '全局搜索一下这个作业，然后分析一下这个作业应该怎么做',
    context
  });
  expect(out.ok).toBe(true);
  expect(out.content).toContain('请把作业题目或文件发给我');
  expect(out.steps.filter((step) => step.name === 'search.global')).toHaveLength(3);
  expect(requests).toHaveLength(4);
  expect(requests[3].tools).toBeUndefined();
  expect(String(requests[3].messages.at(-1)?.content)).toContain('不要再调用任何工具');
});

it('skips identical repeated reads and still produces a direct answer', async () => {
  model(
    message('', [native('ice__current_context', {})]),
    message('', [native('ice__current_context', {})]),
    message('', [native('ice__current_context', {})]),
    message('当前在「今天」页面。')
  );
  const out = await lib.runIceTurn({ content: '现在在哪', context });
  expect(out.ok).toBe(true);
  expect(out.content).toContain('当前在「今天」页面');
  expect(out.steps).toHaveLength(3);
  expect(out.steps.map((step) => step.status)).toEqual(['done', 'done', 'error']);
  const skipped = out.steps[1].result;
  expect(skipped && skipped.ok ? skipped.summary : '').toContain('重复读取已跳过');
  expect(requests).toHaveLength(4);
  expect(requests[3].tools).toBeUndefined();
});

it('streams final answer deltas as they arrive before the turn finishes', async () => {
  const chunks = ['第一段', '继续', '结束。'];
  const sse = chunks
    .map((delta) => 'data: ' + JSON.stringify({ choices: [{ delta: { content: delta } }] }) + '\n\n')
    .join('') + 'data: [DONE]\n\n';
  model(new Response(sse, { headers: { 'content-type': 'text/event-stream' } }));
  const events: lib.IceStreamEvent[] = [];
  const out = await lib.runIceTurn({ content: '写一段', context, onEvent: (event) => events.push(event) });
  expect(out.ok).toBe(true);
  expect(out.content).toBe('第一段继续结束。');
  const deltas = events.filter((event) => event.type === 'delta');
  expect(deltas.map((event) => (event.type === 'delta' ? event.delta : ''))).toEqual(chunks);
  expect(events.at(-1)?.type).toBe('done');
});

it('forwards live Ice deltas through the chat streaming pipeline', async () => {
  const chunks = ['你', '好', '！'];
  const sse = chunks
    .map((delta) => 'data: ' + JSON.stringify({ choices: [{ delta: { content: delta } }] }) + '\n\n')
    .join('') + 'data: [DONE]\n\n';
  model(new Response(sse, { headers: { 'content-type': 'text/event-stream' } }));
  const session = await lib.createChatSession({ sourceMode: 'chat' });
  const snapshots: string[] = [];
  const reply = await lib.sendChatMessageStream({
    sessionId: session.id,
    sourceMode: 'chat',
    content: '打个招呼',
    ice: { context },
    onDelta: (_delta, full) => snapshots.push(full)
  });
  expect(reply.content).toBe('你好！');
  expect(snapshots).toEqual(['你', '你好', '你好！']);
});

it('streams the raw answer live, then replaces it if review repairs math or garble', async () => {
  model(
    message('结论：公式写成了 \\frac{1}{2}，还有 \uFFFD 乱码。'),
    message('结论：公式 $\\frac{1}{2}$，还有正常文字。')
  );
  const events: lib.IceStreamEvent[] = [];
  const out = await lib.runIceTurn({ content: '讲讲公式', context, onEvent: e => events.push(e) });
  expect(out.ok).toBe(true);
  expect(out.content).toBe('结论：公式 $\\frac{1}{2}$，还有正常文字。');
  expect(events.map(e => e.type)).toEqual(['thinking', 'delta', 'step', 'step', 'replace', 'done']);
  const reviewStatus = events.find(e => e.type === 'step' && e.step.progress?.label === '正在校验公式/图示');
  expect(reviewStatus).toBeTruthy();
  const delta = events.find(e => e.type === 'delta');
  expect(delta && delta.type === 'delta' ? delta.delta : '').toBe('结论：公式写成了 \\frac{1}{2}，还有 \uFFFD 乱码。');
  const replaced = events.find(e => e.type === 'replace');
  expect(replaced && replaced.type === 'replace' ? replaced.text : '').toBe(out.content);
  expect(out.content).not.toContain('\uFFFD');
  expect(requests).toHaveLength(2);
  expect(requests[1].messages[0].content).toContain('审核');
});

it('skips heavy review on staged progress notes before tool calls', async () => {
  model(
    message('我先检查公式 $\\badcmd{x}$，然后读取页面。', [native('ice__current_context', {})]),
    message('读取完成。')
  );
  const out = await lib.runIceTurn({ content: '读取页面', context });
  expect(out.ok).toBe(true);
  expect(requests).toHaveLength(2);
  expect(out.content).toBe('我先检查公式 $\\badcmd{x}$，然后读取页面。\n\n读取完成。');
});

it('keeps a streamed answer visible instead of erasing it when a write claim needs retry', async () => {
  const space = await lib.createSpace({ name: '旧名字', category: 'math' });
  const longReply = '## 课程说明\n\n' + '这是一段完整的课程介绍正文。'.repeat(40) + '\n\n已为你改好课程名称。';
  const pieces = longReply.match(/.{1,40}/gs) ?? [longReply];
  const body = pieces.map(piece => 'data: ' + JSON.stringify({ choices: [{ delta: { content: piece } }] }) + '\n\n').join('') + 'data: [DONE]\n\n';
  model(
    new Response(body, { headers: { 'content-type': 'text/event-stream' } }),
    message('', [native('courses__update', { spaceId: space.id, name: '新名字' })]),
    message('已修改为「新名字」。')
  );
  const events: lib.IceStreamEvent[] = [];
  const out = await lib.runIceTurn({ content: '把课程名字改成新名字', context, onEvent: e => events.push(e) });
  expect(out.ok).toBe(true);
  expect(await lib.getSpace(space.id)).toMatchObject({ name: '新名字' });
  expect(out.content).toContain('这是一段完整的课程介绍正文。');
  expect(out.content).toContain('已修改为「新名字」。');
  let visible = '';
  for (const event of events) {
    if (event.type === 'delta') visible += event.delta;
    else if (event.type === 'replace') visible = event.text;
  }
  expect(visible).toContain('这是一段完整的课程介绍正文。');
  expect(visible).toContain('已修改为「新名字」。');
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
it('opens a course when Ice passes its name instead of the course id', async () => {
  const space = await lib.createSpace({ name: '数学分析（模拟）', category: 'math' });
  const target: lib.IcePageContext = { page: 'space', title: space.name, route: `#/spaces/${space.id}`, spaceId: space.id };
  const ui = vi.fn(async (_effect: lib.IceUiEffect) => ({ ok: true, visible: true, context: target }));
  const byId = await lib.executeIceTool({ name: 'nav.open_space', args: { spaceId: space.name } }, { ui });
  expect(byId.ok).toBe(true);
  expect(ui.mock.calls[0][0]).toMatchObject({ type: 'navigate', target: 'space', params: { spaceId: space.id } });
  const byName = await lib.executeIceTool({ name: 'nav.open_space', args: { courseName: space.name } }, { ui });
  expect(byName.ok).toBe(true);
  expect(ui.mock.calls[1][0]).toMatchObject({ type: 'navigate', target: 'space', params: { spaceId: space.id } });
  expect(await lib.executeIceTool({ name: 'nav.open_space', args: {} }, { ui })).toMatchObject({ code: 'invalid_input' });
  expect(await lib.executeIceTool({ name: 'nav.open_space', args: { spaceId: '不存在的课程' } }, { ui })).toMatchObject({ code: 'not_found' });
});
it('routes ui.click and ui.fill to declared page controls', async () => {
  const pageContext: lib.IcePageContext = {
    page: 'today',
    title: '今天',
    route: '#/',
    availablePageActions: ['ctl1', 'ctl2']
  };
  const ui = vi.fn(async (_effect: lib.IceUiEffect) => ({ ok: true, visible: true, context: pageContext }));
  expect((await lib.executeIceTool({ name: 'ui.click', args: { target: 'ctl1' } }, { context: pageContext, ui })).ok).toBe(true);
  expect(ui.mock.calls[0][0]).toMatchObject({ type: 'open_panel', target: 'ctl1' });
  expect((await lib.executeIceTool({ name: 'ui.fill', args: { target: 'ctl2', text: '高数' } }, { context: pageContext, ui })).ok).toBe(true);
  expect(ui.mock.calls[1][0]).toMatchObject({ type: 'fill', target: 'ctl2', params: { target: 'ctl2', text: '高数' } });
  expect(await lib.executeIceTool({ name: 'ui.click', args: { target: 'missing' } }, { context: pageContext, ui })).toMatchObject({ code: 'not_found' });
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
  expect(result.steps.map(s => s.status)).toEqual(['done', 'done']);
  const skipped = result.steps[1].result;
  expect(skipped && skipped.ok ? skipped.summary : '').toContain('重复写入已跳过');
  expect(await lib.listFlashcards({ spaceId: course.id })).toHaveLength(1);
});

it('settles a hung read tool batch as cancelled as soon as the turn is aborted', async () => {
  const controller = new AbortController();
  const runtime = new lib.IceRuntime({ signal: controller.signal });
  const pending = runtime.batch([
    { id: 'r1', name: 'library.read_article', args: { articleId: 'a' } },
    { id: 'r2', name: 'library.read_article', args: { articleId: 'b' } }
  ], () => new Promise<never>(() => {}));
  controller.abort();
  const results = await pending;
  expect(results.every((result) => !result.ok && result.code === 'cancelled')).toBe(true);
  expect(runtime.steps.map((step) => step.status)).toEqual(['cancelled', 'cancelled']);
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

it('allows course writes across the sandbox without an explicit scope, while explicit empty scope still denies', async () => {
  const s = await lib.createSpace({ name: '切换目标', category: 'general' });
  model(message('', [native('nav__open_space', { spaceId: s.id }), { ...native('notes__create', { spaceId: s.id, title: '可创建', markdown: '沙箱内直接写入' }), id: 'b' }]), message('已保存'));
  const out = await lib.runIceTurn({ content: '打开课程并记录', context, ui: async () => ({ ok: true, context: { route: '#/spaces/' + s.id, title: s.name, page: 'space', spaceId: s.id } }) });
  expect(out.steps.map(step => step.status)).toEqual(['done', 'done']);
  expect(await lib.listNotes({ spaceId: s.id })).toHaveLength(1);
  expect(await lib.listNotes({ spaceId: s.id })).toMatchObject([{ title: '可创建' }]);

  model(message('', [native('notes__create', { spaceId: s.id, title: '不应创建', markdown: '无授权' })]), message('无法写入'));
  const denied = await lib.runIceTurn({ content: '再写一条', context, allowedSpaceIds: [] });
  expect(denied.steps.map(step => step.status)).toEqual(['error']);
  expect(await lib.listNotes({ spaceId: s.id })).toHaveLength(1);
  expect(await lib.executeIceTool({ name: 'memory.list', args: { spaceId: ' ' } })).toMatchObject({ code: 'invalid_input' });
});

it('validates course queries, task identities, direct updates/deletes, and real deletion receipts', async () => {
  const course = await lib.createSpace({ name: '课程 A', category: 'math' });
  const s = course.id;
  const lesson = await lib.createLesson({ spaceId: s, title: '第一讲' });
  const call = (name: string, args: Record<string, unknown> = {}) => lib.executeIceTool({ name, args }, { allowedSpaceIds: [s], ui: async () => ({ ok: true, approved: false }) });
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
  expect(await call('plan.update_task', { ...target, title: '巩固', status: 'done' }))
    .toMatchObject({ data: { title: '巩固', status: 'done' } });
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

it('keeps the final reply when a successful turn repeats a write or deletes an absent file', async () => {
  const write = { title: '讲义', markdown: '正文' };
  model(
    message('', [native('notes__create', write), native('files__delete', { path: '旧文件.pdf' })]),
    message('', [native('notes__create', write)]),
    message('已生成讲义。')
  );
  const result = await lib.runIceTurn({ context, content: '写讲义并清理旧文件', sessionId: 'benign-reply' });
  expect(result).toMatchObject({ ok: true, content: '已生成讲义。' });
  expect(result.error).toBeUndefined();
  expect(result.steps.map(s => s.status)).toEqual(['done', 'error', 'done']);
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

it('nudges a fake completion claim without tool calls and executes the real write', async () => {
  const space = await lib.createSpace({ name: '旧名字', category: 'math' });
  model(
    message('已为你改好课程名称，修改成功了。'),
    message('', [native('courses__update', { spaceId: space.id, name: '新名字' })]),
    message('已修改。')
  );
  const out = await lib.runIceTurn({ content: '把课程名字改成新名字', context });
  expect(out.ok).toBe(true);
  expect(out.metrics.toolCalls).toBe(1);
  expect(requests).toHaveLength(3);
  expect(JSON.stringify(requests[1].messages)).toContain('没有成功调用任何写入工具');
  expect((await lib.getSpace(space.id))?.name).toBe('新名字');
});

it('fails honestly when the model keeps claiming writes without calling tools', async () => {
  const space = await lib.createSpace({ name: '勿删课程', category: 'math' });
  model(message('已删除课程。'), message('已经删除完成了。'), message('全部完成，已删好。'));
  const out = await lib.runIceTurn({ content: '删除这门课', context });
  expect(out.ok).toBe(false);
  expect(out.error?.code).toBe('execution_failed');
  expect(out.error?.message).toContain('没有实际调用写入工具');
  expect(out.metrics.toolCalls).toBe(0);
  expect(await lib.getSpace(space.id)).toBeTruthy();
});

it('exposes full sandbox CRUD for courses, lessons, notes, flashcards, exams, reading and pushes without confirmation cards', async () => {
  const ui: import('../types').IceUiHandler = async (effect) => effect.type === 'navigate'
    ? { ok: true, context: { ...context, page: 'exam' as const, examPlanId: String(effect.params?.examPlanId) } }
    : { ok: true, approved: false };
  const call = (name: string, args: Record<string, unknown> = {}) => lib.executeIceTool({ name, args }, { ui });
  const created = await call('courses.create', { name: '离散数学', category: 'math', description: '图论与逻辑' });
  expect(created).toMatchObject({ ok: true, data: { name: '离散数学' } });
  const spaceId = (created as { data: { id: string } }).data.id;
  expect(await call('courses.update', { spaceId, name: '离散数学 II', isFavorite: true }))
    .toMatchObject({ ok: true, data: { name: '离散数学 II', isFavorite: true } });

  const lesson = await call('lessons.create', { spaceId, title: '图论入门' });
  const lessonId = (lesson as { data: { id: string } }).data.id;
  expect(await call('lessons.update', { lessonId, title: '图论基础', status: 'organized', notesMarkdown: '草稿' }))
    .toMatchObject({ ok: true, data: { title: '图论基础', status: 'organized' } });
  expect(await call('lessons.confirm_notes', { lessonId, markdown: '确认后的课堂笔记' }))
    .toMatchObject({ ok: true, data: { notesMarkdown: '确认后的课堂笔记' } });

  const note = await call('notes.create', { spaceId, title: '欧拉公式', markdown: 'V-E+F=2' });
  const noteId = (note as { data: { id: string } }).data.id;
  expect(await call('notes.update', { spaceId, noteId, markdown: 'V - E + F = 2', title: '欧拉公式（修）', overwrite: true }))
    .toMatchObject({ ok: true, data: { title: '欧拉公式（修）' } });
  expect(await call('notes.delete', { spaceId, noteId })).toMatchObject({ ok: true });
  expect((await lib.listNotes({ spaceId })).some(item => item.id === noteId)).toBe(false);

  const card = await call('review.create_flashcard', { spaceId, front: '握手定理', back: '度数之和为偶数' });
  const flashcardId = (card as { data: { id: string } }).data.id;
  expect(await call('review.update_flashcard', { flashcardId, back: '度数和等于边数的两倍' }))
    .toMatchObject({ ok: true, data: { back: '度数和等于边数的两倍' } });
  expect(await call('review.delete_flashcard', { flashcardId })).toMatchObject({ ok: true });
  expect(await lib.listFlashcards({ spaceId })).toHaveLength(0);

  const planOut = await call('exam.create_plan', { title: '离散期末', date: '2099-06-01', spaceIds: [spaceId] });
  const examPlanId = (planOut as { data: { id: string } }).data.id;
  expect(await call('exam.update_plan', { examPlanId, title: '离散数学期末' }))
    .toMatchObject({ ok: true, data: { title: '离散数学期末' } });
  const outline = await lib.generateExamSheet(examPlanId, 'outline', { useAi: false });
  expect(await call('exam.delete_sheet', { examPlanId, sheetId: outline.id })).toMatchObject({ ok: true });
  expect(await lib.listExamSheets(examPlanId)).toHaveLength(0);
  expect(await call('exam.delete_plan', { examPlanId })).toMatchObject({ ok: true });
  expect(await lib.getExamPlan(examPlanId)).toBeUndefined();

  const reading = await call('library.import', { title: '待整理文章', text: '一篇需要整理的阅读材料。' });
  const articleId = (reading as { data: { id: string } }).data.id;
  expect(await call('library.update_article', { articleId, title: '已整理文章', spaceId }))
    .toMatchObject({ ok: true, data: { title: '已整理文章', spaceId } });
  expect(await call('library.delete_article', { articleId })).toMatchObject({ ok: true });
  expect(await lib.getArticle(articleId)).toBeUndefined();

  expect(await call('courses.delete', { spaceId })).toMatchObject({ ok: true });
  expect(await lib.getSpace(spaceId)).toBeUndefined();
  expect(await call('courses.restore', { spaceId })).toMatchObject({ ok: true });
  expect(await lib.getSpace(spaceId)).toMatchObject({ id: spaceId });

  const scoped = { allowedSpaceIds: [spaceId] };
  const push = await lib.executeIceTool({ name: 'bookshelf.set_settings', args: { enabled: true, sources: ['https://example.com/feed'], dailyLimit: 2 } }, scoped);
  expect(push).toMatchObject({ ok: true });
  const pushedCard = await lib.createFlashcard({ spaceId, front: '正', back: '反' });
  expect(await lib.executeIceTool({ name: 'review.delete_flashcard', args: { flashcardId: pushedCard.id } }, { allowedSpaceIds: [] }))
    .toMatchObject({ code: 'denied' });
});

it('revises an existing outline when the native or legacy tool asks to repair garbled layout', async () => {
  const space = await lib.createSpace({ name: '线代', category: 'math' });
  const plan = await lib.createExamPlan({ title: '线代期末', date: '2099-01-02', spaceIds: [space.id] });
  const page = { ...context, page: 'exam' as const, examPlanId: plan.id };
  await lib.generateExamSheet(plan.id, 'outline', { useAi: false });
  const before = await lib.listExamSheets(plan.id);
  expect(before).toHaveLength(1);

  model(
    message('', [native('exam__generate_outline', { examPlanId: plan.id, instruction: '修复排版乱码并重新排版' })]),
    message('# 线代期末\n\n## 第一章 修复版\n- 矩阵与行列式'),
    message('已另存修复版。')
  );
  const nativeOut = await lib.runIceTurn({ context: page, allowedSpaceIds: [space.id], content: '修复排版乱码' });
  expect(nativeOut.ok).toBe(true);
  const afterNative = await lib.listExamSheets(plan.id);
  expect(afterNative).toHaveLength(2);
  expect(afterNative.some(s => s.markdown.includes('修复版'))).toBe(true);
  expect(requests.some(r => JSON.stringify(r.messages).includes('修复排版乱码'))).toBe(true);

  const beforeLegacy = afterNative.length;
  model(message('[[梳理考点:修复排版乱码]]'), message('# 线代期末\n\n## 第一章 再修版\n- 线性方程组'), message('已修复。'));
  const legacyOut = await lib.runIceTurn({ context: page, allowedSpaceIds: [space.id], content: '帮我修复排版乱码，重新排版' });
  expect(legacyOut.ok).toBe(true);
  expect(legacyOut.error).toBeUndefined();
  const afterLegacy = await lib.listExamSheets(plan.id);
  expect(afterLegacy).toHaveLength(beforeLegacy + 1);
  expect(afterLegacy.some(s => s.markdown.includes('再修版'))).toBe(true);
});

it('keeps running past 8 tool rounds and finishes with the model summary', async () => {
  const queries = ['闪卡', '错题', '任务', '考试', '课程', '课堂', '笔记', '记忆', '资料', '设置'];
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    const body = JSON.parse(init.body);
    requests.push(body);
    const query = queries[requests.length - 1];
    if (body.tools && query) return message('', [native('ice__search_capabilities', { query })]);
    return message('已查完，开始总结。');
  }));
  const out = await lib.runIceTurn({ content: '多查几轮', context });
  expect(out.ok).toBe(true);
  expect(out.content).toBe('已查完，开始总结。');
  expect(requests).toHaveLength(11);
  expect(out.metrics.requests).toBe(11);
});

it('wraps up with a text-only summary after a fruitless tool loop instead of hitting a fixed step cap', async () => {
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    const body = JSON.parse(init.body);
    requests.push(body);
    if (body.tools) return message('', [native('ice__current_context', {})]);
    return message('总结：已完成若干查询，未生成文件。');
  }));
  const out = await lib.runIceTurn({ content: '一直查', context });
  expect(out.ok).toBe(true);
  expect(out.content).toBe('总结：已完成若干查询，未生成文件。');
  expect(requests).toHaveLength(4);
  expect(requests.at(-1)?.tools).toBeUndefined();
  expect(JSON.stringify(requests.at(-1)?.messages)).toContain('不要再调用任何工具');
});

it('surfaces the real Ice cutoff error in chat instead of the generic fallback sentence', async () => {
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    const body = JSON.parse(init.body);
    requests.push(body);
    if (body.tools) return message('', [native('ice__current_context', {})]);
    return message('');
  }));
  const session = await lib.createChatSession({ sourceMode: 'chat' });
  const reply = await lib.sendChatMessageStream({ sessionId: session.id, sourceMode: 'chat', content: '帮我做讲义', ice: { context } });
  expect(reply.content).not.toBe('请核对已完成的操作，后续步骤未完成。');
  expect(reply.content.length).toBeGreaterThan(0);
});

it('recovers from a truncated tool call by asking the model to split its output and finish', async () => {
  const chunks = [
    { choices: [{ delta: { tool_calls: [{ index: 0, id: 't1', function: { name: 'notes__create', arguments: '{"spaceId":"demo-space-analysis","title":"长讲义","markdown":"' } }] }, finish_reason: null }] },
    { choices: [{ delta: {}, finish_reason: 'length' }] }
  ];
  const sse = chunks.map(c => 'data: ' + JSON.stringify(c) + '\n\n').join('') + 'data: [DONE]\n\n';
  model(new Response(sse, { headers: { 'content-type': 'text/event-stream' } }), message('已拆分完成：讲义已分成三份笔记。'));
  const out = await lib.runIceTurn({ content: '写一份很长的讲义', context });
  expect(out.ok).toBe(true);
  expect(out.content).toBe('已拆分完成：讲义已分成三份笔记。');
  expect(out.metrics.toolCalls).toBe(0);
  expect(requests).toHaveLength(2);
  expect(JSON.stringify(requests[1].messages)).toContain('被截断');
});

it('compacts older Ice tool results mid-turn to stay inside the configured model window', async () => {
  const space = await lib.createSpace({ name: '大笔记', category: 'math' });
  const noteIds: string[] = [];
  for (let index = 0; index < 5; index++) {
    const created = await lib.executeIceTool({
      name: 'notes.create',
      args: { spaceId: space.id, title: `大笔记${index}`, markdown: `第${index}份` + '甲'.repeat(12_000) + '结尾标记' }
    });
    expect(created.ok).toBe(true);
    noteIds.push((created as { data: { id: string } }).data.id);
  }
  lib.setModelContextWindowOverride('mock', 8192);
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    const body = JSON.parse(init.body);
    requests.push(body);
    if (body.tools && requests.length <= 5) return message('', [native('notes__get', { spaceId: space.id, noteId: noteIds[requests.length - 1] })]);
    return message('已经读完并总结。');
  }));
  const out = await lib.runIceTurn({ content: '读几份大笔记然后总结', context });
  expect(out.ok).toBe(true);
  expect(out.content).toBe('已经读完并总结。');
  expect(requests.length).toBe(6);
  const toolMessages = ((requests.at(-1)?.messages ?? []) as { role: string }[]).filter((m) => m.role === 'tool');
  expect(toolMessages.length).toBeGreaterThan(0);
  const serialized = JSON.stringify(toolMessages);
  expect(serialized).toContain('较早工具结果已压缩');
  expect(serialized).not.toContain('结尾标记');
});

it('streams reasoning separately from the answer and keeps tool arguments for the process view', async () => {
  const sse = [
    { choices: [{ delta: { reasoning_content: '先查页面。' } }] },
    { choices: [{ delta: { tool_calls: [{ index: 0, id: 'r1', function: { name: 'ice__current_context', arguments: '{}' } }] } }] },
    { choices: [{ delta: {}, finish_reason: 'tool_calls' }] }
  ].map(c => 'data: ' + JSON.stringify(c) + '\n\n').join('') + 'data: [DONE]\n\n';
  const answer = [
    { choices: [{ delta: { reasoning_content: '已经知道页面。' } }] },
    { choices: [{ delta: { content: '当前在「今天」。' } }] },
    { choices: [{ delta: {}, finish_reason: 'stop' }] }
  ].map(c => 'data: ' + JSON.stringify(c) + '\n\n').join('') + 'data: [DONE]\n\n';
  model(
    new Response(sse, { headers: { 'content-type': 'text/event-stream' } }),
    new Response(answer, { headers: { 'content-type': 'text/event-stream' } })
  );
  const events: lib.IceStreamEvent[] = [];
  const out = await lib.runIceTurn({ content: '现在在哪', context, onEvent: e => events.push(e) });
  expect(out.ok).toBe(true);
  expect(out.content).toBe('当前在「今天」。');
  const reasoning = events.filter(e => e.type === 'reasoning').map(e => (e.type === 'reasoning' ? e.delta : ''));
  expect(reasoning.join('')).toBe('先查页面。已经知道页面。');
  expect(out.steps[0].args).toEqual({});
  expect(out.steps[0].title).toBe('读取当前页面与选区');
});

it('retries with a larger output budget when reasoning consumes all tokens without visible text', async () => {
  const truncated = [
    { choices: [{ delta: { reasoning_content: '想了很久' } }] },
    { choices: [{ delta: {}, finish_reason: 'length' }] }
  ].map(c => 'data: ' + JSON.stringify(c) + '\n\n').join('') + 'data: [DONE]\n\n';
  model(
    new Response(truncated, { headers: { 'content-type': 'text/event-stream' } }),
    message('讲义与模拟题已整理完成。')
  );
  const events: lib.IceStreamEvent[] = [];
  const out = await lib.runIceTurn({ content: '生成讲义', context, onEvent: e => events.push(e) });
  expect(out.ok).toBe(true);
  expect(out.content).toBe('讲义与模拟题已整理完成。');
  expect(requests).toHaveLength(2);
  expect(requests[1].max_tokens).toBeGreaterThan(requests[0].max_tokens);
  expect(JSON.stringify(requests[1].messages)).toContain('输出因长度上限被截断');
  expect(events.some(e => e.type === 'reasoning')).toBe(true);
});

it('continues a long final answer that hit the output limit instead of cutting it off', async () => {
  const first = [
    { choices: [{ delta: { content: '第一段内容。' } }] },
    { choices: [{ delta: {}, finish_reason: 'length' }] }
  ].map(c => 'data: ' + JSON.stringify(c) + '\n\n').join('') + 'data: [DONE]\n\n';
  const second = [
    { choices: [{ delta: { content: '第二段内容。' } }] },
    { choices: [{ delta: {}, finish_reason: 'stop' }] }
  ].map(c => 'data: ' + JSON.stringify(c) + '\n\n').join('') + 'data: [DONE]\n\n';
  model(
    new Response(first, { headers: { 'content-type': 'text/event-stream' } }),
    new Response(second, { headers: { 'content-type': 'text/event-stream' } })
  );
  const out = await lib.runIceTurn({ content: '写长回答', context });
  expect(out.ok).toBe(true);
  expect(out.content).toBe('第一段内容。第二段内容。');
  expect(requests).toHaveLength(2);
  expect(JSON.stringify(requests[1].messages)).toContain('紧接着上文继续输出');
});

it('executes array-wrapped compatibility tool payloads instead of showing them as text', async () => {
  const page = { ...context, availablePageActions: ['entry'] };
  const ui = vi.fn(async (_effect: lib.IceUiEffect) => ({ ok: true, visible: true, context: page }));
  const events: lib.IceStreamEvent[] = [];
  const payload = JSON.stringify([{ toolCalls: [{ name: 'ui.focus', args: { target: 'entry' } }] }]);
  model(message(payload), message('已定位到输入框。'));
  const out = await lib.runIceTurn({ content: '帮我定位', context: page, ui, onEvent: e => events.push(e) });
  expect(out.ok).toBe(true);
  expect(out.content).toBe('已定位到输入框。');
  expect(out.steps.map(s => s.name)).toEqual(['ui.focus']);
  expect(ui).toHaveBeenCalledTimes(1);
  const streamed = events.flatMap(e => e.type === 'delta' ? [e.delta] : e.type === 'replace' ? [e.text] : []).join('\n');
  expect(streamed).not.toContain('toolCalls');
});

it('parses DeepSeek DSML tool markup mixed with text and never streams or stores the markup', async () => {
  const page = { ...context, availablePageActions: ['ctl238'] };
  const ui = vi.fn(async (_effect: lib.IceUiEffect) => ({ ok: true, visible: true, context: page }));
  const dsml = '<｜｜DSML｜｜calls><｜｜DSML｜｜invoke name="ui.click"><｜｜DSML｜｜parameter name="target" string="true">ctl238</｜｜DSML｜｜parameter></｜｜DSML｜｜invoke></｜｜DSML｜｜calls>';
  model(message(`你好，我刚用课程工具尝试创建课程。\n${dsml}`), message('已经点好了。'));
  const events: lib.IceStreamEvent[] = [];
  const out = await lib.runIceTurn({ content: '你好', context: page, ui, onEvent: e => events.push(e) });
  expect(out.ok).toBe(true);
  expect(out.content).toBe('你好，我刚用课程工具尝试创建课程。\n\n已经点好了。');
  expect(out.steps[0]).toMatchObject({ name: 'ui.click', args: { target: 'ctl238' }, status: 'done' });
  expect(ui.mock.calls[0][0]).toMatchObject({ type: 'open_panel', target: 'ctl238' });
  const visible = events.flatMap(e => e.type === 'delta' ? [e.delta] : e.type === 'replace' ? [e.text] : []).join('\n');
  expect(visible).not.toContain('DSML');
  expect(visible).not.toContain('ctl238');
});

it('parses DSML parameters with JSON values and strips the markup from surrounding text', async () => {
  const { parseDsml } = await import('./turn');
  const single = '前文 <|DSML|calls><|DSML|invoke name="ui__fill"><|DSML|parameter name="target" string="true">ctl865</|DSML|parameter><|DSML|parameter name="count" string="false">2</|DSML|parameter></|DSML|invoke></|DSML|calls> 后文';
  expect(parseDsml(single)).toEqual({
    reply: '前文  后文',
    calls: [{ name: 'ui.fill', args: { target: 'ctl865', count: 2 } }]
  });
  const truncated = parseDsml('先做一步。<｜｜DSML｜｜invoke name="ui.click"><｜｜DSML｜｜parameter name="target" string="true">ct');
  expect(truncated).toEqual({ reply: '先做一步。', calls: [] });
});

it('runs consecutive read-only calls in parallel even when mixed with a trailing write call', async () => {
  const runtime = new lib.IceRuntime();
  const order: string[] = [];
  let activeReads = 0;
  let maxConcurrentReads = 0;
  const results = await runtime.batch([
    { id: 'r1', name: 'courses.list', args: {} },
    { id: 'r2', name: 'exam.list_plans', args: {} },
    { id: 'w1', name: 'courses.create', args: { name: '新课' } }
  ], async (call) => {
    order.push(`start:${call.name}`);
    if (call.name !== 'courses.create') {
      activeReads++;
      maxConcurrentReads = Math.max(maxConcurrentReads, activeReads);
      await new Promise((resolve) => setTimeout(resolve, 15));
      activeReads--;
    }
    order.push(`end:${call.name}`);
    return { ok: true, data: { name: call.name } };
  });
  expect(results).toHaveLength(3);
  expect(maxConcurrentReads).toBe(2);
  expect(order.indexOf('start:courses.create')).toBeGreaterThan(order.indexOf('end:courses.list'));
  expect(order.indexOf('start:courses.create')).toBeGreaterThan(order.indexOf('end:exam.list_plans'));
});

it('isolates progress callbacks across concurrent dispatches', async () => {
  const events: lib.IceStreamEvent[] = [];
  const runtime = new lib.IceRuntime({ onEvent: (event) => events.push(event) });
  let active = 0;
  let maxActive = 0;
  await runtime.batch([
    { id: 'p1', name: 'courses.list', args: {} },
    { id: 'p2', name: 'exam.list_plans', args: {} }
  ], async (call, onProgress) => {
    active++;
    maxActive = Math.max(maxActive, active);
    await new Promise((resolve) => setTimeout(resolve, call.id === 'p1' ? 15 : 1));
    onProgress({ label: `进度:${call.name}` });
    active--;
    return { ok: true, data: {} };
  });
  expect(maxActive).toBe(2);
  const progress = events.filter((event): event is Extract<lib.IceStreamEvent, { type: 'step_progress' }> => event.type === 'step_progress');
  expect(progress.map((event) => [event.id, event.progress.label]).sort()).toEqual([
    ['p1', '进度:courses.list'],
    ['p2', '进度:exam.list_plans']
  ]);
  expect(runtime.steps.map((step) => [step.id, step.progress?.label]).sort()).toEqual([
    ['p1', '进度:courses.list'],
    ['p2', '进度:exam.list_plans']
  ]);
});

it('keeps file tool progress attached to its own step when reads run in parallel', async () => {
  const files = new Map([['a.md', '甲文件内容'], ['b.md', '乙文件内容']]);
  lib.setIceFileBackend({
    read: async (path) => {
      await new Promise((resolve) => setTimeout(resolve, path === 'a.md' ? 20 : 1));
      return files.get(path) ?? null;
    },
    compareAndWrite: async () => false
  });
  const events: lib.IceStreamEvent[] = [];
  const opts: lib.IceExecutionOptions = { sessionId: 'progress-session', onEvent: (event) => events.push(event) };
  const runtime = new lib.IceRuntime(opts);
  const { adapt } = await import('./gateway');
  const results = await runtime.batch([
    { id: 'a', name: 'files.read', args: { path: 'a.md' } },
    { id: 'b', name: 'files.read', args: { path: 'b.md' } }
  ], (call) => adapt(call, opts));
  expect(results.every((result) => result.ok)).toBe(true);
  const progress = events.filter((event): event is Extract<lib.IceStreamEvent, { type: 'step_progress' }> => event.type === 'step_progress');
  expect(progress.find((event) => event.id === 'a')?.progress.label).toContain('a.md');
  expect(progress.find((event) => event.id === 'b')?.progress.label).toContain('b.md');
  expect(progress.find((event) => event.id === 'a')?.progress.label).not.toContain('b.md');
  expect(Object.hasOwn(opts, 'onProgress')).toBe(false);
});

it('does not parallelize browser page actions or opening the study browser', async () => {
  const runtime = new lib.IceRuntime();
  const order: string[] = [];
  let active = 0;
  let maxActive = 0;
  await runtime.batch([
    { id: 'c1', name: 'browser.click', args: { ref: 'e1' } },
    { id: 'c2', name: 'browser.click', args: { ref: 'e2' } },
    { id: 'o1', name: 'library.open_in_browser', args: { url: 'https://example.com' } }
  ], async (call) => {
    active++;
    maxActive = Math.max(maxActive, active);
    order.push(`start:${call.id}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
    order.push(`end:${call.id}`);
    active--;
    return { ok: true, data: {} };
  });
  expect(maxActive).toBe(1);
  expect(order).toEqual(['start:c1', 'end:c1', 'start:c2', 'end:c2', 'start:o1', 'end:o1']);
});

it('does not falsely trigger write-claim retry on pure how-to questions', async () => {
  model(message('你把第三步的符号改一下，这样就改好了，流程也全部完成了。'));
  const out = await lib.runIceTurn({ content: '怎么修改这个公式的排版？', context });
  expect(out.ok).toBe(true);
  expect(requests).toHaveLength(1);
});
