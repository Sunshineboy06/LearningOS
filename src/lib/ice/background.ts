import type {
  IceBackgroundRecurrence,
  IceBackgroundTask,
  IceBackgroundTaskProgress,
  IceBackgroundTaskStatus,
  IceStreamEvent,
  IceToolResult,
  ScheduleBackgroundInput
} from '../types';
import { db } from '../db';
import { iceTasksChanged, notificationsChanged } from '../events';
import { internalPrefix } from '../storage/api';
import { iceCue } from '../../iceVoiceEvents';
import { fail } from './manifest';

export type {
  IceBackgroundRecurrence,
  IceBackgroundTask,
  IceBackgroundTaskProgress,
  IceBackgroundTaskStatus,
  ScheduleBackgroundInput
};

const KEY = `${internalPrefix}ice-background-tasks`;
const MAX_TASKS = 50;
const MAX_PROMPT_CHARS = 4000;
const MAX_RESULT_CHARS = 20_000;
const MAX_NOTIFICATION_CHARS = 240;
const MAX_RUN_MS = 10 * 60_000;
const TICK_MS = 30_000;
const MAX_DELAY_MINUTES = 43_200;
const MAX_AHEAD_MS = 366 * 24 * 60 * 60 * 1000;
const PROGRESS_PERSIST_INTERVAL_MS = 800;
const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;

const ok = (data: unknown): IceToolResult => ({ ok: true, data });
const runningControllers = new Map<string, AbortController>();
const liveProgress = new Map<string, IceBackgroundTaskProgress>();
let runnerTimer: ReturnType<typeof setInterval> | undefined;
let recentBackgroundSuccesses: number[] = [];

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function normalizeRecurrence(value: unknown): IceBackgroundRecurrence | undefined {
  if (value === 'once' || value === 'daily' || value === 'weekly') return value;
  return undefined;
}

function normalizeWeekday(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 6) return value;
  return undefined;
}

function normalizeProgress(value: unknown): IceBackgroundTaskProgress | undefined {
  const raw = asRecord(value);
  if (!raw || typeof raw.stepLabel !== 'string' || typeof raw.completedSteps !== 'number'
    || typeof raw.elapsedMs !== 'number' || typeof raw.updatedAt !== 'number') return undefined;
  return {
    stepLabel: raw.stepLabel.slice(0, 120),
    completedSteps: Math.max(0, Math.floor(raw.completedSteps)),
    ...(typeof raw.totalSteps === 'number' && Number.isFinite(raw.totalSteps) && raw.totalSteps > 0
      ? { totalSteps: Math.floor(raw.totalSteps) }
      : {}),
    elapsedMs: Math.max(0, Math.floor(raw.elapsedMs)),
    updatedAt: raw.updatedAt
  };
}

function normalizeTask(value: unknown): IceBackgroundTask | undefined {
  const raw = asRecord(value);
  if (!raw || typeof raw.id !== 'string' || typeof raw.title !== 'string' || typeof raw.prompt !== 'string'
    || typeof raw.runAt !== 'number' || typeof raw.createdAt !== 'number' || typeof raw.updatedAt !== 'number') return undefined;
  const status = raw.status;
  if (status !== 'scheduled' && status !== 'running' && status !== 'done' && status !== 'failed' && status !== 'cancelled') return undefined;
  const recurrence = normalizeRecurrence(raw.recurrence);
  const weekday = normalizeWeekday(raw.weekday);
  const lastStatus = raw.lastStatus === 'done' || raw.lastStatus === 'failed' ? raw.lastStatus : undefined;
  const progress = status === 'running' ? normalizeProgress(raw.progress) : undefined;
  return {
    id: raw.id,
    title: raw.title.slice(0, 80),
    prompt: raw.prompt.slice(0, MAX_PROMPT_CHARS),
    runAt: raw.runAt,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
    status,
    ...(recurrence ? { recurrence } : {}),
    ...(weekday !== undefined ? { weekday } : {}),
    ...(typeof raw.startedAt === 'number' ? { startedAt: raw.startedAt } : {}),
    ...(typeof raw.finishedAt === 'number' ? { finishedAt: raw.finishedAt } : {}),
    ...(typeof raw.result === 'string' ? { result: raw.result.slice(0, MAX_RESULT_CHARS) } : {}),
    ...(typeof raw.error === 'string' ? { error: raw.error.slice(0, 2000) } : {}),
    ...(typeof raw.lastRunAt === 'number' ? { lastRunAt: raw.lastRunAt } : {}),
    ...(lastStatus ? { lastStatus } : {}),
    ...(typeof raw.lastResult === 'string' ? { lastResult: raw.lastResult.slice(0, MAX_RESULT_CHARS) } : {}),
    ...(typeof raw.lastError === 'string' ? { lastError: raw.lastError.slice(0, 2000) } : {}),
    ...(typeof raw.runCount === 'number' && Number.isFinite(raw.runCount) && raw.runCount >= 0
      ? { runCount: Math.floor(raw.runCount) }
      : {}),
    ...(progress ? { progress } : {})
  };
}

