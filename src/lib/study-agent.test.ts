import { afterEach, expect, it, vi } from 'vitest';
import { investigate } from './study-agent';
import { seedCourses } from './study-fixture';
import { createArticle } from './articles';
import { openBookBrowser } from './desktop-api';
import { attachExamMaterial, createExamPlan, getExamPlan } from './exam-plans';
import { createChatSession, sendChatMessageStream } from './chat-store';
import { setAiSettings } from './ai';
import { saveAiProvider } from './ai-providers';

afterEach(() => vi.unstubAllGlobals());

it.each(['{"shell":"cmd"}', '{"search":"x","space":"foreign"}', 'bad', '示例 [[查资料:测试]]'])(
  'does not execute arbitrary text %s', async raw => {
    const search = vi.fn(async () => []);
    expect(await investigate({ citations: [], search, answer: async () => raw })).toBe(raw);
    expect(search).not.toHaveBeenCalled();
  }
);

it('bounds decisions and stops before executing a cancelled decision', async () => {
  const search = vi.fn(async () => []);
  const task = { citations: [], search,
    answer: async () => '[[查资料:' + search.mock.calls.length + ']]' };
  await expect(investigate(task)).rejects.toThrow();
  expect(search).toHaveBeenCalledTimes(3);
  const controller = new AbortController();
  await expect(investigate({ ...task, signal: controller.signal, answer: async () => {
    controller.abort();
    return '[[查资料:stop]]';
  }})).rejects.toMatchObject({ code: 'aborted' });
  expect(search).toHaveBeenCalledTimes(3);
});

it('hides split tool calls, preserves Markdown and blocks duplicate requests', async () => {
  const search = vi.fn(async () => []);
  let output = '';
  const result = await investigate({ citations: [], search, onDelta: delta => output += delta,
    answer: async (_, emit) => {
      const text = search.mock.calls.length ? '[1] **定义** $x$' : '[[查资料:极限]]';
      for (let i = 0; i < text.length; i++) emit(text[i], text.slice(0, i+1));
      return text;
    }
  });
  expect(output).toBe('[1] **定义** $x$');
  expect(result).toBe(output);
  expect(search).toHaveBeenCalledTimes(1);
  await expect(investigate({ citations: [], search, answer: async () => '[[查资料:极限]]' })).rejects.toThrow();
  expect(search).toHaveBeenCalledTimes(2);
});

it('only dispatches a single valid outline request with exam capability', async () => {
  const generate = vi.fn(async () => '已完成');
  const request = { citations: [], search: vi.fn(), answer: async () => '[[梳理考点:保留标题]]' };
  await expect(investigate(request)).rejects.toThrow();
  await expect(investigate({ ...request, outline: { generate },
    answer: async () => '[[梳理考点:改写]][[梳理考点:再改]]' })).rejects.toThrow();
  expect(generate).not.toHaveBeenCalled();
  expect(await investigate({ ...request, outline: { generate } })).toBe('已完成');
  expect(generate).toHaveBeenCalledExactlyOnceWith('保留标题');
});

it('keeps outline generation on the selected chat provider and refuses silent fallback', async () => {
  await seedCourses('stat');
  const plan = await createExamPlan({ spaceIds: ['stat'], title: '测验', date: '2099-01-01' });
  saveAiProvider({ label: '默认', baseUrl: 'https://default.example.test/v1', apiKey: 'test-key', model: 'default' });
  const chosen = saveAiProvider({ label: '本轮', baseUrl: 'https://chosen.example.test/v1', apiKey: 'test-key', model: 'selected' });
  const calls: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url) => {
    calls.push(String(url));
    const content = calls.length === 1 ? '[[梳理考点:按定义整理]]' : '# 定义整理';
    return Response.json({ choices: [{ message: { content }, finish_reason: 'stop' }] });
  }));
  const session = await createChatSession({ examPlanId: plan.id, sourceMode: 'chat' });
  const params = { sessionId: session.id, sourceMode: 'chat' as const, content: '整理考点' };
  await expect(sendChatMessageStream({ ...params, providerId: 'missing' })).rejects.toThrow('未向其他服务');
  expect(calls).toHaveLength(0);
  const result = await sendChatMessageStream({ ...params, providerId: chosen.id });
  expect(result.examSheetId).toBeTruthy();
  expect(calls).toEqual(Array(2).fill('https://chosen.example.test/v1/chat/completions'));
});

it('opens a fixed origin only after explicit invocation', async () => {
  const open = vi.fn();
  vi.stubGlobal('open', open);
  await expect(openBookBrowser('../x')).rejects.toThrow();
  expect(open).not.toHaveBeenCalled();
  await openBookBrowser('A&B');
  expect(open).toHaveBeenCalledWith('https://zh.z-library.sk/s/A%26B', '_blank', 'noopener,noreferrer');
});

it('links imports, searches unattached course files and saves scoped citations', async () => {
  await seedCourses('stat', 'other');
  const plan = await createExamPlan({ spaceIds: ['stat'], title: '期末', date: '2099-01-01' });
  const book = (spaceId: string, title: string) => createArticle({ spaceId, title, kind: 'text',
    blocks: [{ type: 'p', text: title + ' 贝叶斯公式用于更新先验概率。' }] });
  const allowed = await book('stat', '统计讲义');
  const foreign = await book('other', '禁止泄漏');
  await expect(attachExamMaterial(plan.id, foreign.id)).rejects.toThrow();
  const bodies: string[] = [];
  setAiSettings({ baseUrl: 'https://example.test/v1', apiKey: 'test-key', model: 'm' });
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    bodies.push(String(init.body));
    if (bodies.length === 1) return Response.json({ choices: [{ message: {
      content: '[[查资料:贝叶斯公式]]'
    }}] });
    return new Response('data: {"choices":[{"delta":{"content":"见 [1]"}}]}\n\ndata: [DONE]\n\n',
      { headers: { 'Content-Type': 'text/event-stream' } });
  }));
  const session = await createChatSession({ examPlanId: plan.id, sourceMode: 'chat' });
  const reply = await sendChatMessageStream({ sessionId: session.id, content: '根据课上内容出题', sourceMode: 'chat' });
  expect(bodies).toHaveLength(2);
  expect(bodies.join('')).not.toContain('禁止泄漏');
  expect(bodies[1]).toContain('先验概率');
  expect(reply.citations?.[0]?.articleId).toBe(allowed.id);
  await attachExamMaterial(plan.id, allowed.id);
  await attachExamMaterial(plan.id, allowed.id);
  expect((await getExamPlan(plan.id))?.referenceArticleIds).toEqual([allowed.id]);
});
