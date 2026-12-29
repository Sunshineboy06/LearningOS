import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as lib from '../index';
import { db } from '../db';
import { autoEnableCapabilityNames, capability, getIceToolSchemas, getIceToolSchemasFor, pageCapabilityNames, searchIceCapabilities } from './manifest';

const settings = { baseUrl: 'http://127.0.0.1:5541/v1', apiKey: 'sk-test-only', model: 'mock' };
const context: lib.IcePageContext = { page: 'today', title: '今天', route: '#/today' };
const message = (content: string, calls?: unknown[]) => Response.json({
  choices: [{ message: { content, tool_calls: calls }, finish_reason: calls ? 'tool_calls' : 'stop' }],
  usage: { prompt_tokens: 10, completion_tokens: 5 }
});
const native = (name: string, args: unknown) => ({ id: 'c1', type: 'function', function: { name, arguments: JSON.stringify(args) } });
const requests: Record<string, any>[] = [];
function model(...replies: Response[]) {
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    requests.push(JSON.parse(init.body));
    return replies.shift() ?? message('结束');
  }));
}
const toolNames = (index = 0) => ((requests[index].tools ?? []) as { function: { name: string } }[])
  .map((tool) => tool.function.name);

beforeEach(async () => {
  requests.length = 0;
  localStorage.clear();
  await Promise.all(db.tables.map((table) => table.clear()));
  lib.setAiSettings(settings);
  lib.setIcePageContext(context);
  lib.setMemoryEnabled(true);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  lib.setIcePageContext(context);
  lib.setMemoryEnabled(true);
});

it('marks browser and background tools with accurate read/write flags for batch ordering', () => {
  for (const name of ['browser.read', 'browser.find', 'background.list']) {
    expect(capability(name)?.readOnly).toBe(true);
  }
  for (const name of ['browser.click', 'browser.fill', 'browser.navigate', 'browser.scroll', 'browser.close', 'library.open_in_browser']) {
    expect(capability(name)?.readOnly).toBe(false);
  }
  expect(capability('library.open_in_browser')?.effects.length ?? 0).toBeGreaterThan(0);
});

it('reuses cached tool schemas instead of cloning the full catalog every round', () => {
  const first = getIceToolSchemas('ice');
  expect(getIceToolSchemas('ice')).toBe(first);
  const subset = getIceToolSchemasFor(['files.read', 'ice.current_context'], 'ice');
  expect(subset.map((schema) => schema.function.name)).toEqual(['ice__current_context', 'files__read']);
  expect(getIceToolSchemasFor(['files.read', 'ice.current_context'], 'ice')).toEqual(subset);
  expect(getIceToolSchemasFor(['files.read']).every((schema) => schema.function.name === 'files__read')).toBe(true);
});

it('fuzzy-matches capability search from natural sentences and Chinese keywords', () => {
  const names = (query: string) => searchIceCapabilities(query).slice(0, 12).map((cap) => cap.name);
  expect(names('创建学习任务并设定截止日期')).toContain('plan.create_task');
  expect(names('背单词')).toEqual(expect.arrayContaining(['vocab.today', 'vocab.learn_word']));
  expect(names('回收站里有什么')).toContain('trash.list');
  expect(names('恢复误删的笔记')).toContain('trash.restore');
  expect(names('我的词书今天学什么')).toEqual(expect.arrayContaining(['vocab.today', 'vocab.list_books']));
  expect(names('搜一下所有关于极限的内容')).toContain('search.global');
  expect(names('查看未读通知')).toContain('notifications.list');
  expect(names('完全不存在zzz')).toEqual([]);
});