function isRecurring(recurrence?: IceBackgroundRecurrence): boolean {
  return recurrence === 'daily' || recurrence === 'weekly';
}

function alignWeeklyRunAt(runAt: number, weekday: number, minTime: number): number {
  const anchor = new Date(runAt);
  const candidate = new Date(
    anchor.getFullYear(),
    anchor.getMonth(),
    anchor.getDate(),
    anchor.getHours(),
    anchor.getMinutes(),
    anchor.getSeconds(),
    anchor.getMilliseconds()
  );
  const diff = (weekday - candidate.getDay() + 7) % 7;
  if (diff > 0) candidate.setDate(candidate.getDate() + diff);
  while (candidate.getTime() < minTime) {
    candidate.setDate(candidate.getDate() + 7);
  }
  return candidate.getTime();
}

/**
 * Deterministic next scheduled local timestamp for recurring background tasks.
 * Preserves the task's local clock time across day/month/year/week boundaries
 * and skips missed past slots without replaying overdue backlog.
 */
export function computeNextBackgroundRunAt(
  task: Pick<IceBackgroundTask, 'runAt' | 'recurrence' | 'weekday'>,
  referenceNow = Date.now()
): number | undefined {
  if (!isRecurring(task.recurrence)) return undefined;
  const anchor = new Date(task.runAt);
  const floorMs = Math.max(task.runAt, referenceNow);
  const base = new Date(floorMs);
  const candidate = new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate(),
    anchor.getHours(),
    anchor.getMinutes(),
    anchor.getSeconds(),
    anchor.getMilliseconds()
  );

  if (task.recurrence === 'daily') {
    while (candidate.getTime() <= floorMs) {
      candidate.setDate(candidate.getDate() + 1);
    }
    return candidate.getTime();
  }

  const targetWeekday = normalizeWeekday(task.weekday) ?? anchor.getDay();
  const diff = (targetWeekday - candidate.getDay() + 7) % 7;
  if (diff > 0) candidate.setDate(candidate.getDate() + diff);
  while (candidate.getTime() <= floorMs) {
    candidate.setDate(candidate.getDate() + 7);
  }
  return candidate.getTime();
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
      delete task.progress;
      task.updatedAt = now;
      task.finishedAt = now;
      task.lastRunAt = now;
      task.lastStatus = 'failed';
      task.lastError = message;
      task.error = message;
      task.runCount = (task.runCount ?? 0) + 1;
      if (isRecurring(task.recurrence)) {
        const nextRunAt = computeNextBackgroundRunAt(task, now);
        if (nextRunAt !== undefined) {
          task.status = 'scheduled';
          task.runAt = nextRunAt;
        } else {
          task.status = 'failed';
        }
      } else {
        task.status = 'failed';
      }
      interrupted.push({ ...task });
    }
    if (interrupted.length) await writeTasks(tasks);
  });
  if (interrupted.length) {
    iceTasksChanged.emit();
    iceCue('task_08');
    await Promise.all(interrupted.map(task => addTaskNotification(task, false, message)));
  }
}

