import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as lib from '../index';

const settings = { baseUrl: 'http://127.0.0.1:5529/v1', apiKey: 'sk-test-only', model: 'mock' };
const context: lib.IcePageContext = { page: 'today', title: '今天', route: '#/today' };
const reply = (content: string) => Response.json({ choices: [{ message: { content }, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 3 } });
const requests: Record<string, any>[] = [];

function mockReply() {
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    requests.push(JSON.parse(init.body));
    return reply('已按文档技能生成。');
  }));
}

beforeEach(() => {
  requests.length = 0;
  localStorage.clear();
  lib.setAiSettings(settings);
  mockReply();
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); lib.setIcePageContext(context); });

it('injects the matched document skill, default HTML rules and skill tools into an Ice document turn', async () => {
  const out = await lib.runIceTurn({ content: '帮我生成一份完整讲义', context });
  expect(out.ok).toBe(true);
  const system = String(requests[0].messages[0].content);
  expect(system).toContain('【文档技能】讲义 / 学习资料');
  expect(system).toContain('输出格式：受控 HTML（.html）');
  expect(system).toContain('lo-doc');
  expect(system).toContain('内容骨架');
  expect(system).not.toContain('格式、结构、版式完全自由');
  const toolNames = (requests[0].tools ?? []).map((tool: any) => tool.function.name);
  expect(toolNames).toContain('ice__list_skills');
  expect(toolNames).toContain('ice__read_skill');
});

it('switches to Markdown rules when the user asks for Markdown and keeps document mode on 继续补全', async () => {
  await lib.runIceTurn({ content: '用 Markdown 写一份可以继续编辑的讲义', context });
  expect(String(requests[0].messages[0].content)).toContain('输出格式：Markdown（.md）');

  requests.length = 0;
  await lib.runIceTurn({
    content: '继续补全',
    context,
    history: [{ role: 'user', content: '帮我生成一份复习提纲' }, { role: 'assistant', content: '已写入前两章。' }]
  });
  const system = String(requests[0].messages[0].content);
  expect(system).toContain('【文档技能】复习提纲 / 考点清单');
  expect(system).toContain('内容骨架');
});

it('keeps ordinary Q&A turns free of document skill instructions', async () => {
  await lib.runIceTurn({ content: '极坐标面积元为什么有 r？', context });
  const system = String(requests[0].messages[0].content);
  expect(system).not.toContain('【文档技能】');
});

it('delivers only the explicitly requested HTML format and hides PDF export', async () => {
  const ui = vi.fn(async (_effect: unknown) => ({ ok: true, approved: true, scope: 'once' as const }));
  const out = await lib.runIceTurn({ content: '用 HTML 生成一份完整讲义', context, ui });
  expect(out.ok).toBe(true);
  expect(ui).not.toHaveBeenCalled();
  const system = String(requests[0].messages[0].content);
  expect(system).toContain('输出格式：受控 HTML（.html）');
  expect(system).toContain('只交付');
  const toolNames = (requests[0].tools ?? []).map((tool: any) => tool.function.name);
  expect(toolNames).toContain('files__write');
  expect(toolNames).not.toContain('files__export_pdf');
});

it('delivers only PDF when the user explicitly asks for PDF', async () => {
  const out = await lib.runIceTurn({ content: '帮我生成一份完整讲义的 PDF', context });
  expect(out.ok).toBe(true);
  const system = String(requests[0].messages[0].content);
  expect(system).toContain('输出格式：PDF（.pdf）');
  expect(system).toContain('files.export_pdf');
  expect(system).not.toContain('输出格式：受控 HTML');
  expect(system).not.toContain('lo-doc');
  const toolNames = (requests[0].tools ?? []).map((tool: any) => tool.function.name);
  expect(toolNames).toContain('files__export_pdf');
  expect(toolNames).not.toContain('files__write');
});

it('asks the user to confirm the format when unspecified and uses the chosen format', async () => {
  const ui = vi.fn(async (_effect: unknown) => ({ ok: true, approved: true, scope: 'once' as const, choice: 'markdown' }));
  const out = await lib.runIceTurn({ content: '帮我生成一份完整讲义', context, ui });
  expect(out.ok).toBe(true);
  expect(ui).toHaveBeenCalledTimes(1);
  const effect = ui.mock.calls[0][0] as { type?: string; target?: string; params?: Record<string, unknown> };
  expect(effect.type).toBe('request_authorization');
  expect(effect.target).toBe('document.format');
  expect(effect.params).toMatchObject({ kind: 'document-format', skill: '讲义 / 学习资料', recommended: 'html' });
  expect(String(effect.params?.reason)).toContain('HTML');
  expect(requests).toHaveLength(1);
  const system = String(requests[0].messages[0].content);
  expect(system).toContain('输出格式：Markdown（.md）');
  expect(system).not.toContain('输出格式：受控 HTML');
  const toolNames = (requests[0].tools ?? []).map((tool: any) => tool.function.name);
  expect(toolNames).toContain('files__write');
  expect(toolNames).not.toContain('files__export_pdf');
});