it('preloads vocab, trash, notification, search and stats tools from text or page', () => {
  expect(autoEnableCapabilityNames('帮我背单词，看看今天要学什么')).toEqual(
    expect.arrayContaining(['vocab.today', 'vocab.set_daily_new', 'dictionary.lookup'])
  );
  expect(autoEnableCapabilityNames('打开回收站恢复误删的笔记')).toEqual(
    expect.arrayContaining(['trash.list', 'trash.restore'])
  );
  expect(autoEnableCapabilityNames('看看未读通知')).toEqual(
    expect.arrayContaining(['notifications.list', 'notifications.mark_read'])
  );
  expect(autoEnableCapabilityNames('我的学习统计')).toEqual(expect.arrayContaining(['stats.summary']));
  expect(autoEnableCapabilityNames('打开今日推送')).toEqual(
    expect.arrayContaining(['nav.open_reading', 'bookshelf.get_daily'])
  );
  expect(pageCapabilityNames('words')).toEqual(expect.arrayContaining(['vocab.today', 'vocab.add_book']));
  expect(pageCapabilityNames('review')).toContain('review.get_due');
  expect(pageCapabilityNames('coach')).toEqual([]);
});

it('exposes reading section parameter for nav.open_reading and routes daily push to reading?tab=daily', async () => {
  const cap = capability('nav.open_reading');
  expect(cap?.description).toContain('今日推送');
  const properties = cap?.inputSchema.properties as Record<string, unknown> | undefined;
  expect(properties?.section).toEqual({
    type: 'string',
    enum: ['daily', 'shelf', 'discover', 'import']
  });
  expect(cap?.inputSchema.required).toEqual([]);

  const effects: lib.IceUiEffect[] = [];
  const res = await lib.executeIceTool(
    { name: 'nav.open_reading', args: { section: 'daily' } },
    {
      ui: async (effect) => {
        effects.push(effect);
        return { ok: true, visible: true, context: { page: 'reading', title: '阅读', route: '#/reading?tab=daily' } };
      }
    }
  );
  expect(res.ok).toBe(true);
  expect(effects).toEqual([
    expect.objectContaining({
      type: 'navigate',
      target: 'reading',
      params: { section: 'daily' },
      waitFor: 'route_ready'
    })
  ]);
});

it('preloads matching page tools without an extra tool set on general pages', async () => {
  model(message('好的'));
  await lib.runIceTurn({ content: '今天学什么', context: { page: 'words', title: '单词', route: '#/words' } });
  const names = toolNames(0);
  expect(names).toEqual(expect.arrayContaining(['vocab__today', 'vocab__add_book', 'vocab__learn_word']));
  expect(String(requests[0].messages[0].content)).toContain('上下文默认值');
  expect(String(requests[0].messages[0].content)).toContain('能力分组');
});

it('fills context ids for required tool fields and defaults course targets from the current page', async () => {
  const space = await lib.createSpace({ name: '高数', category: 'math' });
  const article = await lib.createArticle(
    { title: '极限讲义', kind: 'pdf', blocks: [], pageCount: 1, hasBlob: true, spaceId: space.id },
    { pages: [{ page: 1, text: '极限的定义', blocks: [] }] }
  );
  model(
    message('', [native('library__read_article', {})]),
    message('读完了')
  );
  const read = await lib.runIceTurn({
    content: '总结一下这篇资料',
    context: { page: 'reader', route: `#/read/${article.id}`, title: '阅读', articleId: article.id, spaceId: space.id },
    allowedSpaceIds: [space.id]
  });
  expect(read.ok).toBe(true);
  expect(read.steps[0]).toMatchObject({ name: 'library.read_article', status: 'done' });
  expect((read.steps[0].result as { data?: { title?: string; content?: string } } | undefined)?.data).toMatchObject({
    title: '极限讲义',
    content: '极限的定义'
  });

  requests.length = 0;
  model(
    message('', [native('review__create_flashcard', { front: '极限', back: 'ε-δ 定义' })]),
    message('已创建')
  );
  const card = await lib.runIceTurn({
    content: '帮我建一张闪卡',
    context: { page: 'space', route: `#/spaces/${space.id}`, title: '高数', spaceId: space.id },
    allowedSpaceIds: [space.id]
  });
  expect(card.ok).toBe(true);
  expect(card.steps[0]).toMatchObject({ name: 'review.create_flashcard', status: 'done' });
  expect(await lib.listFlashcards({ spaceId: space.id })).toHaveLength(1);
});

