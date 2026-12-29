import { api } from './storage/api';
import type {
  ChatClient,
  CompanionTask,
  CompanionTaskUpdatePatch,
  IcePageContext,
  IceStreamEvent
} from './types';

export interface CompanionTaskRunDeps {
  createSession?: (input: {
    title: string;
    origin: 'ice';
    client: ChatClient;
  }) => Promise<{ id: string }>;
  getSession?: (id: string) => Promise<{ id: string } | undefined>;
  sendTurn?: (params: {
    sessionId: string;
    content: string;
    sourceMode: 'chat';
    signal?: AbortSignal;
    ice?: {
      context?: IcePageContext;
      onEvent?: (event: IceStreamEvent) => void;
    };
    onDelta?: (delta: string, full: string) => void;
  }) => Promise<{ content?: string }>;
  update?: (id: string, patch: CompanionTaskUpdatePatch) => Promise<CompanionTask>;
  signal?: AbortSignal;
}

export async function listPendingCompanionTasks(): Promise<CompanionTask[]> {
  const res = await api<{ tasks?: CompanionTask[] }>('/companion/tasks?status=pending');
  return res.tasks ?? [];
}

export async function claimCompanionTask(id: string): Promise<CompanionTask> {
  return api<CompanionTask>(`/companion/tasks/${encodeURIComponent(id)}/claim`, { method: 'POST' });
}

export async function updateCompanionTask(
  id: string,
  patch: CompanionTaskUpdatePatch
): Promise<CompanionTask> {
  return api<CompanionTask>(`/companion/tasks/${encodeURIComponent(id)}/update`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch)
  });
}

function taskIceContext(task: CompanionTask): IcePageContext {
  const context = task.context;
  if (context?.articleId) {
    return {
      page: 'reader',
      route: `#/read/${encodeURIComponent(context.articleId)}`,
      title: '阅读',
      articleId: context.articleId,
      ...(context.articleTitle ? { articleTitle: context.articleTitle } : {})
    };
  }
  const title = context?.label?.trim() || '手机端委托';
  return { page: 'ice', route: '#/ice', title };
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  return '电脑端执行委托任务失败';
}

function clipContent(value: string): string {
  return value.length > 180_000 ? `${value.slice(0, 180_000)}…` : value;
}

/**
 * Executes one claimed mobile task on the desktop with the full Ice runtime, reporting
 * throttled progress back to the companion service. Never throws: failures become task errors.
 */
