import { afterEach, beforeEach, vi } from 'vitest';
import { db } from './db';
import { setAiSettings } from './ai';

beforeEach(async () => {
  localStorage.clear();
  await db.open();
  await Promise.all(db.tables.map(t => t.clear()));
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('未设置测试响应'); }));
});

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

export function mockAI(content: unknown, status = 200) {
  setAiSettings({ baseUrl: 'https://example.test/v1', apiKey: 'test-key', model: 'default-model' });
  const text = typeof content === 'string' ? content : JSON.stringify(content);
  const requests: { model: string; messages: { role: string; content: string }[] }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
    requests.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ choices: [{ message: { content: text } }] }),
      { status, headers: { 'Content-Type': 'application/json' } });
  }));
  return requests;
}

export async function seedCourses(...ids: string[]) {
  await db.spaces.bulkPut(ids.map(id => ({
    id, name: id, status: 'active' as const, category: 'general' as const, description: '',
    createdAt: 1, updatedAt: 1, isFavorite: false
  })));
}