it('lets Ice control vocabulary books, trash, global search, stats, notifications, knowledge and the memory switch', async () => {
  const space = await lib.createSpace({ name: '高数', category: 'math' });
  const call = (name: string, args: Record<string, unknown> = {}) =>
    lib.executeIceTool({ name, args }, { allowedSpaceIds: [space.id], ui: async () => ({ ok: true, approved: true }) });

  const books = await call('vocab.list_books');
  expect(books.ok).toBe(true);
  const list = (books as { data: { books: { id: string; added: boolean }[] } }).data.books;
  expect(list.length).toBeGreaterThan(0);
  const bookId = list[0].id;
  expect(await call('vocab.add_book', { bookId })).toMatchObject({ ok: true });
  expect(await call('vocab.set_active_book', { bookId })).toMatchObject({ ok: true });
  expect(await call('vocab.set_daily_new', { count: 12 })).toMatchObject({ ok: true, data: { dailyNew: 12 } });
  expect(await call('vocab.set_goals', { goals: ['cet4'] })).toMatchObject({ ok: true, data: { goals: ['cet4'] } });
  const today = await call('vocab.today');
  expect(today).toMatchObject({ ok: true, data: { dailyNew: 12 } });
  expect((today as { data: { newWords: unknown[] } }).data.newWords.length).toBeLessThanOrEqual(12);
  expect(await call('vocab.remove_book', { bookId })).toMatchObject({ ok: true });
  expect(await call('vocab.set_daily_new', { count: 0 })).toMatchObject({ ok: false });
  expect(await call('vocab.set_daily_new', { count: 20 })).toMatchObject({ ok: true });
  expect(await call('vocab.learn_word', { word: 'abandon', rating: 3 })).toMatchObject({ ok: true });
  expect(await call('vocab.set_memorized', { word: 'abandon', memorized: true })).toMatchObject({ ok: true, data: { memorized: true } });

  const note = await lib.createNote({ layer: 'knowledge', title: '待删笔记', markdown: '回收站测试', spaceId: space.id });
  expect(await call('notes.delete', { noteId: note.id, spaceId: space.id })).toMatchObject({ ok: true });
  const trash = await call('trash.list');
  expect(trash.ok).toBe(true);
  const item = (trash as { data: { items: { id: string; entityId: string; entityType: string }[] } }).data.items
    .find((entry) => entry.entityId === note.id && entry.entityType === 'note');
  expect(item).toBeTruthy();
  expect(await call('trash.restore', { id: item!.id })).toMatchObject({ ok: true, data: { restored: true } });
  expect(await lib.getNote(note.id)).toBeTruthy();

  const found = await call('search.global', { query: '待删笔记', types: ['note'] });
  expect(found.ok).toBe(true);
  expect(JSON.stringify(found)).toContain('待删笔记');

  const stats = await call('stats.summary');
  expect(stats.ok).toBe(true);
  expect((stats as { data?: unknown }).data).toMatchObject({ dailyGoal: expect.any(Number), dueCount: expect.any(Number) });

  const notifications = await call('notifications.list', { limit: 5 });
  expect(notifications.ok).toBe(true);
  expect((notifications as { data: { items: unknown[] } }).data.items).toEqual(expect.any(Array));
  expect(await call('notifications.mark_read')).toMatchObject({ ok: true });

  const point = await lib.createKnowledgePoint({ spaceId: space.id, name: '极限', description: 'ε-δ 定义' });
  const points = await call('knowledge.list_points', { spaceId: space.id });
  expect(JSON.stringify(points)).toContain('极限');
  expect(await call('knowledge.delete_point', { spaceId: space.id, pointId: point.id })).toMatchObject({ ok: true });
  expect(JSON.stringify(await call('knowledge.list_points', { spaceId: space.id }))).not.toContain('"极限"');

  expect(await call('settings.set_memory_enabled', { enabled: false })).toMatchObject({ ok: true, data: { memoryEnabled: false } });
  expect(lib.isMemoryEnabled()).toBe(false);
  expect(await call('settings.set_memory_enabled', { enabled: true })).toMatchObject({ ok: true, data: { memoryEnabled: true } });
});

