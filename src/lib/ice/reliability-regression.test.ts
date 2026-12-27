import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as lib from '../index';
import { db } from '../db';
import { findTrailingRepetition } from './turn';

const settings = { baseUrl: 'http://127.0.0.1:5549/v1', apiKey: 'sk-test-only', model: 'mock' };
const context: lib.IcePageContext = { page: 'reading', title: '阅读', route: '#/reading?tab=shelf' };
const message = (content: string, calls?: unknown[]) => Response.json({
  choices: [{ message: { content, tool_calls: calls }, finish_reason: calls ? 'tool_calls' : 'stop' }],
  usage: { prompt_tokens: 10, completion_tokens: 5 }
});
const native = (id: string, name: string, args: unknown) => ({
  id,
  type: 'function',
  function: { name, arguments: JSON.stringify(args) }
});

function sseResponse(deltas: string[], finishReason = 'stop'): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const delta of deltas) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: delta } }] })}\n\n`));
      }
      controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: finishReason }] })}\n\n`));
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    }
  });
  return new Response(stream, { headers: { 'content-type': 'text/event-stream' } });
}

function replayVisibleStream(events: lib.IceStreamEvent[]): string {
  let text = '';
  for (const event of events) {
    if (event.type === 'delta') text += event.delta;
    else if (event.type === 'replace') text = event.text;
  }
  return text;
}

const requests: Record<string, any>[] = [];

function mockReplies(...replies: Response[]) {
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    requests.push(JSON.parse(String(init.body)));
    return replies.shift() ?? message('结束');
  }));
}

beforeEach(async () => {
  requests.length = 0;
  localStorage.clear();
  await Promise.all(db.tables.map((table) => table.clear()));
  lib.setAiSettings(settings);
  lib.setIcePageContext(context);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  lib.setIcePageContext(context);
});

it('never leaks host-blocked PDF format guidance into user-visible error replies', async () => {
  const ui = vi.fn(async (effect: lib.IceUiEffect) => {
    if (effect.target === 'document.format') {
      return { ok: true, approved: true, scope: 'once' as const, choice: 'pdf' };
    }
    return { ok: true, approved: true, scope: 'session' as const };
  });
  mockReplies(
    message('', [
      native('c1', 'files__write', { path: '讲义.md', content: '# 讲义' }),
      native('c2', 'files__export_pdf', { markdown: '# 讲义', title: '讲义', outputPath: '讲义.pdf' })
    ]),
    message('PDF 导出失败，当前浏览器环境不支持直接生成 PDF。')
  );
  const out = await lib.runIceTurn({
    content: '帮我生成第四次课程测试讲义',
    context,
    sessionId: 'pdf-leak-check',
    ui
  });
  expect(out.ok).toBe(false);
  expect(out.content).not.toContain('本轮只交付 PDF');
  expect(out.content).not.toContain('不要另存 .md 或 .html 源稿');
  expect(out.error?.message).not.toContain('本轮只交付 PDF');
});

it('does not duplicate streamed progress text when DSML tool markup arrives in a later chunk', async () => {
  const page = { ...context, availablePageActions: ['ctl238'] };
  const ui = vi.fn(async (_effect: lib.IceUiEffect) => ({ ok: true, visible: true, context: page }));
  const note = '我现在开始：先查看工作区里是否有上一轮留下的讲义草稿，以免重复生成。';
  const dsml = '<｜DSML｜calls><｜DSML｜invoke name="ui.click"><｜DSML｜parameter name="target" string="true">ctl238</｜DSML｜parameter></｜DSML｜invoke></｜DSML｜calls>';
  mockReplies(
    sseResponse([note, '\n', dsml]),
    sseResponse(['已经核对完毕。'])
  );
  const events: lib.IceStreamEvent[] = [];
  const out = await lib.runIceTurn({
    content: '继续补全',
    context: page,
    ui,
    onEvent: (event) => events.push(event)
  });
  expect(out.ok).toBe(true);
  const streamed = replayVisibleStream(events);
  expect(streamed.split(note).length - 1).toBe(1);
  expect(out.content.split(note).length - 1).toBe(1);
  expect(streamed).not.toContain('DSML');
  expect(out.steps).toHaveLength(1);
});

it('stops a loop of unknown or validation-failing tool calls instead of running endlessly', async () => {
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    const body = JSON.parse(String(init.body));
    requests.push(body);
    if (body.tools) {
      return message('我查一下书架接口。', [native(`u${requests.length}`, 'bookshelf__list_folders', {})]);
    }
    return message('书架目录查询失败，已停止重试。');
  }));
  const out = await lib.runIceTurn({ content: '帮我查书架文件夹', context });
  expect(out.ok).toBe(true);
  expect(requests.length).toBeLessThanOrEqual(4);
  expect(requests.at(-1)?.tools).toBeUndefined();
  expect(out.content).toContain('书架目录查询失败');
  expect(out.content.split('我查一下书架接口。').length - 1).toBe(1);
});

it('stops consecutive failing tool rounds even when the model varies invalid arguments each round', async () => {
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    const body = JSON.parse(String(init.body));
    requests.push(body);
    if (body.tools) {
      return message(`尝试第 ${requests.length} 次更新。`, [
        native(`v${requests.length}`, 'courses__update', { unknownField: `v${requests.length}` })
      ]);
    }
    return message('参数连续校验失败，已如实停止。');
  }));
  const out = await lib.runIceTurn({ content: '更新课程信息', context });
  expect(out.ok).toBe(false);
  expect(requests).toHaveLength(4);
  expect(requests.at(-1)?.tools).toBeUndefined();
});