it('recommends PDF for print/submit requests when no format is specified and falls back to it without a choice', async () => {
  const ui = vi.fn(async (_effect: unknown) => ({ ok: true, approved: true, scope: 'once' as const }));
  const out = await lib.runIceTurn({ content: '帮我生成一份要打印出来交给老师的复习提纲', context, ui });
  expect(out.ok).toBe(true);
  const effect = ui.mock.calls[0][0] as { params?: Record<string, unknown> };
  expect(effect.params?.recommended).toBe('pdf');
  expect(String(effect.params?.reason)).toContain('PDF');
  const system = String(requests[0].messages[0].content);
  expect(system).toContain('输出格式：PDF（.pdf）');
  const toolNames = (requests[0].tools ?? []).map((tool: any) => tool.function.name);
  expect(toolNames).toContain('files__export_pdf');
  expect(toolNames).not.toContain('files__write');
});

it('cancels the document turn without calling the model when the format confirmation is declined', async () => {
  const ui = vi.fn(async (_effect: unknown) => ({ ok: false, approved: false, message: '已拒绝' }));
  const out = await lib.runIceTurn({ content: '帮我生成一份完整讲义', context, ui });
  expect(out.ok).toBe(false);
  expect(out.error?.code).toBe('cancelled');
  expect(out.error?.message).toContain('已取消生成');
  expect(out.steps).toHaveLength(0);
  expect(requests).toHaveLength(0);
});

it('keeps both HTML and PDF tools available when the user explicitly asks for both formats', async () => {
  const ui = vi.fn(async (_effect: unknown) => ({ ok: true, approved: true, scope: 'once' as const }));
  const out = await lib.runIceTurn({ content: '帮我生成 HTML 和 PDF 两个版本的讲义', context, ui });
  expect(out.ok).toBe(true);
  expect(ui).not.toHaveBeenCalled();
  const system = String(requests[0].messages[0].content);
  expect(system).toContain('受控 HTML（.html） + PDF（.pdf）');
  const toolNames = (requests[0].tools ?? []).map((tool: any) => tool.function.name);
  expect(toolNames).toContain('files__write');
  expect(toolNames).toContain('files__export_pdf');
});

it('does not pop the format dialog for deleting already-generated documents', async () => {
  const ui = vi.fn(async (_effect: unknown) => ({ ok: true, approved: true, scope: 'once' as const }));
  const out = await lib.runIceTurn({ content: '帮我删除今天生成的数学分析文档', context, ui });
  expect(out.ok).toBe(true);
  expect(ui).not.toHaveBeenCalled();
  const system = String(requests[0].messages[0].content);
  expect(system).not.toContain('【文档技能】');
  expect(system).not.toContain('输出格式：');
});

it('reuses an explicit format from history on follow-ups and serves skill templates in that format', async () => {
  const seen: Record<string, any>[] = [];
  const replies = [
    Response.json({
      choices: [{
        message: {
          content: '',
          tool_calls: [{ id: 'rs1', type: 'function', function: { name: 'ice__read_skill', arguments: JSON.stringify({ id: 'handout' }) } }]
        },
        finish_reason: 'tool_calls'
      }],
      usage: { prompt_tokens: 5, completion_tokens: 3 }
    }),
    reply('已继续补全。')
  ];
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    seen.push(JSON.parse(init.body));
    return replies.shift() ?? reply('结束');
  }));
  const ui = vi.fn(async (_effect: unknown) => ({ ok: true, approved: true, scope: 'once' as const }));
  const out = await lib.runIceTurn({
    content: '继续补全',
    context,
    sessionId: 'doc-format-followup',
    ui,
    history: [{ role: 'user', content: '用 Markdown 写一份讲义' }, { role: 'assistant', content: '已写入前两章。' }]
  });
  expect(out.ok).toBe(true);
  expect(ui).not.toHaveBeenCalled();
  const system = String(seen[0].messages[0].content);
  expect(system).toContain('输出格式：Markdown（.md）');
  expect(system).not.toContain('输出格式：受控 HTML');
  const toolMessage = seen[1].messages.find((message: any) => message.role === 'tool');
  expect(String(toolMessage?.content)).toContain('【Markdown 模板】');
  expect(String(toolMessage?.content)).not.toContain('【HTML 模板】');
});