import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as lib from '../index';
import { db } from '../db';
import type { IceToolStep } from '../types';
import { buildIceResume, readIceResume, saveIceResume } from './resume';

const settings = { baseUrl: 'http://127.0.0.1:5529/v1', apiKey: 'sk-test-only', model: 'mock' };
const context: lib.IcePageContext = { page: 'today', title: '今天', route: '#/today' };
const encoder = new TextEncoder();
const deltaChunk = (text: string) =>
  `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`;
const doneChunk = 'data: [DONE]\n\n';
const errorChunk = (message: string) =>
  `data: ${JSON.stringify({ error: { message } })}\n\n`;

const jsonMessage = (content: string, calls?: unknown[]) => Response.json({
  choices: [{ message: { content, tool_calls: calls }, finish_reason: calls ? 'tool_calls' : 'stop' }],
  usage: { prompt_tokens: 5, completion_tokens: 3 }
});

const native = (id: string, name: string, args: unknown) => ({
  id,
  type: 'function',
  function: { name, arguments: JSON.stringify(args) }
});

function controllableSse() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const stream = new ReadableStream<Uint8Array>({
    start(next) {
      controller = next;
    }
  });
  const send = (text: string) => controller.enqueue(encoder.encode(text));
  return {
    response: new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }),
    delta: (text: string) => send(deltaChunk(text)),
    send,
    close: () => {
      try {
        controller.close();
      } catch {
        // Already closed or cancelled.
      }
    },
    fail: (error: unknown) => {
      try {
        controller.error(error);
      } catch {
        // Already closed or cancelled.
      }
    }
  };
}

