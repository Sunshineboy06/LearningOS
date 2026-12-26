import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as lib from '../index';
import { db } from '../db';
import { iceTasksChanged } from '../events';
import { internalPrefix } from '../storage/api';
import * as turn from './turn';
import {
  cancelBackgroundTask,
  computeNextBackgroundRunAt,
  listBackgroundTasks,
  runBackgroundCapability,
  scheduleBackgroundTask,
  startIceBackgroundRunner,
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
  vi.useRealTimers();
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
  expect(await db.notifications.get(`background:${task.id}`)).toBeUndefined();
});

const completed = { ok: true, content: '完成', steps: [], metrics: { durationMs: 1, requests: 1, toolCalls: 0 } };

it('rejects navigation and authorization through a per-turn background handler', async () => {
  const run = vi.spyOn(turn, 'runIceTurn').mockResolvedValue(completed);
  await scheduleBackgroundTask({ prompt: '整理', runAt: Date.now() });
  await tickIceBackgroundTasks();
  const { ui } = run.mock.calls[0][0];
  expect(await ui?.({ type: 'navigate', target: 'today' })).toMatchObject({ ok: false });
  expect(await ui?.({ type: 'request_authorization' })).toMatchObject({ ok: false, approved: false });
});

it('fails and notifies after ten minutes even if the turn ignores abort', async () => {
  const task = await scheduleBackgroundTask({ prompt: '耗时任务', runAt: Date.now() });
  const run = vi.spyOn(turn, 'runIceTurn').mockImplementation(() => new Promise(() => {}));
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const tick = tickIceBackgroundTasks();
  await vi.waitFor(() => expect(run).toHaveBeenCalledOnce());
  await vi.advanceTimersByTimeAsync(600_000);
  expect(run.mock.calls[0][0].signal?.aborted).toBe(true);
  expect((await tick)[0]).toMatchObject({ status: 'failed', error: expect.stringContaining('超时') });
  expect(await db.notifications.get(`background:${task.id}`)).toMatchObject({
    level: 'warning', message: expect.stringContaining('超时')
  });
});

it('recovers interrupted tasks on startup without replaying them', async () => {
  const task = await scheduleBackgroundTask({ prompt: '中断任务', runAt: Date.now() });
  await db.metadata.put({ key: internalPrefix + 'ice-background-tasks',
    value: JSON.stringify([{ ...task, status: 'running', startedAt: Date.now() }]) });
  const run = vi.spyOn(turn, 'runIceTurn').mockResolvedValue(completed);
  const stop = startIceBackgroundRunner();
  try {
    await vi.waitFor(async () => expect((await listBackgroundTasks())[0]).toMatchObject({
      status: 'failed', finishedAt: expect.any(Number), error: expect.stringContaining('中断')
    }));
    expect(run).not.toHaveBeenCalled();
  } finally {
    stop();
  }
});

it('lets same-tick and later tasks finish while a live task stays in flight exactly once', async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const run = vi.spyOn(turn, 'runIceTurn').mockImplementation(async input => {
    if (input.content === '慢') await gate;
    return completed;
  });
  const now = Date.now();
  const slow = await scheduleBackgroundTask({ prompt: '慢', runAt: now - 1 });
  const fast = await scheduleBackgroundTask({ prompt: '快', runAt: now });
  const later = await scheduleBackgroundTask({ prompt: '稍后', runAt: now + 60_000 });
  const tick = tickIceBackgroundTasks(now);
  const status = async (id: string) => (await listBackgroundTasks()).find(t => t.id === id)?.status;
  try {
    await vi.waitFor(async () => expect(await status(fast.id)).toBe('done'));
    const fresh = await scheduleBackgroundTask({ prompt: '启动时到期', runAt: Date.now() });
    const stop = startIceBackgroundRunner();
    try {
      await vi.waitFor(async () => expect(await status(fresh.id)).toBe('done'));
      expect(await status(slow.id)).toBe('running');
    } finally {
      stop();
    }
    await tickIceBackgroundTasks(later.runAt);
    expect(await status(later.id)).toBe('done');
    expect(await status(slow.id)).toBe('running');
  } finally {
    release();
    await tick;
  }
  expect(run).toHaveBeenCalledTimes(4);
  expect(await status(slow.id)).toBe('done');
});

