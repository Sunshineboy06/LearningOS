import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAiSettings } from './ai';
import {
  createChatSession,
  createChatSubSession,
  getChatSession,
  listChatMessages,
  listChatSessions,
  sendChatMessageStream
} from './chat-store';
import { db } from './db';
import { listFlashcards } from './flashcards';
import { confirmLessonNotes, createLesson } from './lessons';
import { createSpace } from './spaces';
import type { ChatContextSnapshot, ChatMessage } from './types';

const MODEL_SETTINGS = {
  baseUrl: 'https://api.example.com/v1',
  apiKey: 'sk-test-chat-turn',
  model: 'gpt-chat-turn-test'
};

function sseDeltaLine(delta: string): string {
  return `data: ${JSON.stringify({ choices: [{ delta: { content: delta } }] })}\n\n`;
}

function makeSseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const delta of chunks) controller.enqueue(encoder.encode(sseDeltaLine(delta)));
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    }
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' }
  });
}

function makePartialFailureResponse(partial: string): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(sseDeltaLine(partial)));
      controller.enqueue(encoder.encode(
        `data: ${JSON.stringify({ error: { message: '模型服务中断' } })}\n\n`
      ));
      controller.close();
    }
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' }
  });
}

function makeAbortAfterPartialResponse(partial: string, abort: AbortController): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(sseDeltaLine(partial)));
      setTimeout(() => {
        abort.abort();
        controller.enqueue(encoder.encode(sseDeltaLine('不应交付给界面')));
        controller.close();
      }, 10);
    }
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' }
  });
}

function stubSse(chunks: string[]): void {
  vi.stubGlobal('fetch', vi.fn(async () => makeSseResponse(chunks)));
}

