import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as lib from '../index';
import { db } from '../db';

const settings = { baseUrl: 'http://127.0.0.1:5531/v1', apiKey: 'sk-test-only', model: 'mock' };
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

beforeEach(async () => {
  requests.length = 0;
  localStorage.clear();
  await Promise.all([
    db.metadata.clear(), db.chatSessions.clear(), db.chatMessages.clear(),
    db.spaces.clear(), db.knowledgeNotes.clear(), db.flashcards.clear(), db.englishCoachSessions.clear()
  ]);
  lib.setAiSettings(settings);
  lib.setIcePageContext(context);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); lib.setIcePageContext(context); });

it('loads a compact default tool set for ice mode and keeps system prompt guidance', async () => {
  model(message('好的'));
  const out = await lib.runIceTurn({ content: '你好', context });
  expect(out.ok).toBe(true);
  const tools = requests[0].tools as { function: { name: string } }[];
  expect(tools.length).toBeLessThanOrEqual(20);
  const names = tools.map(t => t.function.name);
  for (const name of ['ice__search_capabilities', 'library__search_articles', 'notes__search', 'files__read']) {
    expect(names).toContain(name);
  }
  expect(names).not.toContain('english__handoff_to_coach');
  expect(names).not.toContain('review__create_flashcard');
  expect(names).not.toContain('library__search_books');
  expect(names).not.toContain('deps__install');
  const system = String(requests[0].messages[0].content);
  expect(system).toContain('ice.search_capabilities');
  expect(system).toContain('按关键词');
  expect(system).not.toContain('互不依赖的只读调用可并行');
  expect(system).not.toContain('page.controls');
  expect(system).toContain('工具使用');
  expect(system).toContain('不要调用工具');
  expect(system).toContain('过程反馈');
});

it('preloads matching capability groups from the user input so no discovery round is needed', async () => {
  const space = await lib.createSpace({ name: '高数', category: 'math' });
  model(
    message('', [native('review__create_flashcard', { spaceId: space.id, front: '极限定义', back: 'ε-δ 语言' })]),
    message('已创建闪卡。')
  );
  const out = await lib.runIceTurn({
    content: '帮我建一张闪卡，正面极限定义，反面 ε-δ 语言',
    context: { ...context, page: 'space', spaceId: space.id },
    allowedSpaceIds: [space.id]
  });
  expect(out.ok).toBe(true);
  const names = (requests[0].tools as { function: { name: string } }[]).map(t => t.function.name);
  expect(names).toContain('review__create_flashcard');
  expect(names).not.toContain('exam__create_questions');
  const system = String(requests[0].messages[0].content);
  expect(system).toContain('review.create_flashcard');
  expect(requests).toHaveLength(2);
});

it('preloads tools for common intents and carries them across follow-up turns', async () => {
  const cases: Array<{
    content: string;
    history?: Array<{ role: 'user' | 'assistant'; content: string }>;
    expect: string[];
    absent?: string[];
  }> = [
    { content: '打开今天的复习', expect: ['nav__open_review', 'review__create_flashcard'] },
    { content: '帮我查一下单词 abandon', expect: ['dictionary__lookup'] },
    { content: '把这道题保存到错题本', expect: ['study__save', 'wrongs__add'] },
    { content: '帮我生成一份 Markdown 讲义', expect: ['files__write', 'library__save_markdown'], absent: ['files__export_pdf'] },
    { content: '帮我生成一份 PDF 讲义', expect: ['files__export_pdf', 'library__save_markdown'], absent: ['files__write'] },
    {
      content: '再建一张',
      history: [{ role: 'user', content: '帮我建一张闪卡' }, { role: 'assistant', content: '好的' }],
      expect: ['review__create_flashcard']
    },
    {
      content: '用两句话解释极限的 ε-δ 定义',
      expect: [],
      absent: ['review__create_flashcard', 'files__write', 'wrongs__add', 'dictionary__lookup']
    }
  ];
  for (const item of cases) {
    requests.length = 0;
    model(message('好的'));
    const out = await lib.runIceTurn({
      content: item.content,
      context,
      ...(item.history ? { history: item.history } : {})
    });
    expect(out.ok).toBe(true);
    const names = (requests[0].tools as { function: { name: string } }[]).map(t => t.function.name);
    for (const name of item.expect) expect(names).toContain(name);
    for (const name of item.absent ?? []) expect(names).not.toContain(name);
  }
});

