import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAiSettings } from './ai';
import { createChatSession, listChatMessages } from './chat';
import {
  contextCompressThreshold,
  modelContextWindow,
  sendChatMessageStream
} from './chat-store';
import { db } from './db';
import { setModelContextWindowOverride } from './model-context';

function makeSseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const delta of chunks) {
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: delta } }] })}\n\n`)
        );
      }
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    }
  });
  return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

interface RequestBody {
  model: string;
  stream?: boolean;
  messages: Array<{ role: string; content: string }>;
}

const fetchMock = vi.fn<typeof fetch>();

beforeEach(async () => {
  localStorage.clear();
  setAiSettings({
    baseUrl: 'https://api.example.com/v1',
    apiKey: 'sk-test-context',
    model: 'gpt-3.5-turbo'
  });
  await db.open();
  await Promise.all([
    db.chatSessions.clear(),
    db.chatMessages.clear(),
    db.inquiries.clear(),
    db.memories.clear(),
    db.timelineEvents.clear(),
    db.aiUsageLogs.clear()
  ]);
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(async () => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
  localStorage.clear();
});

describe('chat context auto compression', () => {
  it('uses 50% of the model context window as the compression threshold', () => {
    expect(modelContextWindow('gpt-3.5-turbo')).toBe(16_385);
    expect(modelContextWindow('deepseek-chat')).toBe(128_000);
    expect(modelContextWindow('claude-sonnet')).toBe(200_000);
    expect(modelContextWindow('gemini-2.5-pro')).toBe(1_048_576);
    expect(modelContextWindow('unknown-model')).toBe(128_000);
    expect(contextCompressThreshold('gpt-3.5-turbo')).toBe(8_192);
    expect(contextCompressThreshold('deepseek-chat')).toBe(64_000);
  });

  it('lets a per-model override replace the built-in context window estimate', () => {
    expect(setModelContextWindowOverride('deepseek-flash', 256_000)).toMatchObject({ 'deepseek-flash': 256_000 });
    expect(modelContextWindow('deepseek-flash')).toBe(256_000);
    expect(modelContextWindow('DEEPSEEK-FLASH')).toBe(256_000);
    expect(contextCompressThreshold('deepseek-flash')).toBe(128_000);
    expect(() => setModelContextWindowOverride('deepseek-flash', 100)).toThrow();
    setModelContextWindowOverride('deepseek-flash', null);
    expect(modelContextWindow('deepseek-flash')).toBe(128_000);
  });

  it('keeps all earlier messages below the threshold instead of dropping after 10 messages', async () => {
    const session = await createChatSession({ sourceMode: 'chat' });
    const now = Date.now();
    for (let i = 0; i < 12; i++) {
      await db.chatMessages.add({
        id: `m-${i}`,
        sessionId: session.id,
        role: i % 2 === 0 ? 'user' : 'assistant',
        content: `短消息 ${i}`,
        createdAt: now + i
      });
    }
    const bodies: RequestBody[] = [];
    fetchMock.mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as RequestBody;
      bodies.push(body);
      return body.stream ? makeSseResponse(['好的']) : new Response('{}', { status: 200 });
    });

    await sendChatMessageStream({
      sessionId: session.id,
      content: '现在问题是什么？',
      sourceMode: 'chat'
    });

    expect(bodies).toHaveLength(1);
    const main = bodies[0];
    expect(main.stream).toBe(true);
    expect(main.messages.filter((m) => m.role === 'user' || m.role === 'assistant')).toHaveLength(13);
    expect(main.messages.some((m) => m.content === '短消息 0')).toBe(true);
    expect(main.messages.at(-1)?.content).toBe('现在问题是什么？');
  });

  it('compresses earlier turns into a stored summary when context reaches 50% of the window', async () => {
    const session = await createChatSession({ sourceMode: 'chat' });
    const now = Date.now();
    for (let i = 0; i < 10; i++) {
      await db.chatMessages.add({
        id: `long-${i}`,
        sessionId: session.id,
        role: i % 2 === 0 ? 'user' : 'assistant',
        content: `OLD-${i} ` + '熵增原理说明。'.repeat(200),
        createdAt: now + i
      });
    }
    const bodies: RequestBody[] = [];
    fetchMock.mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as RequestBody;
      bodies.push(body);
      if (!body.stream) {
        return new Response(JSON.stringify({
          choices: [{ message: { content: '摘要：前 8 条讨论了熵增原理。' } }]
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return makeSseResponse(['压缩后回答']);
    });

    const reply = await sendChatMessageStream({
      sessionId: session.id,
      content: '继续讲讲',
      sourceMode: 'chat'
    });
    expect(reply.content).toBe('压缩后回答');

    // First request compresses old context; second request streams the actual answer.
    expect(bodies).toHaveLength(2);
    const summaryReq = bodies[0];
    expect(summaryReq.stream).toBeFalsy();
    expect(summaryReq.messages[0].content).toContain('对话上下文压缩助手');
    expect(summaryReq.messages[1].content).toContain('OLD-0');

    const mainReq = bodies[1];
    expect(mainReq.stream).toBe(true);
    expect(mainReq.messages[0].content).toContain('Learning OS');
    expect(mainReq.messages[1].role).toBe('system');
    expect(mainReq.messages[1].content).toContain('摘要：前 8 条讨论了熵增原理。');
    expect(mainReq.messages.some((m) => m.content.includes('OLD-0'))).toBe(false);
    expect(mainReq.messages.some((m) => m.content.includes('OLD-6'))).toBe(false);
    expect(mainReq.messages.some((m) => m.content.includes('OLD-7'))).toBe(true);
    expect(mainReq.messages.at(-1)?.content).toBe('继续讲讲');

    const saved = await db.chatSessions.get(session.id);
    expect(saved?.contextSummary).toBe('摘要：前 8 条讨论了熵增原理。');
    expect(saved?.contextSummaryUntil).toBe(now + 6);
    expect(saved?.contextCompressedAt).toBeGreaterThan(0);
    // Local history itself is never deleted by compression.
    expect(await listChatMessages(session.id)).toHaveLength(12);
  });

  it('falls back to a local summary and still answers if the summary request fails', async () => {
    const session = await createChatSession({ sourceMode: 'chat' });
    const now = Date.now();
    for (let i = 0; i < 10; i++) {
      await db.chatMessages.add({
        id: `fail-${i}`,
        sessionId: session.id,
        role: i % 2 === 0 ? 'assistant' : 'user',
        content: `FAIL-${i} ` + '这是一段很长的课堂笔记内容。'.repeat(140),
        createdAt: now + i
      });
    }
    let streamCalls = 0;
    fetchMock.mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as RequestBody;
      if (!body.stream) return new Response('summary failed', { status: 500 });
      streamCalls++;
      return makeSseResponse(['仍然回答']);
    });

    const reply = await sendChatMessageStream({
      sessionId: session.id,
      content: '继续',
      sourceMode: 'chat'
    });
    expect(reply.content).toBe('仍然回答');
    expect(streamCalls).toBe(1);
    const saved = await db.chatSessions.get(session.id);
    expect(saved?.contextSummary).toContain('FAIL-2');
    expect(saved?.contextSummaryUntil).toBe(now + 7);
  });

  it('A-10: reports compression progress to the UI before waiting on the summary request', async () => {
    const session = await createChatSession({ sourceMode: 'chat' });
    const now = Date.now();
    for (let i = 0; i < 10; i++) {
      await db.chatMessages.add({
        id: `progress-${i}`,
        sessionId: session.id,
        role: i % 2 === 0 ? 'user' : 'assistant',
        content: `LONG-${i} ` + '长对话需要压缩的上下文内容。'.repeat(160),
        createdAt: now + i
      });
    }
    const statuses: string[] = [];
    let summaryRequested = false;
    let releaseSummary!: () => void;
    const summaryGate = new Promise<void>((resolve) => { releaseSummary = resolve; });
    fetchMock.mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body)) as RequestBody;
      if (!body.stream) {
        summaryRequested = true;
        await summaryGate;
        return new Response(JSON.stringify({
          choices: [{ message: { content: '摘要：较早对话要点。' } }]
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return makeSseResponse(['压缩后继续回答']);
    });

    const running = sendChatMessageStream({
      sessionId: session.id,
      content: '接着讲',
      sourceMode: 'chat',
      onTaskProgress: (status) => statuses.push(status)
    });
    const started = Date.now();
    while (!summaryRequested) {
      if (Date.now() - started > 1500) throw new Error('等待摘要请求超时');
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    expect(statuses.some((status) => status.includes('压缩') && status.trim().length > 0)).toBe(true);
    releaseSummary();
    const reply = await running;
    expect(reply.content).toBe('压缩后继续回答');
    expect(statuses.at(-1)).toBe('');
  });
});
