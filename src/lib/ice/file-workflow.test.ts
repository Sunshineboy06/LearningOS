import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as lib from '../index';
import { db } from '../db';

const settings = { baseUrl: 'http://127.0.0.1:5530/v1', apiKey: 'sk-test-only', model: 'mock' };
const context: lib.IcePageContext = { page: 'ice', title: 'Ice', route: '#/ice' };
const native = (id: string, name: string, args: unknown) => ({
  id,
  type: 'function',
  function: { name, arguments: JSON.stringify(args) }
});
const reply = (content: string, calls?: unknown[]) => Response.json({
  choices: [{ message: { content, tool_calls: calls }, finish_reason: calls ? 'tool_calls' : 'stop' }],
  usage: { prompt_tokens: 20, completion_tokens: 8 }
});

beforeEach(async () => {
  localStorage.clear();
  await Promise.all([db.metadata.clear(), db.chatSessions.clear(), db.chatMessages.clear()]);
  lib.setAiSettings(settings);
  lib.setIcePageContext(context);
});

afterEach(() => {
  lib.setIceFileBackend();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  lib.setIcePageContext(context);
});

it('lets Ice list/read uploads and generate a file after user approval', async () => {
  const upload = await lib.importIceWorkspaceFile(new File(
    ['课堂笔记：极限的定义。\n核心要点：函数值趋近于 L。'],
    '课堂笔记.md',
    { type: 'text/markdown' }
  ));
  let grantId = '';
  let createContent = '';
  const requests: Array<{ messages: Array<{ role: string; content: string }> }> = [];
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    const body = JSON.parse(String(init?.body)) as { messages: Array<{ role: string; content: string }> };
    requests.push(body);
    const last = body.messages.at(-1);
    if (last?.role === 'tool') {
      const result = JSON.parse(last.content) as { ok: boolean; data: Record<string, unknown> };
      if (result.ok && Array.isArray(result.data.files)) {
        return reply('', [native('read-1', 'files__read', { path: upload.path })]);
      }
      if (result.ok && typeof result.data.content === 'string' && !grantId) {
        return reply('', [native('perm-1', 'files__request_permission', {
          operation: 'create',
          path: '复习总结.md',
          purpose: '整理上传的课堂笔记',
          preview: '# 复习总结\n\n极限的定义。',
          scope: 'once',
          content: '# 复习总结\n\n极限的定义。'
        })]);
      }
      if (result.ok && typeof result.data.grantId === 'string') {
        grantId = result.data.grantId;
        createContent = '# 复习总结\n\n极限的定义。';
        return reply('', [native('create-1', 'files__create', {
          grantId,
          path: '复习总结.md',
          content: createContent
        })]);
      }
      if (result.ok && typeof result.data.path === 'string') {
        return reply('已生成复习总结.md，内容来自你上传的课堂笔记。');
      }
    }
    return reply('', [native('list-1', 'files__list', {})]);
  }));

  const approvals: string[] = [];
  const out = await lib.runIceTurn({
    content: '读取我上传的课堂笔记，并生成复习总结.md',
    context,
    sessionId: 'file-flow-session',
    ui: async (effect) => {
      approvals.push(effect.target ?? '');
      return { ok: true, approved: true, scope: 'once' };
    }
  });
  expect(out.ok).toBe(true);
  expect(out.content).toContain('已生成');
  expect(approvals).toEqual(['files.request_permission']);
  expect(out.steps.map((step) => `${step.name}:${step.status}`)).toEqual([
    'files.list:done',
    'files.read:done',
    'files.request_permission:done',
    'files.create:done'
  ]);
  expect(requests[0].messages[0].content).toContain('files.list');
  expect(requests[0].messages[0].content).toContain('files.request_permission');
  expect(requests[0].messages[0].content).toContain('deps.install');
  expect(grantId).toBeTruthy();
  expect(await lib.readIceWorkspaceFile('复习总结.md')).toBe(createContent);
  expect(out.metrics).toMatchObject({ requests: 5, toolCalls: 4, inputTokens: 100, outputTokens: 40 });
  expect(out.metrics.firstOutputMs).toBeGreaterThanOrEqual(0);
});