it('keeps all 12 coach tools in coach mode', async () => {
  const detail = await lib.createEnglishCoachSession({ title: '英语练习', mode: 'listening' });
  model(message('好的'));
  await lib.runIceTurn({ mode: 'coach', content: '继续学习', sessionId: detail.session.id });
  const tools = requests[0].tools as { function: { name: string } }[];
  expect(tools).toHaveLength(12);
  expect(tools.every(t => t.function.name.startsWith('coach__'))).toBe(true);
});

it('enables tools found by ice.search_capabilities in the same turn and keeps results compact', async () => {
  const space = await lib.createSpace({ name: '高数', category: 'math' });
  model(
    message('', [native('ice__search_capabilities', { query: '闪卡' })]),
    message('', [native('review__create_flashcard', { spaceId: space.id, front: '极限定义', back: 'ε-δ 语言' })]),
    message('已创建闪卡。')
  );
  const out = await lib.runIceTurn({ content: '帮我建一张闪卡', context, allowedSpaceIds: [space.id] });
  expect(out.ok).toBe(true);
  expect(out.steps.map(s => s.name)).toContain('review.create_flashcard');
  expect(out.steps.at(-1)?.result?.ok).toBe(true);
  const secondTools = (requests[1].tools as { function: { name: string } }[]).map(t => t.function.name);
  expect(secondTools).toContain('review__create_flashcard');
  const toolMessage = (requests[1].messages as { role: string; content: string }[]).find(m => m.role === 'tool');
  const result = JSON.parse(toolMessage!.content) as { ok: boolean; data: Record<string, unknown>[] };
  expect(result.ok).toBe(true);
  expect(result.data.some(item => item.name === 'review.create_flashcard')).toBe(true);
  for (const item of result.data) {
    expect(Object.keys(item).sort()).toEqual(['description', 'inputSchema', 'name', 'readOnly', 'title']);
    expect(item).not.toHaveProperty('group');
    expect(item).not.toHaveProperty('effects');
    expect(item).not.toHaveProperty('returns');
  }
});

it('accepts search aliases and an omitted query instead of failing validation', async () => {
  const aliased = await lib.executeIceTool({ name: 'ice.search_capabilities', args: { keywords: ['闪卡'], limit: 3 } });
  expect(aliased.ok).toBe(true);
  if (!aliased.ok) throw new Error(aliased.message);
  expect((aliased.data as { name: string }[]).map(c => c.name)).toContain('review.create_flashcard');

  model(
    message('', [native('ice__search_capabilities', {})]),
    message('已找到相关能力。')
  );
  const out = await lib.runIceTurn({ content: '把这道题保存到错题本', context });
  expect(out.ok).toBe(true);
  const step = out.steps.find(s => s.name === 'ice.search_capabilities');
  const result = step?.result;
  expect(result?.ok).toBe(true);
  if (!result || !result.ok) throw new Error(result?.ok === false ? result.message : 'search did not run');
  const names = (result.data as { name: string }[]).map(c => c.name);
  expect(names.some(name => name.startsWith('wrongs.'))).toBe(true);
});

it('lists only compact names and titles without loading all tools', async () => {
  const listed = await lib.executeIceTool({ name: 'ice.list_capabilities', args: {} });
  expect(listed.ok).toBe(true);
  if (!listed.ok) throw new Error(listed.message);
  const data = listed.data as Record<string, unknown>[];
  expect(data.length).toBe(lib.listIceCapabilities().length);
  for (const item of data) {
    expect(Object.keys(item).sort()).toEqual(['name', 'title']);
  }
  model(message('', [native('ice__list_capabilities', {})]), message('已列出'));
  const out = await lib.runIceTurn({ content: '有哪些能力', context });
  expect(out.ok).toBe(true);
  const before = (requests[0].tools as unknown[]).length;
  expect((requests[1].tools as unknown[]).length).toBe(before);
  const names = (requests[1].tools as { function: { name: string } }[]).map(t => t.function.name);
  expect(names).not.toContain('review__create_flashcard');
});

