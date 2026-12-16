import { afterEach, expect, it, vi } from 'vitest';
import { setAiSettings } from './ai';
import { createChatSession, sendChatMessageStream } from './chat-store';
import { db } from './db';
import {
  buildMemoryPromptContext, createMemory, isMemoryEnabled, listMemories, setMemoryEnabled, toggleMemoryLock,
  updateMemory
} from './memory';
import { seedCourses } from './study-fixture';

afterEach(() => {
  vi.unstubAllGlobals();
  setMemoryEnabled(true);
});

it('lets the user correct content, category and scope without changing status or lock', async () => {
  await seedCourses('m-a', 'm-b');
  const memory = await createMemory({ spaceId: 'm-a', category: 'confusion', content: '分不清条件概率', sourceType: 'chat' });
  expect(memory.status).toBe('candidate');
  await toggleMemoryLock(memory.id, true);

  const edited = await updateMemory(memory.id, { content: '  分不清 P(A|B) 和 P(B|A)  ', category: 'terminology', spaceId: 'm-b' });
  expect(edited).toMatchObject({ content: '分不清 P(A|B) 和 P(B|A)', category: 'terminology', spaceId: 'm-b', status: 'candidate' });
  expect(edited?.tags).toContain('locked');
  expect((await listMemories('m-b')).map((m) => m.id)).toEqual([memory.id]);

  expect((await updateMemory(memory.id, { spaceId: null }))?.spaceId).toBeNull();
  await expect(updateMemory(memory.id, { content: '   ' })).rejects.toThrow(/不能为空/);
  await expect(updateMemory(memory.id, { spaceId: 'no-such-course' })).rejects.toThrow(/课程/);
  await db.spaces.update('m-a', { deletedAt: 1 });
  await expect(updateMemory(memory.id, { spaceId: 'm-a' })).rejects.toThrow(/课程/);
  expect(await updateMemory('missing', { content: 'x' })).toBeUndefined();
});

it('switching memory off keeps every AI feature from receiving memories; usage is recorded when on', async () => {
  await seedCourses('m-c');
  const memory = await createMemory({ spaceId: 'm-c', category: 'preference', content: '先给直觉再给公式' });
  expect(isMemoryEnabled()).toBe(true);
  expect(await buildMemoryPromptContext('m-c')).toContain('先给直觉再给公式');

  setAiSettings({ baseUrl: 'https://example.test/v1', apiKey: 'k', model: 'm' });
  const bodies: string[] = [];
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    bodies.push(String(init.body));
    const line = `data: ${JSON.stringify({ choices: [{ delta: { content: '好的' } }] })}\n\ndata: [DONE]\n\n`;
    return new Response(new TextEncoder().encode(line), { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
  }));
  const session = await createChatSession({ spaceId: 'm-c', sourceMode: 'chat' });
  const ask = () => sendChatMessageStream({ sessionId: session.id, spaceId: 'm-c', content: '讲讲导数', sourceMode: 'chat' });

  const used = await ask();
  expect(used.memoryIds).toEqual([memory.id]);
  expect(bodies[0]).toContain('先给直觉再给公式');
  expect((await db.memories.get(memory.id))?.lastUsedAt).toBe(used.createdAt);

  setMemoryEnabled(false);
  expect(isMemoryEnabled()).toBe(false);
  expect(await buildMemoryPromptContext('m-c')).toBe('');
  const unused = await ask();
  expect(unused.memoryIds).toBeUndefined();
  expect(bodies[1]).not.toContain('先给直觉再给公式');
  // Off only stops the AI from using memories; they are still there to view and edit.
  expect(await listMemories('m-c')).toHaveLength(1);
});