export async function runCompanionTask(
  task: CompanionTask,
  deps: CompanionTaskRunDeps = {}
): Promise<void> {
  const update = deps.update ?? updateCompanionTask;
  const controller = new AbortController();
  const abortFromParent = () => controller.abort();
  if (deps.signal?.aborted) controller.abort();
  else deps.signal?.addEventListener('abort', abortFromParent, { once: true });

  let sessionId = task.sessionId;
  let latestText = '';
  let progress = '电脑端处理中…';
  let lastPushAt = 0;
  let pushTail: Promise<void> = Promise.resolve();
  let pendingTimer: ReturnType<typeof setTimeout> | null = null;
  let cancelled = false;

  const send = async (patch: CompanionTaskUpdatePatch): Promise<void> => {
    lastPushAt = Date.now();
    try {
      const next = await update(task.id, patch);
      if (next?.status === 'cancelled') {
        cancelled = true;
        controller.abort();
      }
    } catch {
      // Progress reporting is best effort; final result reporting attempts again.
    }
  };

  const runningPatch = (): CompanionTaskUpdatePatch => ({
    status: 'running',
    ...(sessionId ? { sessionId } : {}),
    progress,
    ...(latestText ? { content: clipContent(latestText) } : {})
  });

  const flushProgress = (): Promise<void> => {
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    pushTail = pushTail.then(() => send(runningPatch()), () => send(runningPatch()));
    return pushTail;
  };

  /** Coalesce rapid streaming deltas into at most one progress update every 400ms. */
  const pushProgress = (): Promise<void> => {
    if (pendingTimer) return pushTail;
    const wait = Math.max(0, 400 - (Date.now() - lastPushAt));
    pendingTimer = setTimeout(() => {
      pendingTimer = null;
      void flushProgress();
    }, wait);
    return pushTail;
  };

  const finalize = (patch: CompanionTaskUpdatePatch): Promise<void> => {
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    pushTail = pushTail.then(() => send(patch), () => send(patch));
    return pushTail;
  };

  try {
    if (sessionId) {
      const existing = deps.getSession
        ? await deps.getSession(sessionId).catch(() => undefined)
        : undefined;
      if (!existing) sessionId = undefined;
    }
    if (!sessionId) {
      const createSession = deps.createSession ?? (await import('./chat')).createChatSession;
      const created = await createSession({
        title: (task.title || task.prompt).trim().slice(0, 32) || '手机端委托',
        origin: 'ice',
        client: 'mobile'
      });
      sessionId = created.id;
    }
    await flushProgress();

    const sendTurn = deps.sendTurn ?? (await import('./chat')).sendChatMessageStream;
    const context = taskIceContext(task);
    const reply = await sendTurn({
      sessionId,
      content: task.prompt,
      sourceMode: 'chat',
      signal: controller.signal,
      ice: {
        context,
        onEvent: (event) => {
          if (event.type === 'delta' || event.type === 'replace') {
            latestText = event.type === 'delta' ? latestText + event.delta : event.text;
            void pushProgress();
          } else if (event.type === 'step') {
            const step = event.step;
            progress =
              step.status === 'running'
                ? `${step.title || step.name}…`
                : step.title || step.name || progress;
            void pushProgress();
          } else if (event.type === 'thinking') {
            progress = '电脑端正在思考…';
            void pushProgress();
          }
        }
      },
      onDelta: (_delta, full) => {
        latestText = full;
        void pushProgress();
      }
    });
    if (cancelled || controller.signal.aborted) {
      await pushTail;
      return;
    }
    const finalText = (reply?.content || latestText).trim();
    await finalize({
      status: 'done',
      sessionId,
      content: clipContent(finalText || '电脑端已完成任务'),
      progress: '已完成'
    });
  } catch (error) {
    await pushTail;
    if (cancelled || (deps.signal?.aborted && controller.signal.aborted)) return;
    await finalize({
      status: 'error',
      ...(sessionId ? { sessionId } : {}),
      error: errorMessage(error),
      progress: '执行失败'
    });
  } finally {
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    deps.signal?.removeEventListener('abort', abortFromParent);
  }
}

export interface CompanionTaskRunnerOptions {
  pollMs?: number;
  listPending?: () => Promise<CompanionTask[]>;
  claim?: (id: string) => Promise<CompanionTask>;
  execute?: (task: CompanionTask) => Promise<void>;
}

/**
 * Desktop-side loop that claims and executes tasks delegated by paired mobile devices.
 * Runs one task at a time; failures and stale claims are retried on a later poll.
 */
export function startCompanionTaskRunner(options: CompanionTaskRunnerOptions = {}): () => void {
  const pollMs = Math.max(250, options.pollMs ?? 2500);
  const listPending = options.listPending ?? listPendingCompanionTasks;
  const claim = options.claim ?? claimCompanionTask;
  const execute = options.execute ?? ((task: CompanionTask) => runCompanionTask(task));
  let stopped = false;
  let busy = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const attempted = new Set<string>();

  async function tick(): Promise<void> {
    if (stopped || busy) return;
    busy = true;
    try {
      const tasks = await listPending();
      for (const task of tasks) {
        if (stopped) break;
        if (!task?.id || attempted.has(task.id)) continue;
        attempted.add(task.id);
        if (attempted.size > 400) {
          for (const id of [...attempted].slice(0, 200)) attempted.delete(id);
        }
        let claimed: CompanionTask;
        try {
          claimed = await claim(task.id);
        } catch {
          attempted.delete(task.id);
          continue;
        }
        if (!claimed || claimed.status === 'cancelled') continue;
        try {
          await execute(claimed);
        } catch {
          // runCompanionTask reports its own errors; never stop the poll loop.
        }
      }
    } catch {
      // Companion service may be offline or the page may lack a master token; retry later.
    } finally {
      busy = false;
    }
  }

  function schedule(): void {
    if (stopped) return;
    timer = setTimeout(() => {
      timer = null;
      void tick().finally(schedule);
    }, pollMs);
  }

  void tick().finally(schedule);

  return () => {
    stopped = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };
}