it('reschedules daily recurring tasks across day and month boundaries on both success and failure, and stops permanently when cancelled', async () => {
  const start = new Date(2026, 11, 31, 23, 30, 0, 0).getTime(); // 2026-12-31 23:30 local
  let callIndex = 0;
  const run = vi.spyOn(turn, 'runIceTurn').mockImplementation(async () => {
    callIndex++;
    if (callIndex === 1) return { ...completed, content: '第一次每日汇总完成' };
    return {
      ok: false,
      content: '',
      steps: [],
      metrics: { durationMs: 2, requests: 1, toolCalls: 0 },
      error: { ok: false, code: 'ai_error', message: '网络暂时不可用', recoverable: true, suggestions: [] }
    };
  });

  const scheduled = await lib.executeIceTool({
    name: 'background.schedule',
    args: {
      title: '每日晚间复盘',
      prompt: '总结今日错题与复习计划',
      runAt: '2026-12-31T23:30:00',
      recurrence: 'daily'
    }
  });
  expect(scheduled).toMatchObject({ ok: true, data: { status: 'scheduled', recurrence: 'daily' } });
  const id = (scheduled as { data: { id: string } }).data.id;

  // First run succeeds -> should reschedule to 2027-01-01 23:30
  await tickIceBackgroundTasks(start + 1000);
  const afterFirst = (await listBackgroundTasks()).find((t) => t.id === id)!;
  expect(afterFirst.status).toBe('scheduled');
  expect(afterFirst.recurrence).toBe('daily');
  expect(afterFirst.runCount).toBe(1);
  expect(afterFirst.lastStatus).toBe('done');
  expect(afterFirst.lastResult).toContain('第一次每日汇总完成');
  expect(afterFirst.lastRunAt).toBeGreaterThan(0);
  const nextDay = new Date(afterFirst.runAt);
  expect(nextDay.getFullYear()).toBe(2027);
  expect(nextDay.getMonth()).toBe(0);
  expect(nextDay.getDate()).toBe(1);
  expect(nextDay.getHours()).toBe(23);
  expect(nextDay.getMinutes()).toBe(30);

  // Second run fails -> still keeps scheduled for 2027-01-02 23:30 and records lastError
  await tickIceBackgroundTasks(afterFirst.runAt + 1000);
  const afterSecond = (await listBackgroundTasks()).find((t) => t.id === id)!;
  expect(afterSecond.status).toBe('scheduled');
  expect(afterSecond.runCount).toBe(2);
  expect(afterSecond.lastStatus).toBe('failed');
  expect(afterSecond.lastError).toContain('网络暂时不可用');
  expect(new Date(afterSecond.runAt).getDate()).toBe(2);

  // Cancel stops recurrence permanently
  const cancelled = await lib.executeIceTool({ name: 'background.cancel', args: { id } });
  expect(cancelled).toMatchObject({ ok: true, data: { id, status: 'cancelled' } });
  await tickIceBackgroundTasks(afterSecond.runAt + 10 * 24 * 60 * 60 * 1000);
  expect(run).toHaveBeenCalledTimes(2);
  expect((await listBackgroundTasks()).find((t) => t.id === id)?.status).toBe('cancelled');
});

it('aligns weekly recurring tasks by weekday and advances cleanly across weeks', async () => {
  // 2026-12-26 is Saturday (weekday 6); schedule weekly on Monday (weekday 1) at 08:15
  const baseNow = new Date(2026, 11, 26, 9, 0, 0, 0).getTime();
  const task = await scheduleBackgroundTask({
    title: '每周一备考盘点',
    prompt: '盘点本周备考进度',
    runAt: new Date(2026, 11, 26, 8, 15, 0, 0).getTime() + 24 * 60 * 60 * 1000, // Sunday 08:15
    recurrence: 'weekly',
    weekday: 1,
    now: baseNow
  });
  const firstRun = new Date(task.runAt);
  expect(firstRun.getDay()).toBe(1); // Monday 2026-12-28
  expect(firstRun.getDate()).toBe(28);
  expect(firstRun.getHours()).toBe(8);
  expect(firstRun.getMinutes()).toBe(15);

  vi.spyOn(turn, 'runIceTurn').mockResolvedValue({ ...completed, content: '周报已整理' });
  await tickIceBackgroundTasks(task.runAt + 1000);
  const updated = (await listBackgroundTasks()).find((t) => t.id === task.id)!;
  expect(updated.status).toBe('scheduled');
  const nextWeek = new Date(updated.runAt);
  expect(nextWeek.getDay()).toBe(1); // Monday 2027-01-04
  expect(nextWeek.getFullYear()).toBe(2027);
  expect(nextWeek.getMonth()).toBe(0);
  expect(nextWeek.getDate()).toBe(4);
});

