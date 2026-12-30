<script lang="ts">
  import { untrack } from 'svelte';
  import {
    createStudyTask,
    formatLocalDate,
    listStudyTasks,
    onPlannerChanged,
    setTaskStatus,
    updateSpace,
    type StudySpace,
    type StudyTask
  } from '../../lib';
  import Icon from '../Icon.svelte';

  interface Props {
    space: StudySpace;
    onOpenPlanner?: () => void;
    onChanged?: () => void;
  }

  let { space, onOpenPlanner, onChanged }: Props = $props();

  const todayStr = formatLocalDate(new Date());

  let tasks = $state<StudyTask[]>([]);
  let loadingTasks = $state(true);
  let busyIds = $state<Set<string>>(new Set());
  let creating = $state(false);
  let newTitle = $state('');
  let newDue = $state('');
  let taskError = $state('');
  let taskNotice = $state('');

  let notesEditing = $state(false);
  let notesDraft = $state('');
  let savingNotes = $state(false);
  let notesError = $state('');
  let notesNotice = $state('');
  let savedNotes = $state('');
  let savedForSpace = $state('');
  let lastPropNotes = untrack(() => space.notes);

  $effect(() => {
    const propNotes = space.notes;
    if (propNotes !== lastPropNotes) {
      lastPropNotes = propNotes;
      savedForSpace = '';
    }
  });

  let displayedNotes = $derived(
    savedForSpace === space.id ? savedNotes : (space.notes ?? '')
  );

  let loadSeq = 0;

  async function loadTasks(spaceId: string) {
    const seq = ++loadSeq;
    try {
      const rows = await listStudyTasks(spaceId);
      if (seq !== loadSeq) return;
      tasks = rows.filter((task) => task.deletedAt === undefined);
    } catch {
      if (seq === loadSeq) tasks = [];
    } finally {
      if (seq === loadSeq) loadingTasks = false;
    }
  }

  $effect(() => {
    const id = space.id;
    loadingTasks = true;
    void loadTasks(id);
    const unsub = onPlannerChanged(() => void loadTasks(id));
    return () => unsub();
  });

  let openTasks = $derived(
    tasks
      .filter((task) => task.status === 'todo' || task.status === 'doing')
      .sort(
        (a, b) =>
          (a.dueDate ?? '9999-12-31').localeCompare(b.dueDate ?? '9999-12-31') ||
          a.priority - b.priority ||
          b.createdAt - a.createdAt
      )
  );
  let doneCount = $derived(tasks.filter((task) => task.status === 'done').length);

  function shiftDay(dayStr: string, offsetDays: number): string {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayStr);
    if (!match) return '';
    const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    d.setDate(d.getDate() + offsetDays);
    return formatLocalDate(d);
  }

  function dueMeta(task: StudyTask): { label: string; tone: 'overdue' | 'today' | 'soon' | 'later' | 'none' } {
    if (!task.dueDate) return { label: '未排日期', tone: 'none' };
    if (task.dueDate < todayStr) return { label: `已逾期 ${task.dueDate}`, tone: 'overdue' };
    if (task.dueDate === todayStr) return { label: '今天截止', tone: 'today' };
    if (task.dueDate === shiftDay(todayStr, 1)) return { label: '明天截止', tone: 'soon' };
    return { label: `${task.dueDate} 截止`, tone: 'later' };
  }

  function priorityText(p: StudyTask['priority']): string {
    if (p === 1) return '高优先';
    if (p === 2) return '中优先';
    return '低优先';
  }

  function setBusy(id: string, busy: boolean) {
    const next = new Set(busyIds);
    if (busy) next.add(id);
    else next.delete(id);
    busyIds = next;
  }

  async function handleAddTask(e: SubmitEvent) {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title || creating) {
      if (!title) taskError = '请先写下要完成的事情';
      return;
    }
    creating = true;
    taskError = '';
    taskNotice = '';
    try {
      await createStudyTask({
        spaceId: space.id,
        title,
        dueDate: newDue.trim() || null
      });
      newTitle = '';
      newDue = '';
      taskNotice = `已添加任务「${title}」`;
      await loadTasks(space.id);
      onChanged?.();
    } catch (err) {
      taskError = err instanceof Error ? err.message : '添加任务失败';
    } finally {
      creating = false;
    }
  }

  async function handleToggleTask(task: StudyTask) {
    if (busyIds.has(task.id)) return;
    setBusy(task.id, true);
    taskError = '';
    try {
      const nextStatus = task.status === 'done' ? 'todo' : 'done';
      await setTaskStatus(task.id, nextStatus);
      await loadTasks(space.id);
      onChanged?.();
    } catch (err) {
      taskError = err instanceof Error ? err.message : '更新任务失败';
    } finally {
      setBusy(task.id, false);
    }
  }

  function startEditNotes() {
    notesDraft = displayedNotes;
    notesError = '';
    notesNotice = '';
    notesEditing = true;
  }

  async function handleSaveNotes() {
    if (savingNotes) return;
    savingNotes = true;
    notesError = '';
    notesNotice = '';
    try {
      await updateSpace(space.id, { notes: notesDraft });
      savedNotes = notesDraft.trim();
      savedForSpace = space.id;
      notesEditing = false;
      notesNotice = notesDraft.trim() ? '已保存课程备注' : '已清空课程备注';
      onChanged?.();
    } catch (err) {
      notesError = err instanceof Error ? err.message : '保存备注失败';
    } finally {
      savingNotes = false;
    }
  }
