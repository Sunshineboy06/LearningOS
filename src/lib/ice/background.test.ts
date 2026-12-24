import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as lib from '../index';
import { db } from '../db';
import {
  cancelBackgroundTask,
  listBackgroundTasks,
  runBackgroundCapability,
  scheduleBackgroundTask,
  tickIceBackgroundTasks
} from './background';

const settings = { baseUrl: 'http://127.0.0.1:5533/v1', apiKey: 'sk-test-only', model: 'mock' };
const context: lib.IcePageContext = { page: 'ice', route: '#/ice', title: 'Ice' };

beforeEach(async () => {
  localStorage.clear();
  await db.open();
  await Promise.all(db.tables.map((table) => table.clear()));
  lib.setAiSettings(settings);
  lib.setIcePageContext(context);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('schedules, lists and cancels a background task through Ice capabilities', async () => {
  const scheduled = await lib.executeIceTool({
    name: 'background.schedule',
    args: { title: '晚间整理', prompt: '整理今天的错题', delayMinutes: 30 }
  });
  expect(scheduled).toMatchObject({ ok: true, data: { title: '晚间整理', status: 'scheduled' } });
  const id = (scheduled as { data: { id: string } }).data.id;
  const listed = await lib.executeIceTool({ name: 'background.list', args: {} });
  expect(listed.ok).toBe(true);
  expect((listed as { data: Array<{ id: string; status: string }> }).data).toEqual(
    expect.arrayContaining([expect.objectContaining({ id, status: 'scheduled' })])
  );
  const cancelled = await lib.executeIceTool({ name: 'background.cancel', args: { id } });
  expect(cancelled).toMatchObject({ ok: true, data: { id, status: 'cancelled' } });
  expect((await listBackgroundTasks())[0].status).toBe('cancelled');
});

it('validates scheduling input and rejects past times', async () => {
  expect(await runBackgroundCapability('background.schedule', { prompt: '整理错题' })).toMatchObject({ ok: false, code: 'invalid_input' });
  expect(await runBackgroundCapability('background.schedule', { prompt: '整理错题', delayMinutes: 0 })).toMatchObject({ ok: false, code: 'invalid_input' });
  expect(await runBackgroundCapability('background.schedule', { prompt: '整理错题', runAt: '2020-01-01T08:00' })).toMatchObject({ ok: false, code: 'invalid_input' });
  expect(await runBackgroundCapability('background.schedule', { prompt: '整理错题', runAt: '不是时间' })).toMatchObject({ ok: false, code: 'invalid_input' });
  expect(await runBackgroundCapability('background.cancel', { id: 'missing' })).toMatchObject({ ok: false, code: 'not_found' });
});

it('runs a due task, stores its result and writes a notification', async () => {
  const requests: Record<string, unknown>[] = [];
  vi.stubGlobal('fetch', vi.fn(async (_url: unknown, init?: RequestInit) => {
    requests.push(JSON.parse(String(init?.body ?? '{}')));
    return Response.json({
      choices: [{ message: { content: '错题主要是极限与导数，建议今晚先练极限。' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 8, completion_tokens: 5 }
    });
  }));
  const task = await scheduleBackgroundTask({ title: '错题整理', prompt: '看看今天的错题集中在哪些知识点', delayMinutes: 1 });
  const before = await tickIceBackgroundTasks(Date.now() - 30_000);
  expect(before.find((item) => item.id === task.id)?.status).toBe('scheduled');
  const after = await tickIceBackgroundTasks(Date.now() + 120_000);
  const finished = after.find((item) => item.id === task.id);
  expect(finished?.status).toBe('done');
  expect(finished?.result).toContain('错题主要是极限与导数');
  expect(requests.length).toBeGreaterThan(0);
  const notifications = await db.notifications.toArray();
  expect(notifications.some((item) => item.title.includes('后台任务已完成：错题整理'))).toBe(true);
});

it('cancels a running task without overwriting it with a failure', async () => {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => { release = resolve; });
  vi.stubGlobal('fetch', vi.fn(async (_url: unknown, init?: RequestInit) => {
    await gate;
    if (init?.signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    return Response.json({ choices: [{ message: { content: '完成' }, finish_reason: 'stop' }] });
  }));
  const task = await scheduleBackgroundTask({ prompt: '后台整理', delayMinutes: 1, now: Date.now() - 120_000 });
  const ticking = tickIceBackgroundTasks(Date.now() + 120_000);
  for (let i = 0; i < 40 && (await listBackgroundTasks()).find((item) => item.id === task.id)?.status !== 'running'; i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  expect((await listBackgroundTasks()).find((item) => item.id === task.id)?.status).toBe('running');
  await cancelBackgroundTask(task.id);
  release();
  await ticking;
  expect((await listBackgroundTasks()).find((item) => item.id === task.id)?.status).toBe('cancelled');
});
