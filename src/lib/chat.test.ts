import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Dexie from 'dexie';
import { setAiSettings } from './ai';
import { createArticle } from './articles';
import {
  chatMessageToFlashcard,
  createChatSession,
  deleteChatSession,
  getOrCreateArticleChatSession,
  listChatMessages,
  listChatSessions,
  onChatChanged,
  retrieveMaterialCitations,
  sendChatMessageStream
} from './chat';
import { db } from './db';
import { getFlashcard } from './flashcards';

function makeSseResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const delta of chunks) {
        const line = `data: ${JSON.stringify({ choices: [{ delta: { content: delta } }] })}\n\n`;
        controller.enqueue(encoder.encode(line));
      }
      controller.enqueue(encoder.encode('data: [DONE]\n\n'));
      controller.close();
    }
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' }
  });
}

beforeEach(async () => {
  localStorage.clear();
  setAiSettings({
    baseUrl: 'https://api.example.com/v1',
    apiKey: 'sk-test-chat',
    model: 'gpt-chat-test'
  });
  await db.open();
});

afterEach(async () => {
  vi.unstubAllGlobals();
  localStorage.clear();
  await Promise.all([
    db.articles.clear(),
    db.articleSummaries.clear(),
    db.materialPages.clear(),
    db.chatSessions.clear(),
    db.chatMessages.clear(),
    db.memories.clear(),
    db.flashcards.clear(),
    db.timelineEvents.clear(),
    db.aiUsageLogs.clear()
  ]);
});

describe('retrieveMaterialCitations (BM25)', () => {
  it('ranks bilingual English and Chinese material pages accurately with current-page boost', async () => {
    const article = await createArticle(
      {
        title: 'Deep Learning Notes',
        kind: 'pdf',
        spaceId: 'space-dl',
        blocks: [{ type: 'p', text: 'Overview of neural networks.' }]
      },
      {
        pages: [
          {
            page: 1,
            text: 'Introduction to linear models and gradient descent optimization.',
            blocks: [{ type: 'p', text: 'Introduction to linear models and gradient descent optimization.' }]
          },
          {
            page: 2,
            text: '反向传播算法通过链式法则计算每一层的梯度，但深层网络容易出现梯度消失问题。',
            blocks: [
              { type: 'p', text: '反向传播算法通过链式法则计算每一层的梯度，但深层网络容易出现梯度消失问题。' }
            ]
          },
          {
            page: 3,
            text: 'Residual connections (ResNet) mitigate vanishing gradients during backpropagation training.',
            blocks: [
              { type: 'p', text: 'Residual connections (ResNet) mitigate vanishing gradients during backpropagation training.' }
            ]
          }
        ]
      }
    );

    const zhHits = await retrieveMaterialCitations(article.id, '反向传播为什么会出现梯度消失？', 2, 2);
    expect(zhHits).toHaveLength(1);
    expect(zhHits[0].page).toBe(2);
    expect(zhHits[0].label).toBe('第 2 页 · 第 1 段');
    expect(zhHits[0].excerpt).toContain('梯度消失');

    const enHits = await retrieveMaterialCitations(article.id, 'How does ResNet help vanishing gradients?', 3, 2);
    expect(enHits[0].page).toBe(3);
    expect(enHits[0].excerpt).toContain('Residual connections');

    // Broad query with zero lexical overlap falls back gracefully to currentPage context
    const broadHits = await retrieveMaterialCitations(article.id, '总结本页', 1, 2);
    expect(broadHits).toHaveLength(1);
    expect(broadHits[0].page).toBe(1);
  });
});