</script>

<section class="course-brief" aria-label="课程任务与备注" data-course-brief>
  <div class="brief-card tasks-card" data-course-tasks>
    <div class="brief-head">
      <div>
        <h2 class="brief-title">短期任务</h2>
        <p class="brief-sub">作业、小测、要交的材料</p>
      </div>
      <div class="brief-head-right">
        {#if !loadingTasks && openTasks.length > 0}
          <span class="brief-count">待办 {openTasks.length}</span>
        {/if}
        {#if onOpenPlanner}
          <button type="button" class="link-btn" onclick={onOpenPlanner}>
            完整学习规划
            <Icon name="chevron-down" size={13} />
          </button>
        {/if}
      </div>
    </div>

    <form class="quick-add" onsubmit={handleAddTask}>
      <input
        type="text"
        class="quick-input"
        placeholder="例如：第三章习题 P52、周五交实验报告"
        aria-label="添加短期任务"
        bind:value={newTitle}
      />
      <input
        type="date"
        class="quick-date"
        aria-label="任务截止日期"
        bind:value={newDue}
      />
      <button type="submit" class="btn btn-sm btn-primary" disabled={creating || !newTitle.trim()}>
        <Icon name="plus" size={14} />
        <span>{creating ? '添加中…' : '添加'}</span>
      </button>
    </form>

    {#if taskError}
      <p class="brief-msg is-error" role="alert">{taskError}</p>
    {/if}
    {#if taskNotice}
      <p class="brief-msg" role="status">{taskNotice}</p>
    {/if}

    {#if loadingTasks}
      <p class="brief-empty">正在读取任务…</p>
    {:else if openTasks.length === 0}
      <p class="brief-empty">暂无短期任务。作业、小测或要交的材料都可以记在这里。</p>
    {:else}
      <ul class="task-list">
        {#each openTasks as task (task.id)}
          {@const meta = dueMeta(task)}
          {@const busy = busyIds.has(task.id)}
          <li class="task-row" data-task-id={task.id}>
            <button
              type="button"
              class="task-check"
              aria-label={`完成任务：${task.title}`}
              aria-pressed="false"
              disabled={busy}
              onclick={() => void handleToggleTask(task)}
            >
              <span aria-hidden="true"></span>
            </button>
            <div class="task-body">
              <span class="task-title">{task.title}</span>
              <span class="task-meta">
                <span class="due-tag tone-{meta.tone}">{meta.label}</span>
                <span class="prio-tag prio-{task.priority}">{priorityText(task.priority)}</span>
                {#if task.description}
                  <span class="task-desc">{task.description}</span>
                {/if}
              </span>
            </div>
          </li>
        {/each}
      </ul>
      {#if doneCount > 0}
        <p class="done-note">已完成 {doneCount} 项，可在「完整学习规划」里回看或改期。</p>
      {/if}
    {/if}
  </div>

  <div class="brief-card notes-card" data-course-notes>
    <div class="brief-head">
      <div>
        <h2 class="brief-title">课程备注</h2>
        <p class="brief-sub">老师交代的事项，如考试范围、提交要求、注意事项</p>
      </div>
      {#if !notesEditing}
        <button type="button" class="btn btn-sm" onclick={startEditNotes}>
          <Icon name="pen" size={14} />
          <span>{displayedNotes ? '编辑' : '写备注'}</span>
        </button>
      {/if}
    </div>

    {#if notesError}
      <p class="brief-msg is-error" role="alert">{notesError}</p>
    {/if}
    {#if notesNotice}
      <p class="brief-msg" role="status">{notesNotice}</p>
    {/if}

    {#if notesEditing}
      <textarea
        class="notes-input"
        rows="4"
        placeholder="例如：周三前交纸质实验报告；期末不考第 7 章；老师要求带计算器…"
        aria-label="课程备注"
        bind:value={notesDraft}
      ></textarea>
      <div class="notes-actions">
        <button
          type="button"
          class="btn btn-sm"
          disabled={savingNotes}
          onclick={() => {
            notesEditing = false;
            notesError = '';
          }}
        >取消</button>
        <button
          type="button"
          class="btn btn-sm btn-primary"
          disabled={savingNotes}
          onclick={() => void handleSaveNotes()}
        >
          <Icon name="check" size={14} />
          <span>{savingNotes ? '保存中…' : '保存备注'}</span>
        </button>
      </div>
    {:else if displayedNotes}
      <p class="notes-text" data-notes-content>{displayedNotes}</p>
    {:else}
      <p class="brief-empty">还没有备注。老师口头交代的事情可以随手记在这里，安卓端也会同步显示。</p>
    {/if}
  </div>
</section>

<style>
  .course-brief {
    display: grid;
    grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
    gap: 12px;
    align-items: stretch;
  }

  .brief-card {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px 16px;
    border-radius: 14px;
    border: 1px solid var(--rule);
    background: var(--card);
    min-width: 0;
  }

  .brief-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }

  .brief-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 16px;
    font-weight: 650;
    color: var(--ink);
  }

  .brief-sub {
    margin: 3px 0 0;
    font-size: 12px;
    color: var(--ink-3);
    line-height: 1.4;
  }

  .brief-head-right {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .brief-count {
    padding: 1px 8px;
    border-radius: 99px;
    background: var(--green-wash);
    color: var(--green-800);
    font-size: 11.5px;
    font-weight: 650;
  }

  .link-btn {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    font-size: 12px;
    font-weight: 600;
    color: var(--green-700);
    padding: 3px 6px;
    border-radius: 7px;
  }

  .link-btn :global(svg) {
    transform: rotate(-90deg);
  }

  .link-btn:hover {
    background: var(--green-wash);
  }

  .quick-add {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto auto;
    gap: 6px;
    align-items: center;
  }

  .quick-input,
  .quick-date {
    height: 32px;
    padding: 0 10px;
    border-radius: 9px;
    border: 1px solid var(--rule);
    background: var(--paper);
    color: var(--ink);
    font: inherit;
    font-size: 12.5px;
    min-width: 0;
  }

  .quick-input::placeholder {
    color: var(--ink-3);
  }

  .quick-date {
    width: 128px;
  }

  .quick-add :global(.btn) {
    height: 32px;
    white-space: nowrap;
  }

  .brief-msg {
    margin: 0;
    font-size: 12px;
    color: var(--green-700);
  }

  .brief-msg.is-error {
    color: var(--danger);
  }

  .brief-empty {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--ink-3);
  }

  .task-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .task-row {
    display: flex;
    align-items: flex-start;
    gap: 9px;
    padding: 7px 0;
    border-top: 1px solid var(--rule);
  }

  .task-row:first-child {
    border-top: none;
    padding-top: 2px;
  }

  .task-check {
    flex: none;
    width: 20px;
    height: 20px;
    margin-top: 1px;
    border-radius: 6px;
    border: 1.5px solid var(--rule-strong, var(--rule));
    display: grid;
    place-items: center;
    background: var(--paper);
    transition: border-color var(--duration-fast) ease, background-color var(--duration-fast) ease;
  }

  .task-check span {
    width: 8px;
    height: 8px;
    border-radius: 2px;
    background: transparent;
  }

  .task-check:hover {
    border-color: var(--green-700);
    background: var(--green-wash);
  }

  .task-check:disabled {
    opacity: 0.5;
  }

  .task-body {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .task-title {
    font-size: 13.5px;
    font-weight: 600;
    color: var(--ink);
    line-height: 1.4;
    overflow-wrap: anywhere;
  }

  .task-meta {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    font-size: 11.5px;
  }

  .due-tag {
    font-weight: 600;
    color: var(--ink-3);
  }

  .due-tag.tone-overdue {
    color: var(--danger);
  }

  .due-tag.tone-today {
    color: var(--brass-ink);
  }

  .due-tag.tone-soon {
    color: var(--green-800);
  }

  .prio-tag {
    padding: 0 6px;
    border-radius: 99px;
    background: var(--paper-2);
    color: var(--ink-2);
  }

  .prio-tag.prio-1 {
    background: var(--danger-wash);
    color: var(--danger);
  }

  .prio-tag.prio-2 {
    background: var(--brass-wash);
    color: var(--brass-ink);
  }

  .task-desc {
    color: var(--ink-3);
    overflow-wrap: anywhere;
  }

  .done-note {
    margin: 2px 0 0;
    padding-top: 8px;
    border-top: 1px solid var(--rule);
    font-size: 11.5px;
    color: var(--ink-3);
  }

  .notes-text {
    margin: 0;
    font-size: 13.5px;
    line-height: 1.65;
    color: var(--ink);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    padding: 10px 12px;
    border-radius: 10px;
    background: var(--paper);
    border: 1px solid var(--rule);
  }

  .notes-input {
    width: 100%;
    min-height: 96px;
    padding: 9px 11px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--paper);
    color: var(--ink);
    font: inherit;
    font-size: 13px;
    line-height: 1.6;
    resize: vertical;
  }

  .notes-actions {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
  }

  @media (max-width: 860px) {
    .course-brief {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  @media (max-width: 520px) {
    .quick-add {
      grid-template-columns: minmax(0, 1fr) auto;
    }

    .quick-date {
      grid-column: 1 / -1;
      width: 100%;
    }
  }
</style>
