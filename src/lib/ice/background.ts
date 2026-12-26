import type { IceToolResult } from '../types';
import { db } from '../db';
import { notificationsChanged } from '../events';
import { internalPrefix } from '../storage/api';
import { fail } from './manifest';

export type IceBackgroundTaskStatus = 'scheduled' | 'running' | 'done' | 'failed' | 'cancelled';

export interface IceBackgroundTask {
  id: string;
  title: string;
  prompt: string;
  runAt: number;
  createdAt: number;
  updatedAt: number;
  status: IceBackgroundTaskStatus;
  startedAt?: number;
  finishedAt?: number;
  result?: string;
  error?: string;
}

const KEY = `${internalPrefix}ice-background-tasks`;
const MAX_TASKS = 50;
const MAX_PROMPT_CHARS = 4000;
const MAX_RESULT_CHARS = 20_000;
const MAX_NOTIFICATION_CHARS = 240;
const MAX_RUN_MS = 10 * 60_000;
const TICK_MS = 30_000;
const MAX_DELAY_MINUTES = 43_200;
const MAX_AHEAD_MS = 366 * 24 * 60 * 60 * 1000;

const ok = (data: unknown): IceToolResult => ({ ok: true, data });
const runningControllers = new Map<string, AbortController>();
let runnerTimer: ReturnType<typeof setInterval> | undefined;

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function normalizeTask(value: unknown): IceBackgroundTask | undefined {
  const raw = asRecord(value);
  if (!raw || typeof raw.id !== 'string' || typeof raw.title !== 'string' || typeof raw.prompt !== 'string'
    || typeof raw.runAt !== 'number' || typeof raw.createdAt !== 'number' || typeof raw.updatedAt !== 'number') return undefined;
  const status = raw.status;
  if (status !== 'scheduled' && status !== 'running' && status !== 'done' && status !== 'failed' && status !== 'cancelled') return undefined;
  return {
    id: raw.id,
    title: raw.title.slice(0, 80),
    prompt: raw.prompt.slice(0, MAX_PROMPT_CHARS),
    runAt: raw.runAt,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    status,
    ...(typeof raw.startedAt === 'number' ? { startedAt: raw.startedAt } : {}),
    ...(typeof raw.finishedAt === 'number' ? { finishedAt: raw.finishedAt } : {}),
    ...(typeof raw.result === 'string' ? { result: raw.result.slice(0, MAX_RESULT_CHARS) } : {}),
    ...(typeof raw.error === 'string' ? { error: raw.error.slice(0, 2000) } : {})
  };
}

async function readTasks(): Promise<IceBackgroundTask[]> {
  try {
    const row = await db.metadata.get(KEY);
    if (!row?.value) return [];
    const parsed = JSON.parse(row.value) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizeTask).filter((task): task is IceBackgroundTask => Boolean(task));
  } catch {
    return [];
  }
}

async function writeTasks(tasks: IceBackgroundTask[]): Promise<void> {
  const trimmed = [...tasks].sort((a, b) => b.createdAt - a.createdAt).slice(0, MAX_TASKS);
  await db.metadata.put({ key: KEY, value: JSON.stringify(trimmed) });
}

async function updateTasks(mutator: (tasks: IceBackgroundTask[]) => IceBackgroundTask[]): Promise<IceBackgroundTask[]> {
  let next: IceBackgroundTask[] = [];
  await db.transaction('rw', db.metadata, async () => {
    next = mutator(await readTasks());
    await writeTasks(next);
  });
  return next;
}

async function recoverInterruptedTasks(): Promise<void> {
  const interrupted: IceBackgroundTask[] = [];
  const now = Date.now();
  const message = '上次运行中断，请核对任务进度后再决定是否重新安排。';
  await db.transaction('rw', db.metadata, async () => {
    const tasks = await readTasks();
    for (const task of tasks) {
      // A previous run may already have performed writes. Never replay it automatically.
      if (task.status !== 'running' || runningControllers.has(task.id)) continue;
      task.status = 'failed';
      task.updatedAt = task.finishedAt = now;
      task.error = message;
      interrupted.push(task);
    }
    if (interrupted.length) await writeTasks(tasks);
  });
  await Promise.all(interrupted.map(task => addTaskNotification(task, false, message)));
}

export async function listBackgroundTasks(): Promise<IceBackgroundTask[]> {
  return readTasks();
}

export interface ScheduleBackgroundInput {
  title?: string;
  prompt: string;
  runAt?: number;
  delayMinutes?: number;
  now?: number;
}

export function parseBackgroundRunAt(raw: unknown): number | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const normalized = raw.trim().replace(' ', 'T');
  const parsed = new Date(normalized).getTime();
  return Number.isFinite(parsed) ? parsed : undefined;
}

