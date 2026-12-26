import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as lib from '../index';

const settings = { baseUrl: 'http://127.0.0.1:5531/v1', apiKey: 'sk-test-only', model: 'mock' };
const context: lib.IcePageContext = { page: 'today', title: '今天', route: '#/today' };
const requests: Record<string, any>[] = [];

function mockReply(content: string) {
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    requests.push(JSON.parse(init.body));
    return Response.json({ choices: [{ message: { content }, finish_reason: 'stop' }], usage: { prompt_tokens: 5, completion_tokens: 3 } });
  }));
}

beforeEach(() => {
  requests.length = 0;
  localStorage.clear();
  lib.setAiSettings(settings);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); lib.setIcePageContext(context); });

// An offer or a question is not a claim that a write already happened. The host must not accuse the
// model of lying and order it to write — that is how unrequested documents get generated.
it.each([
  ['这个文档能怎么改？', '要不要我帮你生成一份复习提纲？'],
  ['这个文档能怎么改？', '我可以帮你修改这份讲义的排版，需要的话告诉我。'],
  ['讲义排版有点乱', '如果你需要，我可以为你整理成一份新文档。'],
  ['这段推导对吗？', '需要我帮你保存成笔记吗？']
])('does not treat an offer as an unperformed write: %s', async (content, reply) => {
  mockReply(reply);
  const out = await lib.runIceTurn({ content, context });
  expect(out.ok).toBe(true);
  expect(requests.length).toBe(1);
  expect(out.error?.message ?? '').not.toContain('本轮没有实际调用写入工具');
});

it('still corrects a real completion claim made without any write tool receipt', async () => {
  mockReply('已经帮你保存到笔记了。');
  await lib.runIceTurn({ content: '帮我把这段推导存成笔记', context });
  expect(requests.length).toBeGreaterThan(1);
  const nudged = requests[1].messages.map((m: any) => String(m.content)).join('\n');
  expect(nudged).toContain('写入工具');
  // The host states the fact; it must not assert the model claimed completion when it only offered.
  expect(nudged).not.toContain('你刚才的回复声称已经完成修改');
});