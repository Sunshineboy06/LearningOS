<script lang="ts">
  import {
    cancelIceTask,
    dismissIceTask,
    formatBackgroundRecurrenceLabel,
    listIceTasks,
    onIceTasksChanged,
    revalidateIceTask,
    type IceTask
  } from '../../lib';
  import { openCompanion } from '../companionHotkey';
  import { iceCue } from '../../iceVoiceEvents';
  import { writeEnglishCoachHandoff } from '../english/coach/handoff';
  import { formatRelativeTime } from '../format';
  import Icon from '../Icon.svelte';

  interface Props {
    onNavigate: (hash: string) => void;
    onCountChange?: (activeCount: number) => void;
  }

  let { onNavigate, onCountChange }: Props = $props();

  let tasks = $state<IceTask[]>([]);
  let loading = $state(true);
  let busyId = $state<string | null>(null);
  let feedback = $state<{ kind: 'info' | 'error'; text: string } | null>(null);
  let nowTick = $state(Date.now());

  const SUBKIND_LABELS: Record<IceTask['subkind'], string> = {
    background_once: '单次定时',
    background_recurring: '周期定时',
    ice_checkpoint: '中断续接',
    diagnostic: '知识诊断',
    mock_exam: '模拟考',
    lesson_draft: '课堂草稿',
    coach_draft: '英语草稿',
    coach_speaking: '口语练习',
    coach_quiz: '英语测验',
    coach_session: '英语练习'
  };

  let activePlans = $derived.by(() =>
    tasks
      .filter((t) => t.kind === 'background' && (t.status === 'running' || t.status === 'scheduled'))
      .sort((a, b) => {
        if (a.status === 'running' && b.status !== 'running') return -1;
        if (b.status === 'running' && a.status !== 'running') return 1;
        return (a.background?.runAt ?? 0) - (b.background?.runAt ?? 0);
      })
  );

  let resumableTasks = $derived.by(() =>
    tasks
      .filter((t) => t.kind === 'interrupted' || t.kind === 'study' || t.kind === 'coach')
      .sort((a, b) => b.updatedAt - a.updatedAt)
  );

  interface ResultRecord {
    id: string;
    title: string;
    status: 'done' | 'failed' | 'cancelled';
    time: number;
    detail: string;
    recurrenceLabel?: string;
    runCount?: number;
  }

  let recentResults = $derived.by(() => {
    const out: ResultRecord[] = [];
    for (const t of tasks) {
      if (t.kind !== 'background' || !t.background) continue;
      const bg = t.background;
      if (t.status === 'done' || t.status === 'failed' || t.status === 'cancelled') {
        out.push({
          id: `${t.id}:final`,
          title: t.title,
          status: t.status,
          time: bg.finishedAt ?? bg.lastRunAt ?? t.updatedAt,
          detail: bg.result ?? bg.lastResult ?? bg.error ?? bg.lastError ?? (t.status === 'cancelled' ? '已由你取消执行。' : '没有可展示的结果。'),
          ...(bg.recurrence !== 'once' ? { recurrenceLabel: formatBackgroundRecurrenceLabel(bg), runCount: bg.runCount } : {})
        });
      } else if (bg.lastRunAt && bg.lastStatus) {
        out.push({
          id: `${t.id}:last:${bg.lastRunAt}`,
          title: t.title,
          status: bg.lastStatus,
          time: bg.lastRunAt,
          detail: bg.lastResult ?? bg.lastError ?? (bg.lastStatus === 'done' ? '最近一次周期运行已完成。' : '最近一次周期运行未完成。'),
          recurrenceLabel: formatBackgroundRecurrenceLabel(bg),
          runCount: bg.runCount
        });
      }
    }
    return out.sort((a, b) => b.time - a.time);
  });

  let hasRunning = $derived(activePlans.some((t) => t.status === 'running'));
  let isAllEmpty = $derived(!loading && activePlans.length === 0 && resumableTasks.length === 0 && recentResults.length === 0);

  async function loadTasks() {
    try {
      const next = await listIceTasks({ includeCompleted: true });
      tasks = next;
      const activeCount = next.filter(
        (t) =>
          (t.kind === 'background' && (t.status === 'running' || t.status === 'scheduled')) ||
          t.kind === 'interrupted' ||
          t.kind === 'study' ||
          t.kind === 'coach'
      ).length;
      onCountChange?.(activeCount);
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    void loadTasks();
    const unsub = onIceTasksChanged(() => {
      void loadTasks();
    });
    return () => {
      unsub();
    };
  });

  $effect(() => {
    if (!hasRunning) return;
    nowTick = Date.now();
    const timer = setInterval(() => {
      nowTick = Date.now();
    }, 1000);
    return () => clearInterval(timer);
  });

  function formatScheduledTime(ms: number): string {
    const d = new Date(ms);
    const pad = (n: number) => String(n).padStart(2, '0');
    const now = new Date(nowTick);
    const sameYear = d.getFullYear() === now.getFullYear();
    const datePart = sameYear
      ? `${d.getMonth() + 1}月${d.getDate()}日`
      : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    return `${datePart} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function formatElapsed(ms: number): string {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    if (totalSec < 60) return `${totalSec} 秒`;
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    return sec > 0 ? `${min} 分 ${sec} 秒` : `${min} 分钟`;
  }

  function liveElapsedMs(task: IceTask): number {
    if (task.background?.startedAt) {
      return Math.max(task.progress?.elapsedMs ?? 0, nowTick - task.background.startedAt);
    }
    return task.progress?.elapsedMs ?? 0;
  }

  function progressPercent(task: IceTask): number | null {
    const p = task.progress;
    if (!p || !p.totalSteps || p.totalSteps <= 0) return null;
    return Math.min(96, Math.max(8, Math.round((p.completedSteps / p.totalSteps) * 100)));
  }

  async function handleCancel(task: IceTask) {
    if (busyId) return;
    busyId = task.id;
    feedback = null;
    try {
      const updated = await cancelIceTask(task.id);
      if (updated) {
        const recurring = task.subkind === 'background_recurring';
        feedback = {
          kind: 'info',
          text: recurring ? `已停止周期任务「${task.title}」。` : `已取消后台任务「${task.title}」。`
        };
      }
      await loadTasks();
    } catch (err) {
      feedback = {
        kind: 'error',
        text: err instanceof Error ? err.message : '取消任务失败，请稍后重试。'
      };
    } finally {
      busyId = null;
    }
  }

  async function handleResume(task: IceTask) {
    if (busyId) return;
    busyId = task.id;
    feedback = null;
    try {
      const res = await revalidateIceTask(task.id);
      if (!res.ok) {
        feedback = {
          kind: 'error',
          text: res.message || '原学习资源已不存在或已变动，无法恢复此任务。'
        };
        await loadTasks();
        return;
      }
      iceCue('task_09');
      if (res.coachResume) {
        writeEnglishCoachHandoff({
          articleId: `coach:${res.coachResume.sessionId}`,
          articleTitle: res.coachResume.title,
          text: res.coachResume.title,
          sessionId: res.coachResume.sessionId,
          ...(res.coachResume.taskId ? { taskId: res.coachResume.taskId } : {}),
          ...(res.coachResume.materialId ? { materialId: res.coachResume.materialId } : {}),
          mode: res.coachResume.mode,
          returnTo: { hash: '#/notifications?tab=tasks', label: '返回任务' }
        });
        onNavigate('#/english?from=tasks');
        return;
      }
      if (res.route) {
        onNavigate(res.route);
        return;
      }
      // Generic interrupted checkpoint without a specific resource route: open Ice panel in place.
      openCompanion();
    } catch (err) {
      feedback = {
        kind: 'error',
        text: err instanceof Error ? err.message : '校验任务状态失败，请稍后重试。'
      };
    } finally {
      busyId = null;
    }
  }

  async function handleDismiss(task: IceTask) {
    if (busyId) return;
    busyId = task.id;
    feedback = null;
    try {
      await dismissIceTask(task.id);
      await loadTasks();
    } finally {
      busyId = null;
    }
  }

  function resultStatusLabel(status: ResultRecord['status']): string {
    if (status === 'done') return '已完成';
    if (status === 'failed') return '未完成';
    return '已取消';
  }
</script>

<div class="tasks-pane" data-ice-tasks-pane>
  {#if feedback}
    <div
      class="feedback-bar"
      class:is-error={feedback.kind === 'error'}
      role={feedback.kind === 'error' ? 'alert' : 'status'}
    >
      <Icon name={feedback.kind === 'error' ? 'alert' : 'check'} size={15} />
      <span>{feedback.text}</span>
    </div>
  {/if}

  {#if loading}
    <div class="quiet-state" role="status">
      <p class="quiet-title">正在读取任务记录…</p>
    </div>
  {:else if isAllEmpty}
    <div class="quiet-state" data-tasks-empty>
      <div class="quiet-icon" aria-hidden="true">
        <Icon name="clock" size={22} />
      </div>
      <h2 class="quiet-title">目前没有进行中的任务</h2>
      <p class="quiet-desc">
        当你请 Ice 安排定时或周期整理，或在课堂、备考与英语 Coach 中留下未完草稿时，都会安静汇总在这里。
      </p>
    </div>
  {:else}
    {#if activePlans.length > 0}
      <section class="task-section" aria-labelledby="sec-active-plans" data-tasks-section="active">
        <header class="section-head">
          <h2 id="sec-active-plans" class="section-title">进行中与定时计划</h2>
          <span class="section-count">{activePlans.length}</span>
        </header>

        <ul class="task-list">
          {#each activePlans as task (task.id)}
            {@const bg = task.background!}
            {@const running = task.status === 'running'}
            {@const recurring = bg.recurrence !== 'once'}
            {@const pct = running ? progressPercent(task) : null}
            <li class="task-row" class:is-running={running} data-task-id={task.id}>
              <div class="row-body">
                <div class="row-top">
                  <span class="tag" class:is-running={running}>
                    {running ? '运行中' : formatBackgroundRecurrenceLabel(bg)}
                  </span>
                  {#if running && recurring}
                    <span class="tag">{formatBackgroundRecurrenceLabel(bg)}</span>
                  {/if}
                  {#if !running}
                    <span class="row-time">下次 {formatScheduledTime(bg.runAt)}</span>
                  {:else}
                    <span class="row-time">已耗时 {formatElapsed(liveElapsedMs(task))}</span>
                  {/if}
                </div>

                <h3 class="row-title">{task.title}</h3>

                {#if running}
                  <div class="progress-block" role="status" aria-live="polite">
                    <div class="progress-meta">
                      <span class="progress-label">{task.progress?.stepLabel || '正在后台执行…'}</span>
                      {#if task.progress && task.progress.completedSteps > 0}
                        <span class="progress-steps">已完成 {task.progress.completedSteps} 步</span>
                      {/if}
                    </div>
                    <div class="progress-track" aria-hidden="true">
                      {#if pct !== null}
                        <div class="progress-fill" style:width={`${pct}%`}></div>
                      {:else}
                        <div class="progress-fill is-indeterminate"></div>
                      {/if}
                    </div>
                  </div>
                {:else}
                  <p class="row-summary">
                    {task.summary}
                    {#if recurring && bg.runCount > 0}
                      <span class="run-count">（已执行 {bg.runCount} 次）</span>
                    {/if}
                  </p>
                {/if}
              </div>

              <div class="row-actions">
                <button
                  type="button"
                  class="quiet-btn is-danger"
                  disabled={busyId === task.id}
                  onclick={() => void handleCancel(task)}
                >
                  {running ? '停止' : recurring ? '停止周期' : '取消'}
                </button>
              </div>
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if resumableTasks.length > 0}
      <section class="task-section" aria-labelledby="sec-resumable" data-tasks-section="resumable">
        <header class="section-head">
          <h2 id="sec-resumable" class="section-title">可继续的学习任务</h2>
          <span class="section-count">{resumableTasks.length}</span>
        </header>

        <ul class="task-list">
          {#each resumableTasks as task (task.id)}
            <li class="task-row" data-task-id={task.id} data-task-kind={task.kind}>
              <div class="row-body">
                <div class="row-top">
                  <span class="tag">{SUBKIND_LABELS[task.subkind]}</span>
                  <time class="row-time">{formatRelativeTime(task.updatedAt)}</time>
                </div>
                <h3 class="row-title">{task.title}</h3>
                {#if task.summary}
                  <p class="row-summary">{task.summary}</p>
                {/if}
              </div>

              <div class="row-actions">
                <button
                  type="button"
                  class="quiet-btn is-accent"
                  disabled={busyId === task.id}
                  onclick={() => void handleResume(task)}
                >
                  {busyId === task.id ? '校验中…' : '继续'}
                </button>
                {#if task.kind === 'interrupted'}
                  <button
                    type="button"
                    class="quiet-btn"
                    title="移除此中断检查点"
                    disabled={busyId === task.id}
                    onclick={() => void handleDismiss(task)}
                  >
                    忽略
                  </button>
                {/if}
              </div>
            </li>
          {/each}
        </ul>
      </section>
    {/if}

    {#if recentResults.length > 0}
      <section class="task-section" data-tasks-section="results">
        <details class="results-fold">
          <summary class="results-summary">
            <span class="section-title">最近执行结果</span>
            <span class="section-count">{recentResults.length}</span>
            <span class="fold-chevron" aria-hidden="true">
              <Icon name="chevron-down" size={14} />
            </span>
          </summary>

          <ul class="results-list">
            {#each recentResults as rec (rec.id)}
              <li class="result-item">
                <details class="result-detail">
                  <summary class="result-head">
                    <span
                      class="result-status"
                      class:is-done={rec.status === 'done'}
                      class:is-failed={rec.status === 'failed'}
                    >
                      {resultStatusLabel(rec.status)}
                    </span>
                    <span class="result-title">{rec.title}</span>
                    {#if rec.recurrenceLabel}
                      <span class="tag">{rec.recurrenceLabel}</span>
                    {/if}
                    <time class="row-time">{formatRelativeTime(rec.time)}</time>
                  </summary>
                  <p class="result-body">{rec.detail}</p>
                </details>
              </li>
            {/each}
          </ul>
        </details>
      </section>
    {/if}
  {/if}
</div>

<style>
  .tasks-pane {
    display: flex;
    flex-direction: column;
    gap: 24px;
  }

  .feedback-bar {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 11px 14px;
    border-radius: 12px;
    font-size: 13.5px;
    line-height: 1.5;
    background: color-mix(in srgb, var(--green-wash) 78%, transparent);
    border: 1px solid color-mix(in srgb, var(--green-700) 24%, transparent);
    color: var(--green-800);
  }

  .feedback-bar.is-error {
    background: color-mix(in srgb, var(--danger-wash) 80%, transparent);
    border-color: color-mix(in srgb, var(--danger) 28%, transparent);
    color: var(--danger);
  }

  .quiet-state {
    padding: 56px 24px;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    border-radius: 16px;
    background: color-mix(in srgb, var(--card) 58%, transparent);
    border: 1px solid color-mix(in srgb, var(--rule) 75%, transparent);
  }

  .quiet-icon {
    width: 44px;
    height: 44px;
    border-radius: 12px;
    display: grid;
    place-items: center;
    color: var(--ink-2);
    background: color-mix(in srgb, var(--paper-2) 70%, transparent);
  }

  .quiet-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 600;
    color: var(--ink);
  }

  .quiet-desc {
    margin: 0;
    max-width: 460px;
    font-size: 13.5px;
    line-height: 1.6;
    color: var(--ink-2);
  }

  .task-section {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .section-head {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 2px;
  }

  .section-title {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--ink-2);
    letter-spacing: 0.01em;
  }

  .section-count {
    font-size: 12px;
    color: var(--ink-3);
  }

  .task-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .task-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 15px 18px;
    border-radius: 14px;
    background: color-mix(in srgb, var(--card) 74%, transparent);
    border: 1px solid color-mix(in srgb, var(--rule) 85%, transparent);
    transition:
      border-color var(--duration-fast, 160ms) ease,
      background-color var(--duration-fast, 160ms) ease;
  }

  .task-row:hover {
    border-color: var(--rule-strong);
    background: color-mix(in srgb, var(--card) 88%, transparent);
  }

  .task-row.is-running {
    border-color: color-mix(in srgb, var(--green-700) 36%, var(--rule));
  }

  .row-body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .row-top {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .tag {
    font-size: 11.5px;
    font-weight: 500;
    padding: 1px 8px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--paper-2) 82%, transparent);
    border: 1px solid color-mix(in srgb, var(--rule) 80%, transparent);
    color: var(--ink-2);
  }

  .tag.is-running {
    background: color-mix(in srgb, var(--green-wash) 85%, transparent);
    border-color: color-mix(in srgb, var(--green-700) 28%, transparent);
    color: var(--green-800);
    font-weight: 600;
  }

  .row-time {
    font-size: 12px;
    color: var(--ink-3);
  }

  .row-title {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
    color: var(--ink);
    line-height: 1.4;
  }

  .row-summary {
    margin: 0;
    font-size: 13px;
    color: var(--ink-2);
    line-height: 1.55;
    overflow-wrap: anywhere;
  }

  .run-count {
    color: var(--ink-3);
  }

  .progress-block {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 2px;
  }

  .progress-meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .progress-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .progress-steps {
    flex-shrink: 0;
    font-size: 12px;
    color: var(--ink-3);
  }

  .progress-track {
    height: 4px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--rule) 65%, transparent);
    overflow: hidden;
  }

  .progress-fill {
    height: 100%;
    border-radius: 99px;
    background: var(--green-700);
    transition: width 200ms ease;
  }

  .progress-fill.is-indeterminate {
    width: 36%;
    animation: task-slide 1.5s ease-in-out infinite;
  }

  @keyframes task-slide {
    0% {
      transform: translateX(-100%);
    }
    100% {
      transform: translateX(300%);
    }
  }

  .row-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  .quiet-btn {
    padding: 6px 12px;
    border-radius: 9px;
    font-size: 12.5px;
    font-weight: 500;
    color: var(--ink-2);
    background: color-mix(in srgb, var(--paper-2) 72%, transparent);
    border: 1px solid color-mix(in srgb, var(--rule) 80%, transparent);
    transition:
      background-color var(--duration-fast, 160ms) ease,
      color var(--duration-fast, 160ms) ease,
      border-color var(--duration-fast, 160ms) ease;
  }

  .quiet-btn:hover:not(:disabled) {
    color: var(--ink);
    border-color: var(--rule-strong);
    background: color-mix(in srgb, var(--card) 92%, transparent);
  }

  .quiet-btn.is-accent {
    color: var(--green-800);
    background: color-mix(in srgb, var(--green-wash) 76%, transparent);
    border-color: color-mix(in srgb, var(--green-700) 26%, transparent);
    font-weight: 600;
  }

  .quiet-btn.is-accent:hover:not(:disabled) {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 42%, transparent);
  }

  .quiet-btn.is-danger:hover:not(:disabled) {
    color: var(--danger);
    background: color-mix(in srgb, var(--danger-wash) 72%, transparent);
    border-color: color-mix(in srgb, var(--danger) 30%, transparent);
  }

  .quiet-btn:disabled {
    opacity: 0.55;
    cursor: default;
  }

  .results-fold {
    border-radius: 14px;
    background: color-mix(in srgb, var(--card) 60%, transparent);
    border: 1px solid color-mix(in srgb, var(--rule) 75%, transparent);
    padding: 4px 14px;
  }

  .results-summary {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 11px 2px;
    cursor: pointer;
    list-style: none;
    user-select: none;
  }

  .results-summary::-webkit-details-marker {
    display: none;
  }

  .fold-chevron {
    margin-left: auto;
    color: var(--ink-3);
    display: inline-flex;
    transition: transform var(--duration-fast, 160ms) ease;
  }

  .results-fold[open] > .results-summary .fold-chevron {
    transform: rotate(180deg);
  }

  .results-list {
    list-style: none;
    margin: 0 0 10px;
    padding: 4px 0 0;
    border-top: 1px solid color-mix(in srgb, var(--rule) 65%, transparent);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .result-detail {
    border-radius: 10px;
    padding: 8px 10px;
    background: color-mix(in srgb, var(--paper) 55%, transparent);
  }

  .result-head {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    cursor: pointer;
    list-style: none;
    font-size: 13.5px;
    color: var(--ink);
  }

  .result-head::-webkit-details-marker {
    display: none;
  }

  .result-status {
    font-size: 11.5px;
    font-weight: 600;
    padding: 1px 7px;
    border-radius: 99px;
    background: var(--paper-2);
    color: var(--ink-2);
  }

  .result-status.is-done {
    background: color-mix(in srgb, var(--success-wash, var(--green-wash)) 80%, transparent);
    color: var(--success, var(--green-800));
  }

  .result-status.is-failed {
    background: color-mix(in srgb, var(--danger-wash) 80%, transparent);
    color: var(--danger);
  }

  .result-title {
    font-weight: 500;
    min-width: 0;
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .result-body {
    margin: 10px 0 2px;
    padding-top: 8px;
    border-top: 1px solid color-mix(in srgb, var(--rule) 55%, transparent);
    font-size: 13px;
    line-height: 1.65;
    color: var(--ink-2);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  @media (prefers-reduced-motion: reduce) {
    .progress-fill,
    .progress-fill.is-indeterminate,
    .fold-chevron,
    .task-row,
    .quiet-btn {
      animation: none;
      transition: none;
    }

    .progress-fill.is-indeterminate {
      width: 50%;
      transform: none;
    }
  }

  @media (max-width: 640px) {
    .task-row {
      flex-direction: column;
      align-items: stretch;
    }

    .row-actions {
      justify-content: flex-end;
    }
  }
</style>