export async function scheduleBackgroundTask(input: ScheduleBackgroundInput): Promise<IceBackgroundTask> {
  const now = input.now ?? Date.now();
  const prompt = input.prompt.trim();
  if (!prompt) throw new Error('后台任务内容不能为空');
  if (prompt.length > MAX_PROMPT_CHARS) throw new Error('后台任务内容过长');
  let runAt = input.runAt;
  if (runAt === undefined && input.delayMinutes !== undefined) {
    if (!Number.isSafeInteger(input.delayMinutes) || input.delayMinutes < 1 || input.delayMinutes > MAX_DELAY_MINUTES) {
      throw new Error('delayMinutes 需在 1 到 43200 之间');
    }
    runAt = now + input.delayMinutes * 60_000;
  }
  if (runAt === undefined || !Number.isFinite(runAt)) throw new Error('请提供 runAt 或 delayMinutes');
  if (runAt < now - 60_000) throw new Error('不能安排在过去的时间');
  if (runAt > now + MAX_AHEAD_MS) throw new Error('后台任务最多提前一年安排');
  const title = (input.title ?? '').trim().slice(0, 80) || prompt.slice(0, 30);
  const task: IceBackgroundTask = {
    id: crypto.randomUUID(),
    title,
    prompt,
    runAt,
    createdAt: now,
    updatedAt: now,
    status: 'scheduled'
  };
  await updateTasks((tasks) => [...tasks, task]);
  return task;
}

async function addTaskNotification(task: IceBackgroundTask, success: boolean, detail: string): Promise<void> {
  const message = detail.trim().slice(0, MAX_NOTIFICATION_CHARS) || (success ? '任务已完成。' : '任务未完成。');
  const now = Date.now();
  await db.notifications.put({
    id: `background:${task.id}`,
    type: 'system',
    level: success ? 'success' : 'warning',
    title: `${success ? '后台任务已完成' : '后台任务未完成'}：${task.title}`,
    message,
    read: false,
    dismissed: false,
    dedupeKey: `background:${task.id}`,
    createdAt: now
  });
  notificationsChanged.emit();
}

async function runBackgroundTask(task: IceBackgroundTask): Promise<void> {
  if (runningControllers.has(task.id)) return;
  const controller = new AbortController();
  runningControllers.set(task.id, controller);
  try {
    await claimAndRunTask(task, controller);
  } finally {
    runningControllers.delete(task.id);
  }
}

async function claimAndRunTask(task: IceBackgroundTask, controller: AbortController): Promise<void> {
  const startedAt = Date.now();
  let claimed = false;
  await updateTasks((tasks) => {
    const current = tasks.find((item) => item.id === task.id);
    if (!current || current.status !== 'scheduled') return tasks;
    claimed = true;
    current.status = 'running';
    current.startedAt = startedAt;
    current.updatedAt = startedAt;
    delete current.error;
    delete current.result;
    delete current.finishedAt;
    return tasks;
  });
  if (!claimed) return;

  const { signal } = controller;
  const timeout = new Error('后台任务执行超时（10 分钟）');
  const timer = setTimeout(() => controller.abort(timeout), MAX_RUN_MS);
  let resultText = '';
  let errorText = '';
  try {
    signal.throwIfAborted();
    const stopped = new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    const turn = import('./turn').then(({ runIceTurn }) => {
      signal.throwIfAborted();
      return runIceTurn({
        content: task.prompt,
        context: { page: 'ice', route: '#/ice', title: 'Ice' },
        sessionId: task.id,
        ui: async () => ({ ok: false, approved: false }),
        signal
      });
    });
    const out = await Promise.race([turn, stopped]);
    if (out.ok) resultText = out.content.trim();
    else errorText = out.error?.message || out.content.trim() || '后台任务未完成';
  } catch (error) {
    errorText = error instanceof Error && error.message ? error.message : '后台任务执行失败';
  } finally {
    clearTimeout(timer);
  }

  const finishedAt = Date.now();
  const timedOut = signal.reason === timeout;
  if (timedOut) errorText = timeout.message;
  let finished: IceBackgroundTask | undefined;
  await updateTasks((tasks) => {
    const current = tasks.find((item) => item.id === task.id);
    if (current?.status !== 'running') return tasks;
    if (signal.aborted && !timedOut) {
      current.status = 'cancelled';
      current.updatedAt = finishedAt;
      current.finishedAt = finishedAt;
      return tasks;
    }
    const success = !errorText && Boolean(resultText);
    current.status = success ? 'done' : 'failed';
    current.updatedAt = finishedAt;
    current.finishedAt = finishedAt;
    if (success) {
      current.result = resultText.slice(0, MAX_RESULT_CHARS);
      delete current.error;
    } else {
      current.error = (errorText || '没有可显示的结果').slice(0, 2000);
      delete current.result;
    }
    finished = { ...current };
    return tasks;
  });
  if (finished) {
    await addTaskNotification(finished, finished.status === 'done', finished.result ?? finished.error ?? '');
  }
}