it('serializes only enabled tools in the compatibility fallback system prompt', async () => {
  model(Response.json({ error: { message: 'unsupported tools' } }, { status: 400 }), message('已处理'));
  const out = await lib.runIceTurn({ content: '你好', context });
  expect(out.ok).toBe(true);
  expect(requests[1].tools).toBeUndefined();
  const system = String(requests[1].messages[0].content);
  expect(system).toContain('使用兼容 JSON 工具调用');
  expect(system).toContain('ice__current_context');
  expect(system).toContain('library__search_articles');
  expect(system).not.toContain('deps__install');
  expect(system).not.toContain('files__request_permission');
  const fullSize = JSON.stringify(lib.getIceToolSchemas('ice')).length;
  const serialized = system.slice(system.lastIndexOf('可用接口：') + '可用接口：'.length);
  expect(serialized.length).toBeLessThan(fullSize / 3);

  requests.length = 0;
  model(Response.json({ error: { message: 'unsupported tools' } }, { status: 400 }), message('已处理'));
  const enabled = await lib.runIceTurn({ content: '帮我安装 npm 依赖', context });
  expect(enabled.ok).toBe(true);
  const enabledSystem = String(requests[1].messages[0].content);
  expect(enabledSystem).toContain('deps__install');
  expect(enabledSystem).not.toContain('files__request_permission');
});

it('compresses successful write arguments in later request history while preserving small fields and results', async () => {
  const space = await lib.createSpace({ name: '线代', category: 'math' });
  const markdown = '长正文'.repeat(2000);
  model(
    message('', [native('notes__create', { spaceId: space.id, title: '长笔记', markdown })]),
    message('已保存。')
  );
  const out = await lib.runIceTurn({ content: '保存成长笔记', context, allowedSpaceIds: [space.id] });
  expect(out.ok).toBe(true);
  expect(await lib.listNotes({ spaceId: space.id })).toHaveLength(1);
  const history = requests[1].messages as { role: string; content: string; tool_calls?: { id: string; function: { name: string; arguments: string } }[] }[];
  const assistant = history.find(m => m.role === 'assistant' && m.tool_calls?.length);
  const args = JSON.parse(assistant!.tool_calls![0].function.arguments) as Record<string, unknown>;
  expect(args.spaceId).toBe(space.id);
  expect(args.title).toBe('长笔记');
  expect(String(args.markdown)).toContain('已成功写入');
  expect(String(args.markdown)).toContain(String(markdown.length));
  expect(String(args.markdown).length).toBeLessThan(200);
  expect(JSON.stringify(history)).not.toContain(markdown);
  const tool = history.find(m => m.role === 'tool');
  expect(tool).toBeTruthy();
  expect(JSON.parse(tool!.content)).toMatchObject({ ok: true });
});

it('A-01: strips heavy page controls and visibleItems from default turn payload while keeping them via ice.current_context', async () => {
  const heavyControls = Array.from({ length: 120 }, (_, i) => ({
    target: `ctl${i}`,
    label: `按钮 ${i}`,
    role: 'button'
  }));
  const heavyContext: lib.IcePageContext = {
    page: 'reader',
    title: '沉浸阅读',
    route: '#/read/article-1',
    articleId: 'article-1',
    articleTitle: '高等数学讲义',
    pageNumber: 3,
    pageCount: 24,
    controls: heavyControls,
    availablePageActions: heavyControls.map(c => c.target),
    visibleItems: ['条目 A', '条目 B']
  };
  model(
    message('', [native('ice__current_context', {})]),
    message('已获取页面控件。')
  );
  const out = await lib.runIceTurn({ content: '帮我点一下页面里的按钮', context: heavyContext });
  expect(out.ok).toBe(true);
  // First request must only send compact summary without the 120 controls / visibleItems arrays.
  const firstUser = JSON.parse(String(requests[0].messages.at(-1).content)) as { page: Record<string, unknown> };
  expect(firstUser.page).toMatchObject({
    page: 'reader',
    route: '#/read/article-1',
    articleId: 'article-1',
    articleTitle: '高等数学讲义',
    pageNumber: 3,
    pageCount: 24
  });
  expect(firstUser.page).not.toHaveProperty('controls');
  expect(firstUser.page).not.toHaveProperty('availablePageActions');
  expect(firstUser.page).not.toHaveProperty('visibleItems');
  // Calling ice.current_context on demand must still return full controls for UI operations.
  const toolMsg = (requests[1].messages as { role: string; content: string }[]).find(m => m.role === 'tool');
  expect(toolMsg).toBeTruthy();
  const ctxRes = JSON.parse(toolMsg!.content) as { ok: boolean; data: lib.IcePageContext };
  expect(ctxRes.ok).toBe(true);
  expect(ctxRes.data.controls).toHaveLength(120);
  expect(ctxRes.data.availablePageActions).toHaveLength(120);
});