export async function listBackgroundTasks(): Promise<IceBackgroundTask[]> {
  const tasks = await readTasks();
  return tasks.map((task) => {
    if (task.status !== 'running') return task;
    const live = liveProgress.get(task.id);
    return live ? { ...task, progress: { ...live } } : task;
  });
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
  const recurrence: IceBackgroundRecurrence = input.recurrence ?? 'once';
  if (recurrence !== 'once' && recurrence !== 'daily' && recurrence !== 'weekly') {
    throw new Error('recurrence 仅支持 once、daily 或 weekly');
  }
  let weekday: number | undefined;
  if (input.weekday !== undefined) {
    if (!Number.isSafeInteger(input.weekday) || input.weekday < 0 || input.weekday > 6) {
      throw new Error('weekday 需为 0（周日）到 6（周六）的整数');
    }
    weekday = input.weekday;
  }

  let runAt = input.runAt;
  if (runAt === undefined && input.delayMinutes !== undefined) {
    if (!Number.isSafeInteger(input.delayMinutes) || input.delayMinutes < 1 || input.delayMinutes > MAX_DELAY_MINUTES) {
      throw new Error('delayMinutes 需在 1 到 43200 之间');
    }
    runAt = now + input.delayMinutes * 60_000;
  }
  if (runAt === undefined || !Number.isFinite(runAt)) throw new Error('请提供 runAt 或 delayMinutes');
  if (recurrence === 'weekly') {
    const resolvedWeekday = weekday ?? new Date(runAt).getDay();
    weekday = resolvedWeekday;
    runAt = alignWeeklyRunAt(runAt, resolvedWeekday, now - 60_000);
  }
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
    status: 'scheduled',
    recurrence,
    ...(recurrence === 'weekly' && weekday !== undefined ? { weekday } : {}),
    runCount: 0
  };
  const existing = await readTasks();
  await updateTasks((tasks) => [...tasks, task]);
  iceTasksChanged.emit();
  if (existing.some((item) => item.status === 'running')) iceCue('task_10');
  const scheduleHour = new Date(runAt).getHours();
  iceCue(scheduleHour >= 21 || scheduleHour < 6 ? 'task_13' : 'task_05');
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
    actionRoute: '#/notifications?tab=tasks',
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
    liveProgress.delete(task.id);
    runningControllers.delete(task.id);
  }
}