/** Single-flight per task, so a slow turn cannot block the next tick. */
export async function tickIceBackgroundTasks(now = Date.now()): Promise<IceBackgroundTask[]> {
  const due = (await readTasks())
    .filter((task) => task.status === 'scheduled' && task.runAt <= now)
    .sort((a, b) => a.runAt - b.runAt);
  await Promise.all(due.map(runBackgroundTask));
  return readTasks();
}

export async function cancelBackgroundTask(id: string): Promise<IceBackgroundTask | undefined> {
  runningControllers.get(id)?.abort();
  let updated: IceBackgroundTask | undefined;
  await updateTasks((tasks) => {
    const current = tasks.find((item) => item.id === id);
    if (!current) return tasks;
    if (current.status === 'scheduled' || current.status === 'running') {
      current.status = 'cancelled';
      current.updatedAt = Date.now();
      current.finishedAt = current.updatedAt;
    }
    updated = { ...current };
    return tasks;
  });
  return updated;
}

export function startIceBackgroundRunner(): () => void {
  if (runnerTimer) {
    clearInterval(runnerTimer);
    runnerTimer = undefined;
  }
  void recoverInterruptedTasks().catch(() => {}).then(() => tickIceBackgroundTasks()).catch(() => {});
  runnerTimer = setInterval(() => {
    void tickIceBackgroundTasks().catch(() => {});
  }, TICK_MS);
  return () => {
    if (runnerTimer) {
      clearInterval(runnerTimer);
      runnerTimer = undefined;
    }
  };
}

function formatTime(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export async function runBackgroundCapability(name: string, args: Record<string, unknown>): Promise<IceToolResult> {
  if (name === 'background.schedule') {
    const prompt = typeof args.prompt === 'string' ? args.prompt.trim() : '';
    if (!prompt) return fail('invalid_input', '请提供要执行的任务内容', ['prompt']);
    if (prompt.length > MAX_PROMPT_CHARS) return fail('invalid_input', '任务内容过长', ['prompt']);
    let runAt: number | undefined;
    if (typeof args.runAt === 'string' && args.runAt.trim()) {
      runAt = parseBackgroundRunAt(args.runAt);
      if (runAt === undefined) return fail('invalid_input', 'runAt 需要是有效时间，如 2026-12-26T08:00', ['runAt']);
    } else if (args.delayMinutes !== undefined) {
      if (!Number.isSafeInteger(args.delayMinutes)) return fail('invalid_input', 'delayMinutes 需要是整数分钟', ['delayMinutes']);
      const minutes = args.delayMinutes as number;
      if (minutes < 1) return fail('invalid_input', 'delayMinutes 至少为 1', ['delayMinutes']);
      runAt = Date.now() + minutes * 60_000;
    } else {
      return fail('invalid_input', '请提供 runAt（具体时间）或 delayMinutes（多少分钟后）', ['runAt', 'delayMinutes']);
    }
    try {
      const task = await scheduleBackgroundTask({
        title: typeof args.title === 'string' ? args.title : undefined,
        prompt,
        runAt
      });
      return {
        ok: true,
        data: { id: task.id, title: task.title, runAt: task.runAt, status: task.status },
        summary: `已安排后台任务「${task.title}」，将在 ${formatTime(task.runAt)} 执行`
      };
    } catch (error) {
      return fail('invalid_input', error instanceof Error ? error.message : '无法安排后台任务');
    }
  }
  if (name === 'background.list') {
    const tasks = (await listBackgroundTasks()).sort((a, b) => b.createdAt - a.createdAt).slice(0, 20);
    return ok(tasks.map((task) => ({
      id: task.id,
      title: task.title,
      status: task.status,
      runAt: task.runAt,
      ...(task.startedAt ? { startedAt: task.startedAt } : {}),
      ...(task.finishedAt ? { finishedAt: task.finishedAt } : {}),
      ...(task.result ? { result: task.result.slice(0, 1500) } : {}),
      ...(task.error ? { error: task.error } : {})
    })));
  }
  if (name === 'background.cancel') {
    const id = typeof args.id === 'string' ? args.id.trim() : '';
    if (!id) return fail('invalid_input', '请提供任务 id', ['id']);
    const task = await cancelBackgroundTask(id);
    if (!task) return fail('not_found', '找不到这个后台任务');
    return {
      ok: true,
      data: { id: task.id, title: task.title, status: task.status },
      summary: task.status === 'cancelled' ? `已取消后台任务「${task.title}」` : `任务「${task.title}」已结束（${task.status}），无需取消`
    };
  }
  return fail('not_supported', '当前没有这个后台任务接口');
}