describe('read-and-ask streaming chat & flashcard conversion (R5)', () => {
  it('manages sessions, streams material-assisted answers with citations and memories, and converts replies into flashcards', async () => {
    const article = await createArticle(
      {
        title: 'Thermodynamics Primer',
        kind: 'pdf',
        spaceId: 'space-phys',
        blocks: [{ type: 'p', text: 'Entropy measures microscopic disorder in isolated systems.' }]
      },
      {
        pages: [
          {
            page: 4,
            text: 'The second law of thermodynamics states that total entropy in an isolated system never decreases.',
            blocks: [
              {
                type: 'p',
                text: 'The second law of thermodynamics states that total entropy in an isolated system never decreases.'
              }
            ]
          }
        ]
      }
    );

    const now = Date.now();
    await db.memories.add({
      id: 'mem-phys-1',
      spaceId: 'space-phys',
      category: 'preference',
      content: '讲解物理概念时先给直觉类比再给公式',
      sourceType: 'manual',
      confidence: 1,
      status: 'confirmed',
      createdAt: now,
      updatedAt: now
    });

    const listener = vi.fn();
    const unsub = onChatChanged(listener);

    try {
      const session = await getOrCreateArticleChatSession(article.id);
      const sameSession = await getOrCreateArticleChatSession(article.id);
      expect(sameSession.id).toBe(session.id);
      expect(session.spaceId).toBe('space-phys');

      const fetchMock = vi.fn(async () =>
        makeSseResponse(['根据第 4 页原文 [1]，', '孤立系统的总熵永不减少。'])
      );
      vi.stubGlobal('fetch', fetchMock);

      const streamed: string[] = [];
      const reply = await sendChatMessageStream({
        sessionId: session.id,
        articleId: article.id,
        content: 'What does the second law say about entropy?',
        sourceMode: 'material_assisted',
        currentPage: 4,
        onDelta: (_delta, full) => streamed.push(full)
      });

      expect(reply.role).toBe('assistant');
      expect(reply.content).toBe('根据第 4 页原文 [1]，孤立系统的总熵永不减少。');
      expect(reply.citations).toHaveLength(1);
      expect(reply.citations?.[0].page).toBe(4);
      expect(reply.model).toBe('gpt-chat-test');
      // Answers are buffered, reviewed and emitted once as the final text.
      expect(streamed).toEqual(['根据第 4 页原文 [1]，孤立系统的总熵永不减少。']);

      // Confirm retrieved citation and confirmed memory were injected into prompt
      const requestBody = String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body ?? '');
      expect(requestBody).toContain('second law of thermodynamics');
      expect(requestBody).toContain('先给直觉类比再给公式');

      const messages = await listChatMessages(session.id);
      expect(messages.map((m) => m.role)).toEqual(['user', 'assistant']);

      // Convert AI reply directly into a general FSRS flashcard
      const card = await chatMessageToFlashcard(reply.id, { knowledgePointId: 'kp-entropy' });
      expect(card.front).toBe('What does the second law say about entropy?');
      expect(card.back).toBe('根据第 4 页原文 [1]，孤立系统的总熵永不减少。');
      expect(card.sourceType).toBe('chat');
      expect(card.sourceId).toBe(reply.id);
      expect(card.articleId).toBe(article.id);
      expect(card.articleTitle).toBe('Thermodynamics Primer');
      expect(card.page).toBe(4);
      expect(card.spaceId).toBe('space-phys');
      expect(card.knowledgePointId).toBe('kp-entropy');
      expect(await getFlashcard(card.id)).toBeDefined();

      // General chat mode skips citations
      fetchMock.mockImplementationOnce(async () => makeSseResponse(['普通聊天回复']));
      const generalSession = await createChatSession({ spaceId: 'space-phys', sourceMode: 'chat' });
      const chatReply = await sendChatMessageStream({
        sessionId: generalSession.id,
        content: '你好，帮我规划一下复习顺序',
        sourceMode: 'chat'
      });
      expect(chatReply.citations).toBeUndefined();
      expect(await listChatSessions({ spaceId: 'space-phys' })).toHaveLength(2);

      await deleteChatSession(generalSession.id);
      expect(await listChatSessions({ spaceId: 'space-phys' })).toHaveLength(1);
      expect(await listChatMessages(generalSession.id)).toEqual([]);
      expect(listener).toHaveBeenCalled();

      const timeline = await db.timelineEvents.where('type').equals('chat_asked').toArray();
      expect(timeline).toHaveLength(2);
    } finally {
      unsub();
    }
  });

  it('does not persist orphan session or user message when AI key is not configured', async () => {
    localStorage.clear();
    await expect(
      sendChatMessageStream({
        sessionId: 'orphan-session-id',
        articleId: 'art-missing-key',
        content: 'Can you explain this?',
        sourceMode: 'material_assisted'
      })
    ).rejects.toMatchObject({ code: 'no-key' });

    expect(await db.chatSessions.get('orphan-session-id')).toBeUndefined();
    expect(await listChatMessages('orphan-session-id')).toEqual([]);
  });

  it('persists the turn when started from an already-completed Dexie transaction zone', async () => {
    const fetchMock = vi.fn(async () => makeSseResponse(['正常回复']));
    vi.stubGlobal('fetch', fetchMock);
    const session = await createChatSession({ sourceMode: 'chat' });
    let resolveLater!: () => void;
    let pending!: Promise<{ content: string }>;
    await db.transaction('rw', db.metadata, async () => {
      const gate = new Dexie.Promise<void>((resolve) => { resolveLater = resolve; });
      pending = gate.then(() => sendChatMessageStream({
        sessionId: session.id,
        content: '从旧事务环境发送',
        sourceMode: 'chat'
      }));
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    resolveLater();
    const reply = await pending;
    expect(reply.content).toBe('正常回复');
    const rows = await listChatMessages(session.id);
    expect(rows.map((row) => row.role)).toEqual(['user', 'assistant']);
    expect(rows[1]?.status).toBe('complete');
  });
});