async function claimAndRunTask(task: IceBackgroundTask, controller: AbortController): Promise<void> {
  const startedAt = Date.now();
  const initialProgress: IceBackgroundTaskProgress = {
    stepLabel: '正在准备执行…',
    completedSteps: 0,
    elapsedMs: 0,
    updatedAt: startedAt
  };
  let claimed = false;
  await updateTasks((tasks) => {
    const current = tasks.find((item) => item.id === task.id);
    if (!current || current.status !== 'scheduled') return tasks;
    claimed = true;
    current.status = 'running';
    current.startedAt = startedAt;
    current.updatedAt = startedAt;
    current.progress = initialProgress;
    delete current.error;
    delete current.result;
    delete current.finishedAt;
    return tasks;
  });
  if (!claimed) return;
  liveProgress.set(task.id, initialProgress);
  iceTasksChanged.emit();
  iceCue('task_01');

  const completedStepIds = new Set<string>();
  let totalStepsSeen = 0;
  const seenStepIds = new Set<string>();
  let lastPersistAt = startedAt;
  let persistQueued = false;

  const persistProgressSoon = () => {
    const now = Date.now();
    if (persistQueued || now - lastPersistAt < PROGRESS_PERSIST_INTERVAL_MS) return;
    persistQueued = true;
    lastPersistAt = now;
    void updateTasks((tasks) => {
      const current = tasks.find((item) => item.id === task.id);
      const snapshot = liveProgress.get(task.id);
      if (!current || current.status !== 'running' || !snapshot) return tasks;
      current.progress = { ...snapshot };
      current.updatedAt = snapshot.updatedAt;
      return tasks;
    }).catch(() => {}).finally(() => {
      persistQueued = false;
    });
  };

  const updateProgress = (stepLabel: string, opts?: { totalSteps?: number }) => {
    if (controller.signal.aborted) return;
    const now = Date.now();
    const prev = liveProgress.get(task.id);
    const next: IceBackgroundTaskProgress = {
      stepLabel: stepLabel.trim().slice(0, 120) || prev?.stepLabel || '正在执行…',
      completedSteps: completedStepIds.size,
      ...((opts?.totalSteps ?? totalStepsSeen) > 0 ? { totalSteps: opts?.totalSteps ?? totalStepsSeen } : {}),
      elapsedMs: Math.max(0, now - startedAt),
      updatedAt: now
    };
    liveProgress.set(task.id, next);
    iceTasksChanged.emit();
    persistProgressSoon();
  };

  const onIceEvent = (event: IceStreamEvent) => {
    if (event.type === 'thinking') {
      updateProgress('正在规划执行步骤…');
      return;
    }
    if (event.type === 'step') {
      if (event.step.id && !seenStepIds.has(event.step.id)) {
        seenStepIds.add(event.step.id);
        totalStepsSeen = seenStepIds.size;
      }
      if (event.step.status === 'done') {
        if (event.step.id) completedStepIds.add(event.step.id);
        updateProgress(`已完成：${event.step.title || event.step.name}`);
      } else if (event.step.status === 'running') {
        updateProgress(event.step.progress?.label || `正在执行：${event.step.title || event.step.name}`);
      } else if (event.step.status === 'error') {
        updateProgress(`步骤受阻：${event.step.title || event.step.name}`);
      }
      return;
    }
    if (event.type === 'step_progress') {
      const ratio = event.progress.total && event.progress.current !== undefined
        ? `（${event.progress.current}/${event.progress.total}）`
        : '';
      const baseLabel = event.progress.label || liveProgress.get(task.id)?.stepLabel || '正在执行…';
      updateProgress(`${baseLabel}${ratio}`, { totalSteps: event.progress.total });
      return;
    }
    if (event.type === 'delta' || event.type === 'replace') {
      updateProgress('正在整理执行结果…');
    }
  };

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
        // Headless guard (B-03): background turns must never hijack foreground navigation or pop approval cards.
        ui: async () => ({ ok: false, approved: false }),
        onEvent: onIceEvent,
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
    liveProgress.delete(task.id);
  }

  const finishedAt = Date.now();
  const timedOut = signal.reason === timeout;
  if (timedOut) errorText = timeout.message;
  let finished: { task: IceBackgroundTask; success: boolean; detail: string } | undefined;
  await updateTasks((tasks) => {
    const current = tasks.find((item) => item.id === task.id);
    if (current?.status !== 'running') return tasks;
    delete current.progress;
    if (signal.aborted && !timedOut) {
      current.status = 'cancelled';
      current.updatedAt = finishedAt;
      current.finishedAt = finishedAt;
      return tasks;
    }
    const success = !errorText && Boolean(resultText);
    const trimmedResult = success ? resultText.slice(0, MAX_RESULT_CHARS) : undefined;
    const trimmedError = !success ? (errorText || '没有可显示的结果').slice(0, 2000) : undefined;

    current.updatedAt = finishedAt;
    current.finishedAt = finishedAt;
    current.lastRunAt = finishedAt;
    current.lastStatus = success ? 'done' : 'failed';
    current.runCount = (current.runCount ?? 0) + 1;

    if (success && trimmedResult !== undefined) {
      current.result = trimmedResult;
      current.lastResult = trimmedResult;
      delete current.error;
      delete current.lastError;
    } else if (trimmedError !== undefined) {
      current.error = trimmedError;
      current.lastError = trimmedError;
      delete current.result;
    }

    if (isRecurring(current.recurrence)) {
      const nextRunAt = computeNextBackgroundRunAt(current, finishedAt);
      if (nextRunAt !== undefined) {
        current.status = 'scheduled';
        current.runAt = nextRunAt;
      } else {
        current.status = success ? 'done' : 'failed';
      }
    } else {
      current.status = success ? 'done' : 'failed';
    }

    finished = {
      task: { ...current },
      success,
      detail: trimmedResult ?? trimmedError ?? ''
    };
    return tasks;
  });
  iceTasksChanged.emit();
  if (finished) {
    if (finished.success) {
      const hour = new Date(finishedAt).getHours();
      const recent = recentBackgroundSuccesses.filter((at) => finishedAt - at < 10 * 60_000);
      recent.push(finishedAt);
      recentBackgroundSuccesses = recent;
      iceCue(recent.length >= 2 ? 'task_15' : hour >= 5 && hour < 10 ? 'task_14' : 'task_02');
    } else {
      iceCue('task_04');
    }
    await addTaskNotification(finished.task, finished.success, finished.detail);
  }
}

/** Single-flight per task, so a slow turn cannot block the next tick. */
export async function tickIceBackgroundTasks(now = Date.now()): Promise<IceBackgroundTask[]> {
  const due = (await readTasks())
    .filter((task) => task.status === 'scheduled' && task.runAt <= now)
    .sort((a, b) => a.runAt - b.runAt);
  if (due.length) iceCue('task_06');
  await Promise.all(due.map(runBackgroundTask));
  return listBackgroundTasks();
}

