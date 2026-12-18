import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAiSettings } from './ai';
import { createArticle } from './articles';
import {
  createChatSession,
  createChatSubSession,
  deleteChatSession,
  getChatSession,
  getOrCreateArticleChatSession,
  listChatMessages,
  listChatSessions,
  sendChatMessageStream
} from './chat';
import { db } from './db';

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

const fetchMock = vi.fn<typeof fetch>();

beforeEach(async () => {
  localStorage.clear();
  setAiSettings({
    baseUrl: 'https://api.example.com/v1',
    apiKey: 'sk-test-quote',
    model: 'gpt-chat-test'
  });
  await db.open();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(async () => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
  localStorage.clear();
  await Promise.all([
    db.articles.clear(),
    db.articleSummaries.clear(),
    db.materialPages.clear(),
    db.chatSessions.clear(),
    db.chatMessages.clear(),
    db.memories.clear(),
    db.inquiries.clear(),
    db.timelineEvents.clear(),
    db.aiUsageLogs.clear()
  ]);
});

describe('quoted follow-ups and deep-dive child sessions', () => {
  it('creates a child session, marks the selected parent answer, keeps session pickers on the main chat, and cascades deletion', async () => {
    const article = await createArticle({
      title: 'Thermodynamics Primer',
      kind: 'pdf',
      spaceId: 'space-phys',
      blocks: [{ type: 'p', text: 'Entropy and the second law.' }]
    });
    const parent = await createChatSession({
      articleId: article.id,
      spaceId: 'space-phys',
      sourceMode: 'material_assisted'
    });
    const answer = 'Entropy is a measure of disorder and uncertainty.\nIt always increases in an isolated system.';
    await db.chatMessages.add({
      id: 'answer-1',
      sessionId: parent.id,
      role: 'assistant',
      content: answer,
      createdAt: 10
    });

    const quoteText = 'Entropy is a measure of disorder';
    const child = await createChatSubSession({
      parentSessionId: parent.id,
      parentMessageId: 'answer-1',
      quote: quoteText,
      start: 0,
      end: quoteText.length
    });
    expect(child).toMatchObject({
      parentSessionId: parent.id,
      parentMessageId: 'answer-1',
      quote: quoteText,
      quoteStart: 0,
      quoteEnd: quoteText.length,
      articleId: article.id,
      spaceId: 'space-phys',
      sourceMode: 'material_assisted'
    });
    expect(child.title).toContain('深究：');

    const marked = await db.chatMessages.get('answer-1');
    expect(marked?.explorations).toHaveLength(1);
    expect(marked?.explorations?.[0]).toMatchObject({
      sessionId: child.id,
      messageId: 'answer-1',
      text: quoteText,
      start: 0,
      end: quoteText.length
    });

    await db.chatMessages.add({
      id: 'child-u1',
      sessionId: child.id,
      role: 'user',
      content: '为什么孤立系统里一定会增加？',
      createdAt: 20
    });
    expect((await getChatSession(child.id))?.id).toBe(child.id);
    expect(await listChatMessages(child.id)).toHaveLength(1);
    expect(await listChatSessions({ articleId: article.id })).toEqual([parent]);
    expect(await listChatSessions({ articleId: article.id, includeSubSessions: true })).toHaveLength(2);

    // A more recently updated child must not replace the main session in the reader.
    await db.chatSessions.update(child.id, { updatedAt: Date.now() + 1000 });
    expect((await getOrCreateArticleChatSession(article.id)).id).toBe(parent.id);

    await deleteChatSession(parent.id);
    expect(await db.chatSessions.get(parent.id)).toBeUndefined();
    expect(await db.chatSessions.get(child.id)).toBeUndefined();
    expect(await listChatMessages(child.id)).toEqual([]);
  });

  it('sends quoted text to the AI and keeps child prompts focused on the selected excerpt', async () => {
    const article = await createArticle({
      title: 'Thermodynamics Primer',
      kind: 'pdf',
      blocks: [{ type: 'p', text: 'Entropy and the second law.' }]
    });
    const parent = await createChatSession({ articleId: article.id, sourceMode: 'material_assisted' });
    await db.chatMessages.add({
      id: 'answer-2',
      sessionId: parent.id,
      role: 'assistant',
      content: 'A reversible process keeps entropy constant.',
      createdAt: 10
    });
    const child = await createChatSubSession({
      parentSessionId: parent.id,
      parentMessageId: 'answer-2',
      quote: 'A reversible process keeps entropy constant.'
    });

    const bodies: Array<{ messages: Array<{ role: string; content: string }> }> = [];
    fetchMock.mockImplementation(async (_url, init) => {
      bodies.push(JSON.parse(String(init?.body)));
      return makeSseResponse(['回答']);
    });

    await sendChatMessageStream({
      sessionId: parent.id,
      articleId: article.id,
      content: '那不可逆过程呢？',
      sourceMode: 'material_assisted',
      quote: { messageId: 'answer-2', text: 'A reversible process keeps entropy constant.' }
    });
    const parentMessages = await listChatMessages(parent.id);
    const quotedUser = parentMessages.find((m) => m.role === 'user');
    expect(quotedUser?.quote).toEqual({
      messageId: 'answer-2',
      text: 'A reversible process keeps entropy constant.'
    });
    const sentParent = bodies[0].messages.at(-1);
    expect(sentParent?.content).toContain('[用户引用了上一轮回答]');
    expect(sentParent?.content).toContain('A reversible process keeps entropy constant.');
    expect(sentParent?.content).toContain('那不可逆过程呢？');

    await sendChatMessageStream({
      sessionId: child.id,
      articleId: article.id,
      content: '请再举个例子',
      sourceMode: 'material_assisted',
      recordInquiry: false
    });
    const sentChildSystem = bodies[1].messages[0];
    expect(sentChildSystem.role).toBe('system');
    expect(sentChildSystem.content).toContain('深究子窗口');
    expect(sentChildSystem.content).toContain('A reversible process keeps entropy constant.');
    expect((await listChatMessages(child.id)).filter((m) => m.role === 'user')).toHaveLength(1);
  });
});