beforeEach(async () => {
  localStorage.clear();
  await db.open();
  await Promise.all(db.tables.map((table) => table.clear()));
  setAiSettings(MODEL_SETTINGS);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('chat session origin and filtering', () => {
  it('persists origin/originContext, filters exact scopes, and keeps direct Ice chats recoverable', async () => {
    const iceContext: ChatContextSnapshot = {
      route: '#/ice',
      title: 'Ice 浮窗',
      selection: '显式选中的内容'
    };
    const iceSession = await createChatSession({
      origin: 'ice',
      originContext: iceContext,
      title: 'Ice 直连'
    });
    expect(iceSession.origin).toBe('ice');
    expect(iceSession.originContext).toEqual(iceContext);

    const lessonSession = await createChatSession({
      origin: 'companion',
      originContext: { route: '#/course/lesson-1', title: '第一讲', lessonId: 'lesson-1' },
      lessonId: 'lesson-1',
      spaceId: 'space-1',
      title: '课堂对话'
    });
    const examSession = await createChatSession({
      origin: 'companion',
      originContext: { route: '#/exam/plan-1', title: '期末备考', examPlanId: 'plan-1' },
      examPlanId: 'plan-1',
      title: '备考对话'
    });
    const readerSession = await createChatSession({
      origin: 'reader',
      originContext: { route: '#/reading/article-1', title: '阅读材料', articleId: 'article-1' },
      articleId: 'article-1',
      spaceId: 'space-1',
      title: '阅读对话'
    });

    expect((await getChatSession(iceSession.id))?.originContext).toEqual(iceContext);
    expect(await listChatSessions({ origin: 'ice' })).toMatchObject([{ id: iceSession.id }]);
    expect(await listChatSessions({ origin: 'ice', originContext: iceContext })).toMatchObject([
      { id: iceSession.id }
    ]);
    expect(await listChatSessions({
      origin: 'ice',
      originContext: { route: '#/elsewhere', title: '其他页面' }
    })).toEqual([]);
    expect(await listChatSessions({ lessonId: 'lesson-1' })).toMatchObject([{ id: lessonSession.id }]);
    expect(await listChatSessions({ examPlanId: 'plan-1' })).toMatchObject([{ id: examSession.id }]);
    expect(await listChatSessions({ articleId: 'article-1' })).toMatchObject([{ id: readerSession.id }]);

    // Direct shell sessions are not mixed into lesson/exam/reader history and vice versa.
    expect((await listChatSessions({ lessonId: 'lesson-1' })).some((s) => s.id === iceSession.id)).toBe(false);
    expect((await listChatSessions({ origin: 'ice' })).map((s) => s.id)).not.toContain(lessonSession.id);

    await db.chatMessages.add({
      id: 'lesson-parent-answer',
      sessionId: lessonSession.id,
      role: 'assistant',
      content: '父回答',
      createdAt: Date.now()
    });
    const child = await createChatSubSession({
      parentSessionId: lessonSession.id,
      parentMessageId: 'lesson-parent-answer',
      quote: '父回答'
    });
    expect(child.origin).toBe('companion');
    expect(child.originContext).toEqual({
      route: '#/course/lesson-1',
      title: '第一讲',
      lessonId: 'lesson-1'
    });
    expect(child.lessonId).toBe('lesson-1');

    // Deep-dive children stay hidden by default, while all direct root sessions stay sorted by updatedAt.
    expect(await listChatSessions({ lessonId: 'lesson-1' })).toHaveLength(1);
    expect((await listChatSessions({ lessonId: 'lesson-1', includeSubSessions: true })).map((s) => s.id))
      .toEqual(expect.arrayContaining([lessonSession.id, child.id]));
    const allRoot = await listChatSessions();
    expect(allRoot.map((s) => s.id)).not.toContain(child.id);
    expect(allRoot.map((s) => s.id)).toEqual(expect.arrayContaining([
      iceSession.id, lessonSession.id, examSession.id, readerSession.id
    ]));
    expect(allRoot.every((session, index) => index === 0 || allRoot[index - 1].updatedAt >= session.updatedAt))
      .toBe(true);
  });
});

describe('stable turns, context snapshot and partial persistence', () => {
  it('shares one turnId and stores contextSnapshot, complete status and onDelta full text', async () => {
    const session = await createChatSession({
      origin: 'ice',
      originContext: { route: '#/ice', title: 'Ice 浮窗' }
    });
    const contextSnapshot: ChatContextSnapshot = {
      route: '#/ice',
      title: 'Ice 浮窗',
      spaceId: 'space-1',
      lessonId: 'lesson-1',
      page: 3,
      selection: '选中段落'
    };
    const streamed: string[] = [];
    stubSse(['完整', '回答']);
    const reply = await sendChatMessageStream({
      sessionId: session.id,
      content: '请给完整回答',
      sourceMode: 'chat',
      turnId: 'turn-normal',
      contextSnapshot,
      onDelta: (_delta, full) => streamed.push(full)
    });

    // Reviewed final text is emitted once, never raw pre-review chunks.
    expect(streamed).toEqual(['完整回答']);
    const messages = await listChatMessages(session.id);
    expect(messages).toHaveLength(2);
    const [user, assistant] = messages;
    expect(user.role).toBe('user');
    expect(user.turnId).toBe('turn-normal');
    expect(user.contextSnapshot).toEqual(contextSnapshot);
    expect(assistant.role).toBe('assistant');
    expect(assistant.id).toBe(reply.id);
    expect(assistant.turnId).toBe('turn-normal');
    expect(assistant.status).toBe('complete');
    expect(assistant.content).toBe('完整回答');

    // Without an explicit turnId the core generates one stable id for both rows.
    stubSse(['第二次回答']);
    await sendChatMessageStream({
      sessionId: session.id,
      content: '再回答一次',
      sourceMode: 'chat'
    });
    const nextMessages = await listChatMessages(session.id);
    expect(nextMessages).toHaveLength(4);
    expect(nextMessages[2].turnId).toBeTruthy();
    expect(nextMessages[2].turnId).toBe(nextMessages[3].turnId);
  });

  it('keeps partial text on abort, marks cancelled, rethrows aborted, and updates on same-turnId retry', async () => {
    const session = await createChatSession({
      origin: 'ice',
      originContext: { route: '#/ice', title: 'Ice 浮窗' }
    });
    const abort = new AbortController();
    vi.stubGlobal('fetch', vi.fn(async () => makeAbortAfterPartialResponse('已经生成的部分', abort)));
    let caught: unknown;
    try {
      await sendChatMessageStream({
        sessionId: session.id,
        content: '请生成一段长回答',
        sourceMode: 'chat',
        turnId: 'turn-abort',
        contextSnapshot: { route: '#/ice', title: 'Ice 浮窗' },
        signal: abort.signal
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toMatchObject({ code: 'aborted' });

    const messages = await listChatMessages(session.id);
    expect(messages).toHaveLength(2);
    const user = messages.find((message) => message.role === 'user')!;
    const assistant = messages.find((message) => message.role === 'assistant')!;
    expect(messages.filter((message) => message.role === 'user')).toHaveLength(1);
    expect(user.turnId).toBe('turn-abort');
    expect(user.contextSnapshot).toEqual({ route: '#/ice', title: 'Ice 浮窗' });
    expect(assistant.turnId).toBe('turn-abort');
    expect(assistant.status).toBe('cancelled');
    expect(assistant.content).toBe('已经生成的部分');

    // Retrying the same turn updates the existing cancelled row instead of inserting duplicates.
    stubSse(['重试后的完整回答']);
    const retried = await sendChatMessageStream({
      sessionId: session.id,
      content: '请生成一段长回答',
      sourceMode: 'chat',
      turnId: 'turn-abort',
      contextSnapshot: { route: '#/ice', title: 'Ice 浮窗' }
    });
    const afterRetry = await listChatMessages(session.id);
    expect(afterRetry).toHaveLength(2);
    expect(afterRetry.filter((message) => message.role === 'user')).toHaveLength(1);
    expect(afterRetry.filter((message) => message.role === 'assistant')).toHaveLength(1);
    expect(afterRetry[1].id).toBe(assistant.id);
    expect(afterRetry[1].turnId).toBe('turn-abort');
    expect(afterRetry[1].status).toBe('complete');
    expect(afterRetry[1].content).toBe('重试后的完整回答');
    expect(retried.id).toBe(assistant.id);
    expect(await db.inquiries.where('sessionId').equals(session.id).count()).toBe(1);
    expect(await db.timelineEvents.where('type').equals('chat_asked').count()).toBe(1);
  });

  it('saves failed partial text when generation errors, but saves nothing extra without partial text', async () => {
    const session = await createChatSession({
      origin: 'ice',
      originContext: { route: '#/ice', title: 'Ice 浮窗' }
    });
    vi.stubGlobal('fetch', vi.fn(async () => makePartialFailureResponse('出错前的部分')));
    await expect(sendChatMessageStream({
      sessionId: session.id,
      content: '会失败的问题',
      sourceMode: 'chat',
      turnId: 'turn-failed'
    })).rejects.toMatchObject({ code: 'http' });

    const messages = await listChatMessages(session.id);
    expect(messages).toHaveLength(2);
    const assistant = messages.find((message) => message.role === 'assistant')!;
    expect(assistant.status).toBe('failed');
    expect(assistant.content).toBe('出错前的部分');
    expect(assistant.turnId).toBe('turn-failed');
    expect(messages.filter((message) => message.role === 'user')).toHaveLength(1);

    // A failure before any streamed text leaves only the persisted user question.
    vi.stubGlobal('fetch', vi.fn(async () => new Response('server down', {
      status: 500,
      headers: { 'Content-Type': 'text/plain' }
    })));
    await expect(sendChatMessageStream({
      sessionId: session.id,
      content: '没有任何正文就失败',
      sourceMode: 'chat',
      turnId: 'turn-failed-empty'
    })).rejects.toMatchObject({ code: 'http' });
    const afterEmptyFailure = await listChatMessages(session.id);
    expect(afterEmptyFailure).toHaveLength(3);
    expect(afterEmptyFailure.at(-1)).toMatchObject({
      role: 'user',
      turnId: 'turn-failed-empty'
    });
    expect(afterEmptyFailure.some((message) => message.turnId === 'turn-failed-empty' && message.role === 'assistant'))
      .toBe(false);
  });

  it('reviews direct chat replies before emitting and persisting them', async () => {
    const session = await createChatSession({ origin: 'ice' });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(makeSseResponse(['结果是 \\frac{1}{2} \uFFFD']))
      .mockResolvedValueOnce(Response.json({
        choices: [{ message: { content: '结果是 $\\frac{1}{2}$' }, finish_reason: 'stop' }]
      }));
    vi.stubGlobal('fetch', fetchMock);
    const streamed: string[] = [];
    const reply = await sendChatMessageStream({
      sessionId: session.id,
      content: '算一下',
      sourceMode: 'chat',
      onDelta: (_delta, full) => streamed.push(full)
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(reply.content).toBe('结果是 $\\frac{1}{2}$');
    expect(streamed).toEqual(['结果是 $\\frac{1}{2}$']);
    const assistant = (await listChatMessages(session.id)).find((message) => message.role === 'assistant');
    expect(assistant?.content).toBe('结果是 $\\frac{1}{2}$');
  });

  it('never masks the original error when saving partial text fails', async () => {
    const session = await createChatSession({ origin: 'ice' });
    const abort = new AbortController();
    vi.stubGlobal('fetch', vi.fn(async () => makeAbortAfterPartialResponse('将被丢弃的部分', abort)));
    const originalAdd = db.chatMessages.add.bind(db.chatMessages);
    vi.spyOn(db.chatMessages, 'add').mockImplementation(((message: ChatMessage, key?: string) => {
      if (message.role === 'assistant') {
        return Promise.reject(new Error('磁盘写入失败'));
      }
      return originalAdd(message, key);
    }) as unknown as typeof db.chatMessages.add);

    await expect(sendChatMessageStream({
      sessionId: session.id,
      content: '部分正文不能拖垮原始错误',
      sourceMode: 'chat',
      turnId: 'turn-partial-save-fail',
      signal: abort.signal
    })).rejects.toMatchObject({ code: 'aborted' });
    const messages = await listChatMessages(session.id);
    expect(messages).toHaveLength(1);
    expect(messages[0].role).toBe('user');
  });
});

describe('retry idempotency', () => {
  it('retries the same turnId without duplicating the user row or an already committed study tool write', async () => {
    const space = await createSpace({ name: '高等数学', category: 'math' });
    const lesson = await createLesson({ spaceId: space.id, title: '第 1 讲' });
    await confirmLessonNotes(
      lesson.id,
      '## 极限\n- 夹逼准则可用于证明极限。\n- 重要极限：sin x / x 趋于 1。\n'.repeat(6)
    );
    const session = await createChatSession({
      spaceId: space.id,
      lessonId: lesson.id,
      sourceMode: 'chat',
      origin: 'companion'
    });

    const responses = () => {
      let call = 0;
      return vi.fn(async () => {
        const content = call++ === 0
          ? '[[学习工具:{"tool":"make_card","args":{"front":"重试不重复卡","back":"夹逼准则答案"}}]]'
          : '闪卡已创建。';
        return Response.json({ choices: [{ message: { content }, finish_reason: 'stop' }] });
      });
    };

    let failAssistantOnce = true;
    const originalAdd = db.chatMessages.add.bind(db.chatMessages);
    vi.spyOn(db.chatMessages, 'add').mockImplementation(((message: ChatMessage, key?: string) => {
      if (failAssistantOnce && message.role === 'assistant') {
        failAssistantOnce = false;
        return Promise.reject(new Error('assistant save failure'));
      }
      return originalAdd(message, key);
    }) as unknown as typeof db.chatMessages.add);

    vi.stubGlobal('fetch', responses());
    await expect(sendChatMessageStream({
      sessionId: session.id,
      spaceId: space.id,
      lessonId: lesson.id,
      content: '做一张闪卡',
      sourceMode: 'chat',
      turnId: 'turn-tool-retry'
    })).rejects.toThrow('assistant save failure');

    const cardsAfterFailure = await listFlashcards();
    expect(cardsAfterFailure).toHaveLength(1);
    const firstCardId = cardsAfterFailure[0].id;
    const messagesAfterFailure = await listChatMessages(session.id);
    expect(messagesAfterFailure).toHaveLength(1);
    expect(messagesAfterFailure[0]).toMatchObject({
      role: 'user',
      turnId: 'turn-tool-retry'
    });
    const firstUserId = messagesAfterFailure[0].id;

    vi.stubGlobal('fetch', responses());
    const reply = await sendChatMessageStream({
      sessionId: session.id,
      spaceId: space.id,
      lessonId: lesson.id,
      content: '做一张闪卡',
      sourceMode: 'chat',
      turnId: 'turn-tool-retry'
    });
    const messages = await listChatMessages(session.id);
    expect(messages).toHaveLength(2);
    expect(messages.filter((message) => message.role === 'user')).toHaveLength(1);
    expect(messages.find((message) => message.role === 'user')?.id).toBe(firstUserId);
    expect(messages[1]).toMatchObject({
      id: reply.id,
      role: 'assistant',
      status: 'complete',
      turnId: 'turn-tool-retry'
    });
    expect(await listFlashcards()).toHaveLength(1);
    const cardResult = reply.studyResults?.find((result) => result.kind === 'card');
    expect(cardResult && cardResult.kind === 'card' ? cardResult.id : '').toBe(firstCardId);
    expect(await db.inquiries.where('sessionId').equals(session.id).count()).toBe(1);
  });
});
