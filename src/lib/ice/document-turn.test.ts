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