it('streams live progress updates during background execution while still rejecting UI actions', async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const observedSnapshots: Array<{ stepLabel?: string; completedSteps?: number; elapsedMs?: number }> = [];
  let uiCheckOk = true;

  vi.spyOn(turn, 'runIceTurn').mockImplementation(async (input) => {
    const navReceipt = await input.ui?.({ type: 'navigate', target: 'today' });
    const authReceipt = await input.ui?.({ type: 'request_authorization' });
    uiCheckOk = navReceipt?.ok === false && authReceipt?.ok === false && authReceipt?.approved === false;

    input.onEvent?.({ type: 'thinking' });
    input.onEvent?.({
      type: 'step',
      step: { id: 's1', name: 'courses.list', title: '列出课程', status: 'running' }
    });
    input.onEvent?.({
      type: 'step_progress',
      id: 's1',
      progress: { label: '正在读取 3 门课程资料', current: 1, total: 3 }
    });
    input.onEvent?.({
      type: 'step',
      step: { id: 's1', name: 'courses.list', title: '列出课程', status: 'done', result: { ok: true, data: [] } }
    });
    input.onEvent?.({ type: 'delta', delta: '已完成课程盘点。' });
    await gate;
    return { ...completed, content: '已完成课程盘点。' };
  });

  let taskId = '';
  const unsub = iceTasksChanged.subscribe(() => {
    void listBackgroundTasks().then((list) => {
      const current = list.find((t) => t.id === taskId);
      if (current?.progress) {
        observedSnapshots.push({
          stepLabel: current.progress.stepLabel,
          completedSteps: current.progress.completedSteps,
          elapsedMs: current.progress.elapsedMs
        });
      }
    });
  });

  try {
    const task = await scheduleBackgroundTask({ title: '进度测试', prompt: '盘点课程', runAt: Date.now() });
    taskId = task.id;
    const tickPromise = tickIceBackgroundTasks();
    await vi.waitFor(async () => {
      const current = (await listBackgroundTasks()).find((t) => t.id === taskId);
      expect(current?.status).toBe('running');
      expect(current?.progress?.completedSteps).toBe(1);
      expect(current?.progress?.stepLabel).toBeTruthy();
      expect(typeof current?.progress?.elapsedMs).toBe('number');
    });
    release();
    await tickPromise;
    expect(uiCheckOk).toBe(true);
    expect(observedSnapshots.length).toBeGreaterThan(0);
    const doneTask = (await listBackgroundTasks()).find((t) => t.id === taskId)!;
    expect(doneTask.status).toBe('done');
    expect(doneTask.progress).toBeUndefined();
    const notif = await db.notifications.get(`background:${taskId}`);
    expect(notif?.actionRoute).toBe('#/notifications?tab=tasks');
  } finally {
    unsub();
  }
});

it('skips missed past occurrences after multi-day downtime and rejects invalid recurrence/weekday inputs', async () => {
  // Task originally scheduled for Dec 26 08:00; device comes back Dec 29 10:00 -> next daily is Dec 30 08:00
  const original = new Date(2026, 11, 26, 8, 0, 0, 0).getTime();
  const resumedNow = new Date(2026, 11, 29, 10, 0, 0, 0).getTime();
  const nextDaily = computeNextBackgroundRunAt({ runAt: original, recurrence: 'daily' }, resumedNow);
  expect(nextDaily).toBeDefined();
  const nextDate = new Date(nextDaily!);
  expect(nextDate.getDate()).toBe(30);
  expect(nextDate.getHours()).toBe(8);
  expect(nextDate.getMinutes()).toBe(0);

  expect(
    await runBackgroundCapability('background.schedule', {
      prompt: '整理错题',
      delayMinutes: 10,
      recurrence: 'hourly'
    })
  ).toMatchObject({ ok: false, code: 'invalid_input' });

  expect(
    await runBackgroundCapability('background.schedule', {
      prompt: '整理错题',
      delayMinutes: 10,
      recurrence: 'weekly',
      weekday: 9
    })
  ).toMatchObject({ ok: false, code: 'invalid_input' });
});