it('lists and updates tasks and flashcards across courses without repeating a course query', async () => {
  const a = await lib.createSpace({ name: '高数', category: 'math' });
  const b = await lib.createSpace({ name: '线代', category: 'math' });
  const task = await lib.createStudyTask({ spaceId: a.id, title: '复习极限', sourceType: 'manual' });
  await lib.createStudyTask({ spaceId: b.id, title: '复习行列式', sourceType: 'manual' });
  await lib.createFlashcard({ spaceId: a.id, front: '极限', back: '定义' });
  await lib.createFlashcard({ spaceId: b.id, front: '行列式', back: '定义' });
  const call = (name: string, args: Record<string, unknown> = {}) =>
    lib.executeIceTool({ name, args }, { allowedSpaceIds: [a.id, b.id], ui: async () => ({ ok: true, approved: true }) });

  const tasks = await call('plan.list_tasks');
  expect(tasks.ok).toBe(true);
  expect((tasks as { data: { title: string; spaceId: string }[] }).data).toHaveLength(2);
  expect(await call('plan.update_task', { taskId: task.id, status: 'done' })).toMatchObject({
    ok: true, data: { title: '复习极限', status: 'done', spaceId: a.id }
  });
  expect(await call('plan.cancel_task', { taskId: task.id })).toMatchObject({ ok: true, data: { deleted: true } });

  const cards = await call('review.list_flashcards');
  expect(cards.ok).toBe(true);
  expect((cards as { data: unknown[] }).data).toHaveLength(2);
  expect(await call('review.get_due')).toMatchObject({ ok: true });

  const limited = lib.executeIceTool({ name: 'plan.list_tasks', args: {} }, { allowedSpaceIds: [b.id], ui: async () => ({ ok: true }) });
  expect((await limited as { data: { title: string }[] }).data.map((item) => item.title)).toEqual(['复习行列式']);
});

it('searches reading articles with bounded concurrency and keeps result order stable', async () => {
  const space = await lib.createSpace({ name: '高数', category: 'math' });
  await lib.importMarkdown('# 第一篇\n\n极限与连续', '第一篇', { spaceId: space.id });
  await lib.importMarkdown('# 第二篇\n\n连续函数性质', '第二篇', { spaceId: space.id });
  await lib.importMarkdown('# 第三篇\n\n无关内容', '第三篇', { spaceId: space.id });
  const summaries = (await lib.listArticles({ spaceId: space.id })).map((summary) => summary.title);
  const expected = summaries.filter((title) => title === '第一篇' || title === '第二篇');
  const call = (args: Record<string, unknown>) =>
    lib.executeIceTool({ name: 'library.search_articles', args }, { allowedSpaceIds: [space.id] });
  const all = await call({ query: '连续', spaceId: space.id });
  expect(all.ok).toBe(true);
  if (!all.ok) throw new Error(all.message);
  expect((all.data as { hits: { title: string }[] }).hits.map((hit) => hit.title)).toEqual(expected);
  const limited = await call({ query: '连续', spaceId: space.id, limit: 1 });
  expect(limited.ok).toBe(true);
  if (!limited.ok) throw new Error(limited.message);
  expect((limited.data as { hits: { title: string }[] }).hits.map((hit) => hit.title)).toEqual(expected.slice(0, 1));
});

