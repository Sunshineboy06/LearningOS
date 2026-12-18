import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createChatSession,
  createChatSubSession,
  getChatSession,
  listChatMessages,
  onChatChanged,
  withdrawChatMessage
} from './chat';
import { db } from './db';
import { createInquiry } from './inquiries';

beforeEach(async () => {
  localStorage.clear();
  await db.open();
});

afterEach(async () => {
  localStorage.clear();
  await Promise.all([
    db.chatSessions.clear(),
    db.chatMessages.clear(),
    db.inquiries.clear(),
    db.timelineEvents.clear()
  ]);
});

describe('withdrawChatMessage', () => {
  it('removes the target message and everything after it, including deep-dive children, linked inquiries and stale timeline rows', async () => {
    const session = await createChatSession({ spaceId: 'space-1', sourceMode: 'chat' });
    await db.chatMessages.bulkAdd([
      { id: 'u1', sessionId: session.id, role: 'user', content: '第一问', createdAt: 1 },
      { id: 'a1', sessionId: session.id, role: 'assistant', content: '第一答', createdAt: 2 },
      { id: 'u2', sessionId: session.id, role: 'user', content: '第二问', createdAt: 3 },
      { id: 'a2', sessionId: session.id, role: 'assistant', content: '第二答', createdAt: 4 },
      { id: 'u3', sessionId: session.id, role: 'user', content: '第三问', createdAt: 5 }
    ]);

    const child = await createChatSubSession({
      parentSessionId: session.id,
      parentMessageId: 'a2',
      quote: '第二答'
    });
    await db.chatMessages.add({
      id: 'cu1',
      sessionId: child.id,
      role: 'user',
      content: '深究里的追问',
      createdAt: 6
    });

    const q1 = await createInquiry({ text: '第一问', source: 'chat', sessionId: session.id, messageId: 'u1' });
    const q2 = await createInquiry({ text: '第二问', source: 'chat', sessionId: session.id, messageId: 'u2' });
    const q3 = await createInquiry({ text: '第三问', source: 'chat', sessionId: session.id, messageId: 'u3' });
    await db.timelineEvents.bulkAdd([
      { id: 't1', type: 'chat_asked', title: '第一问', entityId: 'a1', createdAt: 2 },
      { id: 't2', type: 'chat_asked', title: '第二问', entityId: 'a2', createdAt: 4 },
      { id: 't3', type: 'chat_asked', title: '深究', entityId: 'ca-child', createdAt: 7 }
    ]);
    await db.chatMessages.add({
      id: 'ca-child',
      sessionId: child.id,
      role: 'assistant',
      content: '深究回答',
      createdAt: 7
    });
    await db.timelineEvents.add({
      id: 't-child',
      type: 'chat_asked',
      title: '深究',
      entityId: 'ca-child',
      createdAt: 7
    });

    const listener = vi.fn();
    const unsub = onChatChanged(listener);
    try {
      const result = await withdrawChatMessage('u2');
      expect(result.removedMessageIds.sort()).toEqual(['a2', 'ca-child', 'cu1', 'u2', 'u3'].sort());
      expect(result.removedSessionIds).toEqual([child.id]);
      expect(result.removedInquiryIds.sort()).toEqual([q2.id, q3.id].sort());
      expect(listener).toHaveBeenCalledTimes(1);

      expect((await listChatMessages(session.id)).map((m) => m.id)).toEqual(['u1', 'a1']);
      expect(await getChatSession(child.id)).toBeUndefined();
      expect(await listChatMessages(child.id)).toEqual([]);

      expect((await db.inquiries.get(q1.id))?.deletedAt).toBeUndefined();
      expect((await db.inquiries.get(q2.id))?.deletedAt).toBeTypeOf('number');
      expect((await db.inquiries.get(q3.id))?.deletedAt).toBeTypeOf('number');

      const events = await db.timelineEvents.where('type').equals('chat_asked').toArray();
      expect(events.map((e) => e.id)).toEqual(['t1']);
    } finally {
      unsub();
    }
  });

  it('only withdraws messages sent by the user and reports missing messages', async () => {
    const session = await createChatSession({ sourceMode: 'chat' });
    await db.chatMessages.bulkAdd([
      { id: 'u1', sessionId: session.id, role: 'user', content: '问', createdAt: 1 },
      { id: 'a1', sessionId: session.id, role: 'assistant', content: '答', createdAt: 2 }
    ]);

    await expect(withdrawChatMessage('a1')).rejects.toThrow('只能撤回自己发送的问题');
    await expect(withdrawChatMessage('missing')).rejects.toThrow('找不到要撤回的消息');
    expect((await listChatMessages(session.id)).map((m) => m.id)).toEqual(['u1', 'a1']);
  });
});