export async function cancelBackgroundTask(id: string): Promise<IceBackgroundTask | undefined> {
  runningControllers.get(id)?.abort();
  liveProgress.delete(id);
  let updated: IceBackgroundTask | undefined;
  await updateTasks((tasks) => {
    const current = tasks.find((item) => item.id === id);
    if (!current) return tasks;
    if (current.status === 'scheduled' || current.status === 'running') {
      current.status = 'cancelled';
      current.updatedAt = Date.now();
      current.finishedAt = current.updatedAt;
      delete current.progress;
    }
    updated = { ...current };
    return tasks;
  });
  if (updated) {
    iceTasksChanged.emit();
    if (updated.status === 'cancelled') iceCue('task_11');
  }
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

function formatClock(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatBackgroundRecurrenceLabel(task: Pick<IceBackgroundTask, 'runAt' | 'recurrence' | 'weekday'>): string {
  if (task.recurrence === 'daily') return `每天 ${formatClock(task.runAt)}`;
  if (task.recurrence === 'weekly') {
    const day = normalizeWeekday(task.weekday) ?? new Date(task.runAt).getDay();
    return `每${WEEKDAY_NAMES[day]} ${formatClock(task.runAt)}`;
  }
  return '单次定时';
}

export async function runBackgroundCapability(name: string, args: Record<string, unknown>): Promise<IceToolResult> {
  if (name === 'background.schedule') {
    const prompt = typeof args.prompt === 'string' ? args.prompt.trim() : '';
    if (!prompt) return fail('invalid_input', '请提供要执行的任务内容', ['prompt']);
    if (prompt.length > MAX_PROMPT_CHARS) return fail('invalid_input', '任务内容过长', ['prompt']);
    const recurrenceRaw = args.recurrence;
    let recurrence: IceBackgroundRecurrence = 'once';
    if (recurrenceRaw !== undefined) {
      const normalized = normalizeRecurrence(recurrenceRaw);
      if (!normalized) return fail('invalid_input', 'recurrence 仅支持 once、daily 或 weekly', ['recurrence']);
      recurrence = normalized;
    }
    let weekday: number | undefined;
    if (args.weekday !== undefined) {
      const normalized = normalizeWeekday(args.weekday);
      if (normalized === undefined) return fail('invalid_input', 'weekday 需为 0（周日）到 6（周六）的整数', ['weekday']);
      weekday = normalized;
    }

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
        runAt,
        recurrence,
        weekday
      });
      const freq = isRecurring(task.recurrence) ? `（${formatBackgroundRecurrenceLabel(task)}）` : '';
      return {
        ok: true,
        data: {
          id: task.id,
          title: task.title,
          runAt: task.runAt,
          status: task.status,
          recurrence: task.recurrence ?? 'once',
          ...(task.weekday !== undefined ? { weekday: task.weekday } : {})
        },
        summary: `已安排后台任务「${task.title}」${freq}，下次将在 ${formatTime(task.runAt)} 执行`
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
      recurrence: task.recurrence ?? 'once',
      ...(task.weekday !== undefined ? { weekday: task.weekday } : {}),
      ...(task.runCount ? { runCount: task.runCount } : {}),
      ...(task.startedAt ? { startedAt: task.startedAt } : {}),
      ...(task.finishedAt ? { finishedAt: task.finishedAt } : {}),
      ...(task.lastRunAt ? { lastRunAt: task.lastRunAt } : {}),
      ...(task.lastStatus ? { lastStatus: task.lastStatus } : {}),
      ...(task.progress ? { progress: task.progress } : {}),
      ...(task.result ? { result: task.result.slice(0, 1500) } : {}),
      ...(task.lastResult && !task.result ? { lastResult: task.lastResult.slice(0, 1500) } : {}),
      ...(task.error ? { error: task.error } : {}),
      ...(task.lastError && !task.error ? { lastError: task.lastError } : {})
    })));
  }
  if (name === 'background.cancel') {
    const id = typeof args.id === 'string' ? args.id.trim() : '';
    if (!id) return fail('invalid_input', '请提供任务 id', ['id']);
    const task = await cancelBackgroundTask(id);
    if (!task) return fail('not_found', '找不到这个后台任务');
    const isRec = isRecurring(task.recurrence);
    return {
      ok: true,
      data: { id: task.id, title: task.title, status: task.status, recurrence: task.recurrence ?? 'once' },
      summary: task.status === 'cancelled'
        ? (isRec ? `已停止周期后台任务「${task.title}」` : `已取消后台任务「${task.title}」`)
        : `任务「${task.title}」已结束（${task.status}），无需取消`
    };
  }
  return fail('not_supported', '当前没有这个后台任务接口');
}