it('accepts relative due dates from the user and treats a later successful write as recovered', async () => {
  const space = await lib.createSpace({ name: '高数', category: 'math' });
  const contextForSpace: lib.IcePageContext = {
    page: 'space', route: `#/spaces/${space.id}`, title: '高数', spaceId: space.id
  };
  model(
    message('', [native('plan__create_task', { title: '复习极限', dueDate: '明天' })]),
    message('已创建任务')
  );
  const out = await lib.runIceTurn({
    content: '帮我创建一个学习任务“复习极限”，明天截止',
    context: contextForSpace,
    allowedSpaceIds: [space.id]
  });
  expect(out.ok).toBe(true);
  expect(out.content).toContain('已创建任务');
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const expected = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;
  expect((await lib.listStudyTasks(space.id))[0]?.dueDate).toBe(expected);
  expect(String(requests[0].messages[0].content)).toContain('当前本地日期');

  requests.length = 0;
  model(
    message('', [native('plan__create_task', { title: '复习极限2', dueDate: '不是日期' })]),
    message('', [native('plan__create_task', { title: '复习极限2', dueDate: '2026-12-26' })]),
    message('已修正并创建')
  );
  const recovered = await lib.runIceTurn({
    content: '帮我创建一个学习任务“复习极限2”，2026-12-26 截止',
    context: contextForSpace,
    allowedSpaceIds: [space.id]
  });
  expect(recovered.ok).toBe(true);
  expect(recovered.content).toContain('已修正并创建');
  expect(await lib.listStudyTasks(space.id)).toHaveLength(2);
});

it('supports direct navigation to courses, exams, notifications/tasks, ice appearance, convert and privacy', async () => {
  const cases: Array<{
    name: string;
    args: Record<string, unknown>;
    target: string;
    receiptContext: lib.IcePageContext;
  }> = [
    { name: 'nav.open_courses', args: {}, target: 'courses', receiptContext: { page: 'courses', title: '课程', route: '#/spaces' } },
    { name: 'nav.open_exams', args: {}, target: 'exams', receiptContext: { page: 'exam', title: '备考', route: '#/exam' } },
    { name: 'nav.open_notifications', args: { tab: 'tasks' }, target: 'notifications', receiptContext: { page: 'ice', title: '消息提醒', route: '#/notifications?tab=tasks', tab: 'tasks' } },
    { name: 'nav.open_ice_appearance', args: {}, target: 'ice_appearance', receiptContext: { page: 'ice', title: 'Ice 形象', route: '#/ice-appearance' } },
    { name: 'nav.open_convert', args: {}, target: 'convert', receiptContext: { page: 'import', title: '文档转换', route: '#/convert' } },
    { name: 'nav.open_privacy', args: {}, target: 'privacy', receiptContext: { page: 'settings', title: '隐私说明', route: '#/privacy' } }
  ];

  for (const item of cases) {
    expect(capability(item.name)).toBeTruthy();
    const effects: lib.IceUiEffect[] = [];
    const res = await lib.executeIceTool(
      { name: item.name, args: item.args },
      {
        ui: async (effect) => {
          effects.push(effect);
          return { ok: true, visible: true, context: item.receiptContext };
        }
      }
    );
    expect(res.ok, item.name).toBe(true);
    expect(effects).toEqual([
      expect.objectContaining({ type: 'navigate', target: item.target, params: item.args, waitFor: 'route_ready' })
    ]);
  }

  expect(
    await lib.executeIceTool({ name: 'nav.open_notifications', args: { tab: 'invalid' } })
  ).toMatchObject({ ok: false, code: 'invalid_input' });
});