it('detects trailing line and phrase repetition without triggering on normal study text', () => {
  const repeatedLines = Array.from({ length: 7 }, () => '我查一下这门课下的笔记。').join('\n\n');
  const hit1 = findTrailingRepetition(repeatedLines);
  expect(hit1).not.toBeNull();
  expect(hit1?.truncated).toBe('我查一下这门课下的笔记。');

  const repeatedInline = '我导入解析到“数学分析III”课程。'.repeat(46);
  const hit2 = findTrailingRepetition(repeatedInline);
  expect(hit2).not.toBeNull();
  expect(hit2?.truncated).toBe('我导入解析到“数学分析III”课程。');

  const normalMath = [
    '## 一、重积分',
    '| 题目 | 答案 |',
    '| --- | --- |',
    '| 1 | 20/3 |',
    '| 2 | 2πR^5/5 |',
    '| 3 | ln 10 |',
    '| 4 | -πa^3 |'
  ].join('\n');
  expect(findTrailingRepetition(normalMath)).toBeNull();
});

it('aborts runaway streaming repetition automatically and keeps cleaned output', async () => {
  const chunks = Array.from({ length: 12 }, () => '我查一下这门课下的笔记。\n\n');
  mockReplies(sseResponse(chunks));
  const events: lib.IceStreamEvent[] = [];
  const out = await lib.runIceTurn({
    content: '检查这门课下的笔记',
    context,
    onEvent: (event) => events.push(event)
  });
  expect(out.ok).toBe(false);
  expect(out.error?.code).toBe('execution_failed');
  expect(out.error?.message).toContain('重复输出');
  const visible = replayVisibleStream(events);
  expect(visible.split('我查一下这门课下的笔记。').length - 1).toBe(1);
  expect(out.content.split('我查一下这门课下的笔记。').length - 1).toBe(1);
});

it('does not treat an honest failure/unconfirmed status report as a fake write claim', async () => {
  mockReplies(
    message('读取接口返回查询失败，导入没有真正落库，我也无法确认它已显示，我不会把「已导入」当作确认过的事实。')
  );
  const out = await lib.runIceTurn({ content: '帮我确认刚才导入好了吗', context });
  expect(out.ok).toBe(true);
  expect(requests).toHaveLength(1);
});

it('supports creating, listing and moving articles into reading shelf folders', async () => {
  const created = await lib.executeIceTool({ name: 'library.create_folder', args: { name: '数学分析资料' } });
  expect(created.ok).toBe(true);
  const folderId = (created as { data: { id: string } }).data.id;

  // Idempotent duplicate creation returns the existing folder instead of an error.
  const again = await lib.executeIceTool({ name: 'library.create_folder', args: { name: '数学分析资料' } });
  expect(again).toMatchObject({ ok: true, data: { id: folderId, existed: true } });

  const saved = await lib.executeIceTool({
    name: 'library.save_markdown',
    args: { title: '第四次测试解析', markdown: '# 解析\n\n答案：20/3' }
  });
  expect(saved.ok).toBe(true);
  const articleId = (saved as { data: { id: string } }).data.id;

  const moved = await lib.executeIceTool({
    name: 'library.move_to_folder',
    args: { articleId, folderName: '数学分析资料' }
  });
  expect(moved).toMatchObject({ ok: true, data: { articleId, folderId, folderName: '数学分析资料' } });

  const article = await lib.getArticle(articleId);
  expect(article?.spaceId).toBeUndefined();
  expect(article?.sourceType).toBe('article');
  expect(lib.classifyShelfArticle(article!)).toBe('other');
  expect(lib.customFolderForArticle(article!, lib.readShelfFolderState())?.id).toBe(folderId);

  const folders = await lib.executeIceTool({ name: 'library.list_folders', args: {} });
  expect(folders.ok).toBe(true);
  expect((folders as { data: { custom: Array<{ id: string; count: number }> } }).data.custom).toContainEqual(
    expect.objectContaining({ id: folderId, count: 1 })
  );

  // Direct save with folderName creates the folder if needed and files the article there.
  const direct = await lib.executeIceTool({
    name: 'library.save_markdown',
    args: { title: '速通讲义', markdown: '# 速通', folderName: '期末冲刺' }
  });
  expect(direct).toMatchObject({ ok: true, data: { folderName: '期末冲刺' } });
  const directId = (direct as { data: { id: string } }).data.id;
  const directArticle = await lib.getArticle(directId);
  expect(lib.customFolderForArticle(directArticle!, lib.readShelfFolderState())?.name).toBe('期末冲刺');
});

it('does not instruct the model to call blocked files.write after a PDF-only tool truncation', async () => {
  const truncated = [
    { choices: [{ delta: { tool_calls: [{ index: 0, id: 'p1', function: { name: 'files__export_pdf', arguments: '{"title":"讲义","markdown":"很长的内容' } }] }, finish_reason: null }] },
    { choices: [{ delta: {}, finish_reason: 'length' }] }
  ];
  const sse = truncated.map(c => 'data: ' + JSON.stringify(c) + '\n\n').join('') + 'data: [DONE]\n\n';
  mockReplies(
    new Response(sse, { headers: { 'content-type': 'text/event-stream' } }),
    message('已精简排版说明并重新准备 PDF 内容。')
  );
  const out = await lib.runIceTurn({ content: '帮我生成一份完整讲义的 PDF', context });
  expect(out.ok).toBe(true);
  expect(requests).toHaveLength(2);
  const recoveryMsg = JSON.stringify(requests[1].messages);
  expect(recoveryMsg).toContain('files.export_pdf');
  expect(recoveryMsg).toContain('不要调用 files.write');
});