async function waitFor<T>(probe: () => Promise<T | undefined>, timeout = 4000): Promise<T> {
  const started = Date.now();
  for (;;) {
    const value = await probe();
    if (value) return value;
    if (Date.now() - started > timeout) throw new Error('等待测试条件超时');
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
}

beforeEach(async () => {
  localStorage.clear();
  await db.open();
  await Promise.all(db.tables.map((table) => table.clear()));
  lib.setAiSettings(settings);
  lib.setIcePageContext(context);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('Ice interrupted generation recovery', () => {
  it('persists the partial answer, step checkpoint and usage during streaming so a reload can recover', async () => {
    const stream = controllableSse();
    const requests: Array<Record<string, any>> = [];
    vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
      requests.push(JSON.parse(String(init?.body ?? '{}')));
      if (requests.length === 1) return jsonMessage('', [native('call-ctx', 'ice__current_context', {})]);
      return stream.response;
    }));
    const session = await lib.createChatSession({ sourceMode: 'chat', origin: 'ice', title: '中断恢复' });
    const running = lib.sendChatMessageStream({
      sessionId: session.id,
      sourceMode: 'chat',
      content: '帮我整理今天的学习',
      turnId: 'turn-reload',
      ice: { context }
    });
    void running.catch(() => {});

    await waitFor(async () => (requests.length >= 2 ? true : undefined));
    stream.delta('第一段');
    stream.delta('第二段');
    const partial = await waitFor(async () => {
      const rows = await lib.listChatMessages(session.id);
      const assistant = rows.find((message) => message.role === 'assistant' && message.turnId === 'turn-reload');
      return assistant?.content === '第一段第二段' ? assistant : undefined;
    });

    expect(partial.status).toBe('failed');
    expect(partial.turnMetrics).toMatchObject({
      toolCalls: 1,
      succeededTools: 1,
      failedTools: 0,
      modelCalls: 2,
      usage: { known: false }
    });
    expect(partial.turnMetrics?.contextTokens).toBeGreaterThan(0);
    expect(partial.turnMetrics?.contextWindow).toBeGreaterThan(0);

    const rows = await lib.listChatMessages(session.id);
    expect(rows.filter((message) => message.role === 'user')).toHaveLength(1);
    expect(rows.filter((message) => message.role === 'assistant' && message.turnId === 'turn-reload')).toHaveLength(1);

    const checkpoint = await readIceResume(session.id);
    expect(checkpoint?.turnId).toBe('turn-reload');
    expect(checkpoint?.rounds.map((round) => round.name)).toEqual(['ice.current_context']);
    expect(checkpoint?.draft?.text).toBe('第一段第二段');
    expect(checkpoint?.draft?.status).toBe('failed');
    expect(checkpoint?.draft?.steps?.some((step) => step.name === 'ice.current_context' && step.status === 'done')).toBe(true);
    expect(checkpoint?.draft?.contextTokens).toBeGreaterThan(0);
    expect(await db.notifications.count()).toBe(0);

    // Simulate the page closing unexpectedly; no abort signal is passed to the turn.
    stream.fail(new Error('模拟整页重载'));
    await running.catch(() => {});
  });

  it('keeps partial text on explicit stop, records a resumable checkpoint, and retries the same turnId without duplicates', async () => {
    const stream = controllableSse();
    const requests: Array<Record<string, any>> = [];
    vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
      requests.push(JSON.parse(String(init?.body ?? '{}')));
      if (requests.length === 1) return jsonMessage('', [native('call-ctx', 'ice__current_context', {})]);
      if (requests.length === 2) return stream.response;
      return jsonMessage('重试后的完整回答');
    }));
    const session = await lib.createChatSession({ sourceMode: 'chat', origin: 'ice' });
    const abort = new AbortController();
    const running = lib.sendChatMessageStream({
      sessionId: session.id,
      sourceMode: 'chat',
      content: '帮我整理今天的学习',
      turnId: 'turn-stop',
      ice: { context },
      signal: abort.signal
    });

    await waitFor(async () => (requests.length >= 2 ? true : undefined));
    stream.delta('已经生成的部分');
    const partial = await waitFor(async () => {
      const rows = await lib.listChatMessages(session.id);
      return rows.find((message) => message.role === 'assistant' && message.turnId === 'turn-stop' && message.content === '已经生成的部分');
    });
    expect(partial.status).toBe('failed');
    const partialId = partial.id;

    abort.abort();
    stream.delta('停止后不应交付');
    await expect(running).rejects.toMatchObject({ code: 'aborted' });

    const stoppedRows = await lib.listChatMessages(session.id);
    expect(stoppedRows).toHaveLength(2);
    const stopped = stoppedRows.find((message) => message.role === 'assistant')!;
    expect(stopped).toMatchObject({
      id: partialId,
      turnId: 'turn-stop',
      status: 'cancelled',
      content: '已经生成的部分'
    });
    const checkpoint = await readIceResume(session.id);
    expect(checkpoint?.turnId).toBe('turn-stop');
    expect(checkpoint?.rounds.map((round) => round.name)).toEqual(['ice.current_context']);
    expect(checkpoint?.draft).toMatchObject({ text: '已经生成的部分', status: 'cancelled' });
    expect(await db.timelineEvents.where('type').equals('chat_asked').count()).toBe(0);

    const retried = await lib.sendChatMessageStream({
      sessionId: session.id,
      sourceMode: 'chat',
      content: '帮我整理今天的学习',
      turnId: 'turn-stop',
      ice: { context }
    });
    expect(retried).toMatchObject({ id: partialId, status: 'complete', content: '重试后的完整回答' });
    const retryRequest = requests[2];
    const retryMessages = JSON.stringify(retryRequest.messages);
    expect(retryMessages).toContain('ice_resume_0');
    expect(retryMessages).toContain('上一轮被中断前');
    expect(retryMessages).toContain('已经生成了一部分回答');

    const afterRetry = await lib.listChatMessages(session.id);
    expect(afterRetry).toHaveLength(2);
    expect(afterRetry.filter((message) => message.role === 'user')).toHaveLength(1);
    expect(afterRetry.filter((message) => message.role === 'assistant')).toHaveLength(1);
    expect(afterRetry[1]).toMatchObject({
      id: partialId,
      turnId: 'turn-stop',
      status: 'complete',
      content: '重试后的完整回答'
    });
    expect(await db.inquiries.where('sessionId').equals(session.id).count()).toBe(1);
    expect(await db.timelineEvents.where('type').equals('chat_asked').count()).toBe(1);
    expect(await db.notifications.count()).toBe(0);
    expect(await readIceResume(session.id)).toBeUndefined();
  });

  it('keeps the partial answer as failed on a real stream failure instead of committing error text as complete', async () => {
    const failureBody = deltaChunk('失败前的片段') + errorChunk('模型服务中断');
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      calls += 1;
      if (calls === 1) return jsonMessage('', [native('call-ctx', 'ice__current_context', {})]);
      return new Response(failureBody, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }));
    const session = await lib.createChatSession({ sourceMode: 'chat', origin: 'ice' });
    await expect(lib.sendChatMessageStream({
      sessionId: session.id,
      sourceMode: 'chat',
      content: '写一份总结',
      turnId: 'turn-failed',
      ice: { context }
    })).rejects.toThrow();

    const rows = await lib.listChatMessages(session.id);
    expect(rows).toHaveLength(2);
    const assistant = rows.find((message) => message.role === 'assistant')!;
    expect(assistant).toMatchObject({
      turnId: 'turn-failed',
      status: 'failed',
      content: '失败前的片段'
    });
    const checkpoint = await readIceResume(session.id);
    expect(checkpoint?.turnId).toBe('turn-failed');
    expect(checkpoint?.rounds.map((round) => round.name)).toEqual(['ice.current_context']);
    expect(checkpoint?.draft).toMatchObject({ text: '失败前的片段', status: 'failed' });
    expect(await db.inquiries.where('sessionId').equals(session.id).count()).toBe(1);
    expect(await db.timelineEvents.where('type').equals('chat_asked').count()).toBe(0);
    expect(await db.notifications.count()).toBe(0);
  });

  it('overwrites a throttled partial row on normal completion and clears the checkpoint', async () => {
    const stream = controllableSse();
    vi.stubGlobal('fetch', vi.fn(async () => stream.response));
    const session = await lib.createChatSession({ sourceMode: 'chat', origin: 'ice' });
    const running = lib.sendChatMessageStream({
      sessionId: session.id,
      sourceMode: 'chat',
      content: '写两段话',
      turnId: 'turn-complete',
      ice: { context }
    });
    stream.delta('前半段');
    const partial = await waitFor(async () => {
      const rows = await lib.listChatMessages(session.id);
      const assistant = rows.find((message) => message.role === 'assistant' && message.turnId === 'turn-complete');
      return assistant?.content === '前半段' ? assistant : undefined;
    });
    expect(partial.status).toBe('failed');

    stream.delta('后半段');
    stream.send(doneChunk);
    stream.close();
    const reply = await running;
    expect(reply).toMatchObject({
      id: partial.id,
      turnId: 'turn-complete',
      status: 'complete',
      content: '前半段后半段'
    });

    const rows = await lib.listChatMessages(session.id);
    expect(rows).toHaveLength(2);
    expect(rows.filter((message) => message.role === 'assistant' && message.turnId === 'turn-complete')).toHaveLength(1);
    expect(rows[1].status).toBe('complete');
    expect(rows[1].content).toBe('前半段后半段');
    expect(rows[1].turnMetrics).toMatchObject({ modelCalls: 1, toolCalls: 0, failedTools: 0 });
    expect(await readIceResume(session.id)).toBeUndefined();
    expect(await db.inquiries.where('sessionId').equals(session.id).count()).toBe(1);
    expect(await db.timelineEvents.where('type').equals('chat_asked').count()).toBe(1);
    expect(await db.notifications.count()).toBe(0);
  });

  it('continues after a later question with the resume checkpoint and clears it on completion', async () => {
    const session = await lib.createChatSession({ sourceMode: 'chat', origin: 'ice', title: '继续生成' });
    const userNow = Date.now() - 5000;
    await db.chatMessages.add({
      id: 'u-turn-1',
      sessionId: session.id,
      role: 'user',
      turnId: 'turn-1',
      content: '帮我整理讲义',
      sourceMode: 'chat',
      thinkingMode: 'deep',
      createdAt: userNow
    });
    await db.chatMessages.add({
      id: 'a-turn-1',
      sessionId: session.id,
      role: 'assistant',
      turnId: 'turn-1',
      content: '已读取讲义，正在生成正文…',
      status: 'failed',
      sourceMode: 'chat',
      thinkingMode: 'deep',
      turnMetrics: {
        totalMs: 1200,
        modelCalls: 2,
        toolCalls: 2,
        succeededTools: 2,
        failedTools: 0,
        cancelledTools: 0,
        usage: { known: false }
      },
      createdAt: userNow + 1
    });
    await db.chatSessions.update(session.id, { updatedAt: userNow + 1 });
    const readStep: IceToolStep = {
      id: 'r1',
      name: 'library.read_article',
      title: '读取资料',
      status: 'done',
      args: { articleId: 'a1', offset: 0, limit: 100 },
      result: { ok: true, data: { id: 'a1', title: '课程讲义' }, summary: '读取课程讲义' },
      durationMs: 12
    };
    const writeStep: IceToolStep = {
      id: 'w1',
      name: 'files.write',
      title: '写入工作区文本文件',
      status: 'done',
      args: { path: '讲义.md', mode: 'create', content: '正文' },
      result: { ok: true, data: { path: '讲义.md', mode: 'create', chars: 200, totalChars: 200 }, summary: '已生成 讲义.md · 200 字' },
      durationMs: 20
    };
    await saveIceResume({
      sessionId: session.id,
      turnId: 'turn-1',
      task: '帮我整理讲义',
      steps: [readStep, writeStep],
      draft: {
        text: '已读取讲义，正在生成正文…',
        status: 'failed',
        updatedAt: userNow + 2,
        steps: [{ name: 'library.read_article', title: '读取资料', status: 'done' }]
      }
    });
    const requests: Array<Record<string, any>> = [];
    vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
      requests.push(JSON.parse(String(init?.body ?? '{}')));
      return jsonMessage('接着把剩余正文写完了。');
    }));

    const reply = await lib.sendChatMessageStream({
      sessionId: session.id,
      sourceMode: 'chat',
      content: '继续',
      turnId: 'turn-2',
      ice: { context }
    });
    expect(reply).toMatchObject({ turnId: 'turn-2', status: 'complete', content: '接着把剩余正文写完了。' });

    const requestMessages = requests[0].messages as Array<Record<string, any>>;
    const toolCall = requestMessages.find((message) => Array.isArray(message.tool_calls) && message.tool_calls.length);
    expect(toolCall?.tool_calls?.[0]).toMatchObject({
      id: 'ice_resume_0',
      function: { name: 'library__read_article' }
    });
    const toolResult = requestMessages.find((message) => message.role === 'tool' && message.tool_call_id === 'ice_resume_0');
    expect(String(toolResult?.content)).toContain('课程讲义');
    const serialized = JSON.stringify(requestMessages);
    expect(serialized).toContain('上一轮被中断前');
    expect(serialized).toContain('files.write');
    expect(serialized).toContain('已生成 讲义.md');
    expect(serialized).toContain('已经生成了一部分回答');
    expect(serialized).toContain('已读取讲义，正在生成正文');
    expect(serialized).toContain('不要重复已经成功的写入步骤');

    const rows = await lib.listChatMessages(session.id);
    expect(rows.map((message) => message.turnId)).toEqual(['turn-1', 'turn-1', 'turn-2', 'turn-2']);
    expect(rows.filter((message) => message.turnId === 'turn-1' && message.role === 'assistant')).toHaveLength(1);
    expect(rows.filter((message) => message.turnId === 'turn-2' && message.role === 'assistant')).toHaveLength(1);
    expect(rows[1].status).toBe('failed');
    expect(rows[3]).toMatchObject({ status: 'complete', content: '接着把剩余正文写完了。' });
    expect(await readIceResume(session.id)).toBeUndefined();
    expect(await db.timelineEvents.where('type').equals('chat_asked').count()).toBe(1);
    expect(await db.notifications.count()).toBe(0);
  });

  it('stores a draft-only checkpoint and builds a continuation note before any tool completes', async () => {
    await saveIceResume({
      sessionId: 'draft-session',
      turnId: 'turn-1',
      task: '写一段总结',
      steps: [],
      draft: {
        text: '已经写到一半',
        status: 'failed',
        updatedAt: Date.now(),
        contextTokens: 123,
        contextWindow: 8192,
        steps: [{ name: 'ice.current_context', title: '读取当前页面', status: 'done' }]
      }
    });
    const checkpoint = await readIceResume('draft-session');
    expect(checkpoint?.rounds).toEqual([]);
    expect(checkpoint?.notes).toEqual([]);
    expect(checkpoint?.draft).toMatchObject({
      text: '已经写到一半',
      status: 'failed',
      contextTokens: 123,
      contextWindow: 8192,
      steps: [{ name: 'ice.current_context', title: '读取当前页面', status: 'done' }]
    });
    const bundle = buildIceResume(checkpoint!, { contextWindow: 8192 });
    expect(bundle?.messages).toEqual([]);
    expect(bundle?.tokens).toBe(0);
    expect(bundle?.note).toContain('已经生成了一部分回答');
    expect(bundle?.note).toContain('没有可复用的工具执行记录');
  });

  it('B-04: keeps a failed write tool turn failed and preserves its checkpoint instead of committing error text as complete', async () => {
    const placeholder = '…（已成功写入，共 500 字，正文不再在历史中重复携带）<p>新增段落</p>';
    const replies = [
      jsonMessage('', [native('w-fail', 'files__write', { path: '失败.html', content: placeholder, mode: 'overwrite' })]),
      jsonMessage('无法写入。')
    ];
    vi.stubGlobal('fetch', vi.fn(async () => replies.shift() ?? jsonMessage('结束')));
    const session = await lib.createChatSession({ sourceMode: 'chat', origin: 'ice' });
    const reply = await lib.sendChatMessageStream({
      sessionId: session.id,
      sourceMode: 'chat',
      content: '继续写讲义',
      turnId: 'turn-write-fail',
      ice: { context }
    });
    expect(reply).toMatchObject({ turnId: 'turn-write-fail', status: 'failed' });
    expect(reply.content).toContain('不能用省略内容写入');

    const rows = await lib.listChatMessages(session.id);
    expect(rows.filter((message) => message.role === 'assistant' && message.status === 'complete')).toHaveLength(0);
    expect(rows.find((message) => message.role === 'assistant')?.status).toBe('failed');
    const checkpoint = await readIceResume(session.id);
    expect(checkpoint?.turnId).toBe('turn-write-fail');
    expect(checkpoint?.notes.join('\n')).toContain('files.write');
    expect(checkpoint?.notes.join('\n')).toContain('不能用省略内容写入');
    expect(await db.metadata.get(`lo:v2:ice-resume:${session.id}`)).toBeDefined();
    expect(await db.notifications.count()).toBe(0);
  });
});