it('improves auto-enable and search recall for natural browser, reminder, document and UI requests', () => {
  expect(autoEnableCapabilityNames('查一下 TypeScript 官网的泛型说明')).toContain('browser.navigate');
  expect(autoEnableCapabilityNames('去 GitHub 看看 Vite 6 更新了什么')).toContain('browser.navigate');
  expect(autoEnableCapabilityNames('明天上午 9 点提醒我复习英语单词')).toContain('background.schedule');
  expect(autoEnableCapabilityNames('帮我切换深色模式')).toContain('ui.click');
  expect(autoEnableCapabilityNames('把左边栏收起来')).toContain('ui.click');
  expect(autoEnableCapabilityNames('生成一份网页版模拟试卷')).toContain('files.write');
  expect(autoEnableCapabilityNames('打开消息提醒里的任务页')).toEqual(
    expect.arrayContaining(['notifications.list', 'nav.open_notifications'])
  );

  const top3 = (query: string) => searchIceCapabilities(query).slice(0, 3).map((cap) => cap.name);
  expect(top3('查一下 TypeScript 官网的泛型说明')).toContain('browser.navigate');
  expect(top3('去 GitHub 看看 Vite 6 更新了什么')).toContain('browser.navigate');
  expect(top3('用内置浏览器打开 B 站看线性代数视频')).toEqual(
    expect.arrayContaining(['browser.navigate', 'library.open_in_browser'])
  );
  expect(top3('帮我生成一份高数复习提纲 HTML')).toContain('files.write');
  expect(top3('整理成 Markdown 笔记保存到工作区')).toContain('files.write');
  expect(top3('生成一份网页版模拟试卷')).toContain('files.write');
  expect(top3('帮我切换深色模式')).toContain('ui.click');
  expect(top3('把左边栏收起来')).toContain('ui.click');
  expect(top3('明天上午 9 点提醒我复习英语单词')).toContain('background.schedule');
  expect(top3('打开消息提醒里的任务页')).toContain('nav.open_notifications');
  expect(autoEnableCapabilityNames('打开设置里的 AI Token 预算')).toContain('nav.open_settings_section');
  expect(autoEnableCapabilityNames('去检查应用更新')).toContain('nav.open_settings_section');
});

it('filters page controls on demand via ice.current_context while keeping no-arg snapshots intact', async () => {
  const richContext: lib.IcePageContext = {
    page: 'settings',
    title: '系统设置',
    route: '#/settings?tab=appearance',
    controls: [
      { target: 'ctl1', label: '浅色', role: 'button', state: '已按下' },
      { target: 'ctl2', label: '深色模式', role: 'button', hint: '切换外观配色' },
      { target: 'ctl3', label: '桌宠大小', role: 'slider', state: '当前值：100（范围 50–200）' },
      { target: 'ctl4', label: '收起侧边栏', role: 'button' }
    ],
    availablePageActions: ['ctl1', 'ctl2', 'ctl3', 'ctl4']
  };

  const full = await lib.executeIceTool({ name: 'ice.current_context', args: {} }, { context: richContext });
  expect(full.ok).toBe(true);
  if (!full.ok) throw new Error(full.message);
  expect((full.data as lib.IcePageContext).controls).toHaveLength(4);

  const byQuery = await lib.executeIceTool(
    { name: 'ice.current_context', args: { query: '深色' } },
    { context: richContext }
  );
  expect(byQuery.ok).toBe(true);
  if (!byQuery.ok) throw new Error(byQuery.message);
  expect(byQuery.data).toMatchObject({
    totalControls: 4,
    matchedControls: 1,
    controlsFiltered: true,
    controls: [expect.objectContaining({ target: 'ctl2', label: '深色模式' })]
  });

  const byRole = await lib.executeIceTool(
    { name: 'ice.current_context', args: { role: 'slider' } },
    { context: richContext }
  );
  expect(byRole.ok).toBe(true);
  if (!byRole.ok) throw new Error(byRole.message);
  expect(byRole.data).toMatchObject({
    matchedControls: 1,
    controls: [expect.objectContaining({ target: 'ctl3', role: 'slider' })]
  });

  const limited = await lib.executeIceTool(
    { name: 'ice.current_context', args: { role: 'button', limit: 2 } },
    { context: richContext }
  );
  expect(limited.ok).toBe(true);
  if (!limited.ok) throw new Error(limited.message);
  expect((limited.data as { controls?: unknown[]; matchedControls?: number }).controls).toHaveLength(2);
  expect((limited.data as { matchedControls?: number }).matchedControls).toBe(3);
});
