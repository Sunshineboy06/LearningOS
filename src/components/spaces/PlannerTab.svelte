<script lang="ts">
  import { revealAtlasEditor } from '../atlasDialog';
  import { nearest } from './examDates';
  import { listExamPlansForSpace, onExamPlansChanged } from '../../lib';
  import {
    addDaysToDateStr,
    aiConfigured,
    createStudyTask,
    deleteStudyTask,
    formatLocalDate,
    generateStudyPlan,
    getSpace,
    listWeekCalendar,
    moveTaskToDate,
    onPlannerChanged,
    onSpacesChanged,
    parseIsoDate,
    setTaskStatus,
    type GenerateStudyPlanResult,
    type StudySpace,
    type StudyTask,
    type StudyTaskPriority,
    type StudyTaskStatus,
    type WeekCalendar
  } from '../../lib';
  import Icon from '../Icon.svelte';

  interface Props {
    spaceId: string;
    onChanged?: () => void;
  }

  let { spaceId, onChanged }: Props = $props();

  const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  const STATUS_OPTIONS: Array<{ value: StudyTaskStatus; label: string }> = [
    { value: 'todo', label: '待办' },
    { value: 'doing', label: '进行中' },
    { value: 'done', label: '已完成' },
    { value: 'skipped', label: '跳过' }
  ];

  const PRIORITY_OPTIONS: Array<{ value: StudyTaskPriority; label: string }> = [
    { value: 1, label: 'P1 高优先' },
    { value: 2, label: 'P2 中优先' },
    { value: 3, label: 'P3 低优先' }
  ];

  function getMondayOf(date: Date): string {
    const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const diff = (d.getDay() + 6) % 7;
    d.setDate(d.getDate() - diff);
    return formatLocalDate(d);
  }

  const todayStr = formatLocalDate(new Date());

  let space = $state<StudySpace | undefined>(undefined);
  let weekStart = $state<string>(getMondayOf(new Date()));
  let calendar = $state<WeekCalendar | null>(null);
  let loading = $state(true);

  // Plan generation
  let dailyMinutes = $state(60);
  let generating = $state(false);
  let planResult = $state<GenerateStudyPlanResult | null>(null);
  let errorMsg = $state('');
  let noticeMsg = $state('');

  // Manual create form
  let showCreateForm = $state(false);
  let newTitle = $state('');
  let newDescription = $state('');
  let newPriority = $state<StudyTaskPriority>(2);
  let newMinutes = $state(30);
  let newDueDate = $state('');
  let creating = $state(false);

  // Drag & Drop + per-task controls
  let draggingTaskId = $state<string | null>(null);
  let dragOverTarget = $state<string | null>(null);
  let busyIds = $state<Set<string>>(new Set());
  let confirmingDeleteId = $state<string | null>(null);
  let showOutsideRange = $state(false);

  let loadSeq = 0;

  async function refresh() {
    const seq = ++loadSeq;
    try {
      const [sp, cal, plans] = await Promise.all([
        getSpace(spaceId),
        listWeekCalendar(spaceId, weekStart), listExamPlansForSpace(spaceId)
      ]);
      if (seq !== loadSeq) return;
      space = sp && { ...sp, examDate:nearest(plans)?.date ?? sp.examDate };
      calendar = cal;
    } catch (err) {
      if (seq === loadSeq) {
        errorMsg = err instanceof Error ? err.message : '加载学习规划失败';
      }
    } finally {
      if (seq === loadSeq) loading = false;
    }
  }

  $effect(() => {
    const currentSpace = spaceId;
    weekStart;
    if (!currentSpace) return;
    loading = true;
    void refresh();
    const unsubExam = onExamPlansChanged(() => void refresh());
    const unsubPlan = onPlannerChanged(() => {
      void refresh();
    });
    const unsubSpace = onSpacesChanged(() => {
      void refresh();
    });
    return () => {
      unsubExam();
      unsubPlan();
      unsubSpace();
    };
  });

  let examCountdown = $derived.by(() => {
    if (!space?.examDate) return null;
    try {
      const target = parseIsoDate(space.examDate);
      const today = parseIsoDate(todayStr);
      const diffDays = Math.round((target.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));
      return { date: space.examDate, diffDays };
    } catch {
      return null;
    }
  });

  let planHorizon = $derived.by(() => {
    const diff = examCountdown?.diffDays;
    if (diff === null || diff === undefined || diff < 0) {
      return { days: 7, label: '一键生成 7 天计划' };
    }
    if (diff === 0) {
      return { days: 1, label: '生成今天的学习计划' };
    }
    const days = Math.min(30, diff);
    return {
      days,
      label: diff <= 30 ? `生成到考试前（${days} 天）` : '生成未来 30 天计划'
    };
  });

  let weekSummary = $derived.by(() => {
    if (!calendar) {
      return { total: 0, done: 0, pending: 0, totalMinutes: 0, doneMinutes: 0 };
    }
    let total = 0;
    let done = 0;
    let pending = 0;
    let totalMinutes = 0;
    let doneMinutes = 0;
    for (const date of calendar.dates) {
      for (const task of calendar.days[date] ?? []) {
        total++;
        totalMinutes += task.estimatedMinutes;
        if (task.status === 'done') {
          done++;
          doneMinutes += task.estimatedMinutes;
        } else if (task.status === 'todo' || task.status === 'doing') {
          pending++;
        }
      }
    }
    return { total, done, pending, totalMinutes, doneMinutes };
  });

  let hasAi = $derived(aiConfigured());

  function setBusy(id: string, busy: boolean) {
    const next = new Set(busyIds);
    if (busy) next.add(id);
    else next.delete(id);
    busyIds = next;
  }

  function formatDayHeader(dateStr: string): { weekday: string; md: string; isToday: boolean } {
    try {
      const d = parseIsoDate(dateStr);
      const weekday = WEEKDAY_NAMES[d.getDay()];
      const md = `${d.getMonth() + 1}/${d.getDate()}`;
      return { weekday, md, isToday: dateStr === todayStr };
    } catch {
      return { weekday: '', md: dateStr, isToday: false };
    }
  }

  function dayTotalMinutes(tasks: StudyTask[]): number {
    return tasks.reduce((sum, t) => sum + (t.status === 'skipped' ? 0 : t.estimatedMinutes), 0);
  }

  function priorityLabel(p: StudyTaskPriority): string {
    if (p === 1) return '高';
    if (p === 2) return '中';
    return '低';
  }

  function statusLabel(status: StudyTaskStatus): string {
    return STATUS_OPTIONS.find((s) => s.value === status)?.label ?? '待办';
  }

  function shiftWeek(offsetDays: number) {
    weekStart = addDaysToDateStr(weekStart, offsetDays);
  }

  function jumpToCurrentWeek() {
    weekStart = getMondayOf(new Date());
  }

  function jumpToDateWeek(dateStr: string) {
    try {
      weekStart = getMondayOf(parseIsoDate(dateStr));
    } catch {
      // Ignore malformed date
    }
  }

  async function handleGeneratePlan() {
    if (generating) return;
    generating = true;
    errorMsg = '';
    noticeMsg = '';
    try {
      const minutes = Math.max(15, Math.min(360, Math.round(Number(dailyMinutes) || 60)));
      dailyMinutes = minutes;
      const res = await generateStudyPlan(spaceId, {
        days: planHorizon.days,
        dailyMinutes: minutes,
        startDate: todayStr,
        useAi: true
      });
      planResult = res;
      weekStart = getMondayOf(new Date());
      await refresh();
      onChanged?.();
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : '生成学习计划失败';
    } finally {
      generating = false;
    }
  }

  async function handleCreateTask(e: SubmitEvent) {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) {
      errorMsg = '请输入任务标题';
      return;
    }
    creating = true;
    errorMsg = '';
    noticeMsg = '';
    try {
      await createStudyTask({
        spaceId,
        title,
        description: newDescription.trim() || undefined,
        priority: newPriority,
        estimatedMinutes: Math.max(5, Math.min(480, Math.round(Number(newMinutes) || 30))),
        dueDate: newDueDate.trim() || null
      });
      newTitle = '';
      newDescription = '';
      newPriority = 2;
      newMinutes = 30;
      newDueDate = '';
      showCreateForm = false;
      noticeMsg = `已添加任务「${title}」。`;
      await refresh();
      onChanged?.();
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : '新建任务失败';
    } finally {
      creating = false;
    }
  }

  async function handleMoveTask(taskId: string, targetDate: string | null) {
    setBusy(taskId, true);
    errorMsg = '';
    try {
      await moveTaskToDate(taskId, targetDate);
      noticeMsg = targetDate ? `已将任务改期至 ${targetDate}。` : '已将任务移回未排期任务池。';
      await refresh();
      onChanged?.();
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : '调整任务日期失败';
    } finally {
      setBusy(taskId, false);
    }
  }

  async function handleStatusChange(taskId: string, nextStatus: StudyTaskStatus) {
    setBusy(taskId, true);
    errorMsg = '';
    try {
      await setTaskStatus(taskId, nextStatus);
      await refresh();
      onChanged?.();
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : '更新任务状态失败';
    } finally {
      setBusy(taskId, false);
    }
  }

  async function handleDeleteTask(task: StudyTask) {
    setBusy(task.id, true);
    errorMsg = '';
    try {
      await deleteStudyTask(task.id);
      confirmingDeleteId = null;
      noticeMsg = `已将任务「${task.title}」移入回收站。`;
      await refresh();
      onChanged?.();
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : '删除任务失败';
    } finally {
      setBusy(task.id, false);
    }
  }

  function onTaskDragStart(e: DragEvent, taskId: string) {
    draggingTaskId = taskId;
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', taskId);
    }
  }

  function onTaskDragEnd() {
    draggingTaskId = null;
    dragOverTarget = null;
  }

  function onDropZoneDragOver(e: DragEvent, targetKey: string) {
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    dragOverTarget = targetKey;
  }

  function onDropZoneDragLeave(targetKey: string) {
    if (dragOverTarget === targetKey) {
      dragOverTarget = null;
    }
  }

  function onDropZoneDrop(e: DragEvent, targetDate: string | null) {
    e.preventDefault();
    const id = e.dataTransfer?.getData('text/plain') || draggingTaskId;
    draggingTaskId = null;
    dragOverTarget = null;
    if (id) {
      void handleMoveTask(id, targetDate);
    }
  }
</script>

<div class="planner-tab" data-tour="space-planner">
  <!-- 顶栏：考试倒计时与一键生成计划 -->
  <section class="planner-hero tile-card" aria-label="学习规划控制台" data-tour="space-planner-hero">
    <div class="hero-main">
      <div class="hero-info">
        <div class="hero-title-row">
          <h2 class="section-title">学习规划与周历排期</h2>
          {#if examCountdown}
            <span
              class="exam-pill"
              class:is-urgent={examCountdown.diffDays >= 0 && examCountdown.diffDays <= 14}
              class:is-past={examCountdown.diffDays < 0}
            >
              <Icon name="calendar" size={13} />
              {#if examCountdown.diffDays > 0}
                距目标考试还有 {examCountdown.diffDays} 天（{examCountdown.date}）
              {:else if examCountdown.diffDays === 0}
                今天是目标考试日（{examCountdown.date}）
              {:else}
                考试日已过 {Math.abs(examCountdown.diffDays)} 天（{examCountdown.date}）
              {/if}
            </span>
          {:else}
            <span class="exam-pill is-unset">
              <Icon name="calendar" size={13} />
              未设定目标考试日期
            </span>
          {/if}
        </div>
        <p class="section-desc">
          结合薄弱知识点、未读资料、未掌握错题与到期闪卡排布任务。支持拖拽卡片或通过下拉框改期。
        </p>
      </div>

      <div class="hero-controls">
        <div class="budget-field">
          <label for="daily-minutes-input">每日预算</label>
          <div class="budget-input-wrap">
            <input
              id="daily-minutes-input"
              type="number"
              class="field-input budget-input"
              min="15"
              max="360"
              step="5"
              bind:value={dailyMinutes}
            />
            <span class="unit">分钟</span>
          </div>
        </div>

        <button
          type="button"
          class="btn btn-primary btn-sm"
          disabled={generating}
          onclick={handleGeneratePlan}
        >
          <Icon name="sparkles" size={15} />
          {generating ? '生成计划中…' : planHorizon.label}
        </button>

        <button
          type="button"
          class="btn btn-sm"
          onclick={() => (showCreateForm = !showCreateForm)}
        >
          <Icon name={showCreateForm ? 'minus' : 'plus'} size={15} />
          {showCreateForm ? '收起新建表单' : '手动新建任务'}
        </button>
      </div>
    </div>

    <div class="hero-footnote">
      <span class="engine-badge" class:is-ai={hasAi}>
        {hasAi ? 'AI 规划引擎已就绪（失败自动降级本地规则）' : '当前为本地规则排期模式（配置 AI 后可启用智能拆解）'}
      </span>
      <div class="week-kpis">
        <span>本周共 <strong>{weekSummary.total}</strong> 项</span>
        <span>已完成 <strong>{weekSummary.done}</strong></span>
        <span>待办/进行 <strong>{weekSummary.pending}</strong></span>
        <span>总计 <strong>{weekSummary.totalMinutes}</strong> 分钟</span>
      </div>
    </div>
  </section>

  <!-- 生成结果与提示 -->
  {#if planResult}
    <div class="plan-banner tile-card" role="status">
      <div class="plan-banner-head">
        <span class="source-pill" class:is-ai={planResult.source === 'ai'}>
          {planResult.source === 'ai' ? 'AI 智能生成' : '本地规则生成'}
        </span>
        <strong>{planResult.tasks.length > 0 ? `已新增 ${planResult.tasks.length} 项学习任务` : '没有新增任务'}</strong>
        <button
          type="button"
          class="dismiss-btn"
          aria-label="关闭规划摘要"
          onclick={() => (planResult = null)}
        >
          <Icon name="close" size={14} />
        </button>
      </div>
      <p class="plan-summary">{planResult.summary}</p>
      {#if planResult.fallbackReason}
        <p class="plan-fallback">{planResult.fallbackReason}</p>
      {/if}
    </div>
  {/if}

  {#if noticeMsg}
    <div class="alert alert-success" role="status">
      <span>{noticeMsg}</span>
      <button type="button" class="dismiss-btn" aria-label="关闭提示" onclick={() => (noticeMsg = '')}>
        <Icon name="close" size={14} />
      </button>
    </div>
  {/if}

  {#if errorMsg}
    <div class="alert alert-error" role="alert">
      <span>{errorMsg}</span>
      <button type="button" class="dismiss-btn" aria-label="关闭错误" onclick={() => (errorMsg = '')}>
        <Icon name="close" size={14} />
      </button>
    </div>
  {/if}

  <!-- 手动新建任务表单 -->
  {#if showCreateForm}
    <form class="create-card tile-card" use:revealAtlasEditor onsubmit={handleCreateTask}>
      <h3 class="card-subtitle">新建学习任务</h3>
      <div class="form-grid">
        <div class="form-field is-wide">
          <label for="task-title">任务标题 *</label>
          <input
            id="task-title"
            type="text"
            class="field-input"
            placeholder="例如：梳理第 3 章线性变换证明并完成 5 道例题"
            bind:value={newTitle}
            required
          />
        </div>

        <div class="form-field">
          <label for="task-priority">优先级</label>
          <select id="task-priority" class="field-select" bind:value={newPriority}>
            {#each PRIORITY_OPTIONS as opt}
              <option value={opt.value}>{opt.label}</option>
            {/each}
          </select>
        </div>

        <div class="form-field">
          <label for="task-minutes">预计用时（分钟）</label>
          <input
            id="task-minutes"
            type="number"
            class="field-input"
            min="5"
            max="480"
            step="5"
            bind:value={newMinutes}
          />
        </div>

        <div class="form-field">
          <label for="task-due">截止/排期日期（留空入未排期池）</label>
          <input
            id="task-due"
            type="date"
            class="field-input"
            bind:value={newDueDate}
          />
        </div>

        <div class="form-field is-wide">
          <label for="task-desc">执行备注（可选）</label>
          <textarea
            id="task-desc"
            class="field-textarea"
            rows="2"
            placeholder="写下具体章节、页码或检验标准…"
            bind:value={newDescription}
          ></textarea>
        </div>
      </div>

      <div class="form-actions">
        <button type="button" class="btn btn-sm" onclick={() => (showCreateForm = false)}>取消</button>
        <button type="submit" class="btn btn-primary btn-sm" disabled={creating}><Icon name="check" size={16} />
          {creating ? '保存中…' : '保存任务'}
        </button>
      </div>
    </form>
  {/if}

  <!-- 周导航栏 -->
  <div class="week-nav">
    <div class="week-nav-left">
      <button type="button" class="btn btn-sm" onclick={() => shiftWeek(-7)}>上一周</button>
      <button type="button" class="btn btn-sm" onclick={jumpToCurrentWeek}><Icon name="back" size={16} />回到本周</button>
      <button type="button" class="btn btn-sm" onclick={() => shiftWeek(7)}>下一周</button>
    </div>
    {#if calendar}
      <div class="week-range">
        <Icon name="calendar" size={14} />
        <span>{calendar.startDate} ~ {calendar.endDate}</span>
      </div>
    {/if}
  </div>

  <!-- 7 天周历网格 -->
  {#if loading && !calendar}
    <div class="empty-box tile-card">正在加载周历与学习任务…</div>
  {:else if calendar}
    <div class="calendar-scroll">
      <div class="calendar-grid" role="region" aria-label="7 天周历排期" data-tour="space-planner-week">
        {#each calendar.dates as dateStr (dateStr)}
          {@const dayTasks = calendar.days[dateStr] ?? []}
          {@const hdr = formatDayHeader(dateStr)}
          {@const dayMins = dayTotalMinutes(dayTasks)}
          {@const isDropOver = dragOverTarget === dateStr}
          <section
            class="day-col"
            class:is-today={hdr.isToday}
            class:is-drop-over={isDropOver}
            aria-label="{hdr.weekday} {dateStr}，共 {dayTasks.length} 项任务"
            ondragover={(e) => onDropZoneDragOver(e, dateStr)}
            ondragleave={() => onDropZoneDragLeave(dateStr)}
            ondrop={(e) => onDropZoneDrop(e, dateStr)}
          >
            <header class="day-head">
              <div class="day-head-top">
                <span class="day-weekday">{hdr.weekday}</span>
                {#if hdr.isToday}
                  <span class="today-tag">今天</span>
                {/if}
                <span class="day-md">{hdr.md}</span>
              </div>
              <div class="day-load">
                <span>{dayTasks.length} 项</span>
                <span class:is-over-budget={dayMins > dailyMinutes}>{dayMins} 分钟</span>
              </div>
            </header>

            <div class="day-body">
              {#if dayTasks.length === 0}
                <div class="day-empty">拖拽任务至此</div>
              {:else}
                {#each dayTasks as task (task.id)}
                  {@const busy = busyIds.has(task.id)}
                  <article
                    class="task-card status-{task.status}"
                    class:is-dragging={draggingTaskId === task.id}
                    draggable="true"
                    ondragstart={(e) => onTaskDragStart(e, task.id)}
                    ondragend={onTaskDragEnd}
                  >
                    <div class="task-top">
                      <span class="prio-badge prio-{task.priority}">P{task.priority} {priorityLabel(task.priority)}</span>
                      <span class="mins-badge">{task.estimatedMinutes}m</span>
                      {#if task.sourceType === 'ai'}
                        <span class="ai-chip">AI</span>
                      {/if}
                    </div>

                    <div class="task-title">{task.title}</div>
                    {#if task.description}
                      <p class="task-desc">{task.description}</p>
                    {/if}

                    <div class="task-controls">
                      <label class="sr-only" for="st-{task.id}">任务状态</label>
                      <select
                        id="st-{task.id}"
                        class="mini-select"
                        value={task.status}
                        disabled={busy}
                        onchange={(e) => handleStatusChange(task.id, e.currentTarget.value as StudyTaskStatus)}
                      >
                        {#each STATUS_OPTIONS as opt}
                          <option value={opt.value}>{opt.label}</option>
                        {/each}
                      </select>

                      <label class="sr-only" for="dt-{task.id}">改期到其他日期</label>
                      <select
                        id="dt-{task.id}"
                        class="mini-select"
                        value={task.dueDate ?? ''}
                        disabled={busy}
                        onchange={(e) => handleMoveTask(task.id, e.currentTarget.value || null)}
                      >
                        <option value="">移回未排期</option>
                        {#each calendar.dates as dOpt}
                          {@const dHdr = formatDayHeader(dOpt)}
                          <option value={dOpt}>{dHdr.weekday} {dHdr.md}</option>
                        {/each}
                      </select>

                      {#if confirmingDeleteId === task.id}
                        <button
                          type="button"
                          class="tiny-btn is-danger"
                          disabled={busy}
                          onclick={() => handleDeleteTask(task)}
                        >
                          删
                        </button>
                        <button
                          type="button"
                          class="tiny-btn"
                          onclick={() => (confirmingDeleteId = null)}
                        >
                          取消
                        </button>
                      {:else}
                        <button
                          type="button"
                          class="tiny-icon-btn"
                          aria-label="删除任务"
                          title="移入回收站"
                          disabled={busy}
                          onclick={() => (confirmingDeleteId = task.id)}
                        >
                          <Icon name="trash" size={13} />
                        </button>
                      {/if}
                    </div>
                  </article>
                {/each}
              {/if}
            </div>
          </section>
        {/each}
      </div>
    </div>

    <!-- 未排期任务池（支持拖入取消排期，或拖出到任意日期列） -->
    <section
      class="pool-section tile-card"
      class:is-drop-over={dragOverTarget === 'unscheduled'}
      aria-label="未排期任务池"
      ondragover={(e) => onDropZoneDragOver(e, 'unscheduled')}
      ondragleave={() => onDropZoneDragLeave('unscheduled')}
      ondrop={(e) => onDropZoneDrop(e, null)}
    >
      <div class="pool-head">
        <div>
          <h3 class="card-subtitle">未排期任务池（{calendar.unscheduled.length}）</h3>
          <p class="card-hint">拖到上方任意日期列即可排期，或将周历中的任务拖回此处暂存。</p>
        </div>
        <button
          type="button"
          class="btn btn-sm"
          onclick={() => {
            newDueDate = '';
            showCreateForm = true;
          }}
        >
          <Icon name="plus" size={14} />
          加入任务池
        </button>
      </div>

      {#if calendar.unscheduled.length === 0}
        <div class="pool-empty" data-tour="space-planner-pool">暂无未排期任务。点击上方「生成计划」或「手动新建任务」开始规划。</div>
      {:else}
        <div class="pool-grid" data-tour="space-planner-pool">
          {#each calendar.unscheduled as task (task.id)}
            {@const busy = busyIds.has(task.id)}
            <article
              class="task-card status-{task.status}"
              class:is-dragging={draggingTaskId === task.id}
              draggable="true"
              ondragstart={(e) => onTaskDragStart(e, task.id)}
              ondragend={onTaskDragEnd}
            >
              <div class="task-top">
                <span class="prio-badge prio-{task.priority}">P{task.priority} {priorityLabel(task.priority)}</span>
                <span class="mins-badge">{task.estimatedMinutes} 分钟</span>
                <span class="status-tag">{statusLabel(task.status)}</span>
              </div>

              <div class="task-title">{task.title}</div>
              {#if task.description}
                <p class="task-desc">{task.description}</p>
              {/if}

              <div class="task-controls">
                <label class="sr-only" for="pool-st-{task.id}">任务状态</label>
                <select
                  id="pool-st-{task.id}"
                  class="mini-select"
                  value={task.status}
                  disabled={busy}
                  onchange={(e) => handleStatusChange(task.id, e.currentTarget.value as StudyTaskStatus)}
                >
                  {#each STATUS_OPTIONS as opt}
                    <option value={opt.value}>{opt.label}</option>
                  {/each}
                </select>

                <label class="sr-only" for="pool-dt-{task.id}">排期到本周日期</label>
                <select
                  id="pool-dt-{task.id}"
                  class="mini-select"
                  value=""
                  disabled={busy}
                  onchange={(e) => {
                    if (e.currentTarget.value) {
                      void handleMoveTask(task.id, e.currentTarget.value);
                    }
                  }}
                >
                  <option value="">安排到本周…</option>
                  {#each calendar.dates as dOpt}
                    {@const dHdr = formatDayHeader(dOpt)}
                    <option value={dOpt}>{dHdr.weekday} {dHdr.md}</option>
                  {/each}
                </select>

                {#if confirmingDeleteId === task.id}
                  <button
                    type="button"
                    class="tiny-btn is-danger"
                    disabled={busy}
                    onclick={() => handleDeleteTask(task)}
                  >
                    确认删除
                  </button>
                  <button type="button" class="tiny-btn" onclick={() => (confirmingDeleteId = null)}>
                    取消
                  </button>
                {:else}
                  <button
                    type="button"
                    class="tiny-icon-btn"
                    aria-label="删除任务"
                    disabled={busy}
                    onclick={() => (confirmingDeleteId = task.id)}
                  >
                    <Icon name="trash" size={13} />
                  </button>
                {/if}
              </div>
            </article>
          {/each}
        </div>
      {/if}
    </section>

    <!-- 其他周的任务 -->
    {#if calendar.outsideRange.length > 0}
      <section class="outside-section tile-card">
        <button
          type="button"
          class="outside-toggle"
          aria-expanded={showOutsideRange}
          onclick={() => (showOutsideRange = !showOutsideRange)}
        >
          <span>其他周已排期任务（{calendar.outsideRange.length} 项）</span>
          <Icon name={showOutsideRange ? 'chevron-up' : 'chevron-down'} size={15} />
        </button>

        {#if showOutsideRange}
          <ul class="outside-list">
            {#each calendar.outsideRange as task (task.id)}
              <li class="outside-row">
                <div class="outside-main">
                  <span class="prio-badge prio-{task.priority}">P{task.priority}</span>
                  <span class="outside-date">{task.dueDate}</span>
                  <span class="outside-title" class:is-done={task.status === 'done'}>{task.title}</span>
                  <span class="mins-badge">{task.estimatedMinutes}m</span>
                </div>
                <div class="outside-actions">
                  {#if task.dueDate}
                    <button
                      type="button"
                      class="btn btn-ghost btn-sm"
                      onclick={() => jumpToDateWeek(task.dueDate!)}
                    >
                      跳到该周
                    </button>
                  {/if}
                  <button
                    type="button"
                    class="btn btn-ghost btn-sm"
                    onclick={() => handleMoveTask(task.id, todayStr)}
                  ><Icon name="calendar" size={16} />
                    移到今天
                  </button>
                </div>
              </li>
            {/each}
          </ul>
        {/if}
      </section>
    {/if}
  {/if}
</div>

<style>
  .planner-tab {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .planner-hero {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .hero-main {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 14px;
    flex-wrap: wrap;
  }

  .hero-info {
    flex: 1 1 320px;
    min-width: 0;
  }

  .hero-title-row {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }

  .section-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 18px;
    font-weight: 600;
    color: var(--ink);
  }

  .section-desc {
    margin: 6px 0 0;
    font-size: 13px;
    color: var(--ink-2);
  }

  .exam-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 10px;
    border-radius: 99px;
    font-size: 12px;
    font-weight: 600;
    background: var(--green-wash);
    color: var(--green-800);
  }

  .exam-pill.is-urgent {
    background: var(--brass-wash);
    color: var(--brass-ink);
  }

  .exam-pill.is-past {
    background: var(--danger-wash);
    color: var(--danger);
  }

  .exam-pill.is-unset {
    background: var(--paper-2);
    color: var(--ink-3);
    font-weight: 500;
  }

  .hero-controls {
    display: flex;
    align-items: flex-end;
    gap: 8px;
    flex-wrap: wrap;
  }

  .budget-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .budget-field label {
    font-size: 11.5px;
    color: var(--ink-3);
  }

  .budget-input-wrap {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .budget-input {
    width: 78px;
    padding: 5px 8px;
    font-size: 13px;
    min-height: 30px;
  }

  .unit {
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .hero-footnote {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    padding-top: 10px;
    border-top: 1px solid var(--rule);
    font-size: 12px;
    color: var(--ink-2);
  }

  .engine-badge {
    display: inline-flex;
    align-items: center;
    padding: 2px 9px;
    border-radius: 99px;
    background: var(--paper-2);
    color: var(--ink-3);
    border: 1px solid var(--rule);
  }

  .engine-badge.is-ai {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 30%, transparent);
    color: var(--green-800);
  }

  .week-kpis {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
  }

  .week-kpis strong {
    color: var(--ink);
  }

  .plan-banner {
    background: var(--paper-2);
    border-color: color-mix(in srgb, var(--green-700) 35%, var(--rule));
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .plan-banner-head {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13.5px;
    color: var(--ink);
  }

  .plan-banner-head .dismiss-btn {
    margin-left: auto;
  }

  .source-pill {
    padding: 2px 8px;
    border-radius: 99px;
    font-size: 11px;
    font-weight: 600;
    background: var(--brass-wash);
    color: var(--brass-ink);
  }

  .source-pill.is-ai {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .plan-summary {
    margin: 0;
    font-size: 13px;
    color: var(--ink-2);
  }

  .plan-fallback {
    margin: 0;
    font-size: 12px;
    color: var(--brass-ink);
  }

  .alert {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .dismiss-btn {
    color: var(--ink-3);
    display: inline-flex;
    padding: 4px;
    border-radius: 6px;
  }

  .dismiss-btn:hover {
    background: var(--paper-2);
    color: var(--ink);
  }

  .create-card {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .card-subtitle {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
    color: var(--ink);
  }

  .card-hint {
    margin: 2px 0 0;
    font-size: 12.5px;
    color: var(--ink-3);
  }

  .form-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
  }

  .form-field {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .form-field.is-wide {
    grid-column: 1 / -1;
  }

  .form-field label {
    font-size: 12px;
    font-weight: 500;
    color: var(--ink-2);
  }

  .form-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }

  .week-nav {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }

  .week-nav-left {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .week-range {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    font-weight: 600;
    color: var(--ink-2);
  }

  .calendar-scroll {
    overflow-x: auto;
    padding-bottom: 4px;
  }

  .calendar-grid {
    display: grid;
    grid-template-columns: repeat(7, minmax(175px, 1fr));
    gap: 10px;
    min-width: 1050px;
  }

  .day-col {
    display: flex;
    flex-direction: column;
    min-height: 280px;
    border-radius: 14px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    overflow: hidden;
    transition: border-color var(--duration-fast) ease, background-color var(--duration-fast) ease;
  }

  .day-col.is-today {
    border-color: color-mix(in srgb, var(--green-700) 50%, var(--rule));
    background: color-mix(in srgb, var(--green-wash) 35%, var(--paper-2));
  }

  .day-col.is-drop-over {
    border-color: var(--green-700);
    background: var(--green-wash);
  }

  .day-head {
    padding: 10px 11px 8px;
    border-bottom: 1px solid var(--rule);
    background: var(--card);
  }

  .day-head-top {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .day-weekday {
    font-size: 13px;
    font-weight: 700;
    color: var(--ink);
  }

  .today-tag {
    padding: 1px 6px;
    border-radius: 99px;
    font-size: 10.5px;
    font-weight: 600;
    background: var(--btn-bg);
    color: var(--btn-fg);
  }

  .day-md {
    margin-left: auto;
    font-size: 12px;
    color: var(--ink-3);
    font-family: var(--font-mono);
  }

  .day-load {
    margin-top: 4px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 11.5px;
    color: var(--ink-3);
  }

  .day-load .is-over-budget {
    color: var(--brass-ink);
    font-weight: 600;
  }

  .day-body {
    flex: 1;
    padding: 8px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .day-empty {
    flex: 1;
    min-height: 76px;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 1px dashed var(--rule);
    border-radius: 10px;
    font-size: 12px;
    color: var(--ink-3);
  }

  .task-card {
    padding: 9px 10px;
    border-radius: 11px;
    border: 1px solid var(--rule);
    background: var(--card);
    box-shadow: var(--shadow);
    display: flex;
    flex-direction: column;
    gap: 6px;
    cursor: grab;
    transition: border-color var(--duration-fast) ease, opacity var(--duration-fast) ease;
  }

  .task-card:active {
    cursor: grabbing;
  }

  .task-card.is-dragging {
    opacity: 0.45;
  }

  .task-card.status-done {
    opacity: 0.72;
    border-color: color-mix(in srgb, var(--success) 35%, var(--rule));
  }

  .task-card.status-done .task-title {
    text-decoration: line-through;
    color: var(--ink-3);
  }

  .task-card.status-doing {
    border-left: 3px solid var(--brass);
  }

  .task-card.status-skipped {
    opacity: 0.58;
  }

  .task-top {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-wrap: wrap;
  }

  .prio-badge,
  .mins-badge,
  .ai-chip,
  .status-tag {
    display: inline-flex;
    align-items: center;
    padding: 1px 6px;
    border-radius: 99px;
    font-size: 10.5px;
    font-weight: 600;
  }

  .prio-badge.prio-1 {
    background: var(--danger-wash);
    color: var(--danger);
  }

  .prio-badge.prio-2 {
    background: var(--brass-wash);
    color: var(--brass-ink);
  }

  .prio-badge.prio-3 {
    background: var(--paper-2);
    color: var(--ink-3);
  }

  .mins-badge {
    background: var(--paper-2);
    color: var(--ink-2);
    font-weight: 500;
  }

  .ai-chip {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .status-tag {
    background: var(--paper-2);
    color: var(--ink-2);
    margin-left: auto;
  }

  .task-title {
    font-size: 13px;
    font-weight: 600;
    color: var(--ink);
    line-height: 1.4;
    word-break: break-word;
  }

  .task-desc {
    margin: 0;
    font-size: 11.5px;
    color: var(--ink-3);
    line-height: 1.45;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }

  .task-controls {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-wrap: wrap;
    margin-top: 2px;
  }

  .mini-select {
    flex: 1 1 68px;
    min-width: 0;
    padding: 3px 6px;
    border-radius: 7px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    font-size: 11px;
    color: var(--ink-2);
  }

  .tiny-icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border-radius: 6px;
    color: var(--ink-3);
  }

  .tiny-icon-btn:hover {
    background: var(--danger-wash);
    color: var(--danger);
  }

  .tiny-btn {
    padding: 2px 6px;
    border-radius: 6px;
    font-size: 11px;
    border: 1px solid var(--rule);
    color: var(--ink-2);
  }

  .tiny-btn.is-danger {
    background: var(--danger-wash);
    border-color: color-mix(in srgb, var(--danger) 35%, transparent);
    color: var(--danger);
    font-weight: 600;
  }

  .pool-section {
    display: flex;
    flex-direction: column;
    gap: 12px;
    transition: border-color var(--duration-fast) ease, background-color var(--duration-fast) ease;
  }

  .pool-section.is-drop-over {
    border-color: var(--green-700);
    background: var(--green-wash);
  }

  .pool-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }

  .pool-empty {
    padding: 18px;
    border-radius: 10px;
    border: 1px dashed var(--rule);
    text-align: center;
    font-size: 13px;
    color: var(--ink-3);
  }

  .pool-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
    gap: 10px;
  }

  .outside-section {
    padding: 12px 16px;
  }

  .outside-toggle {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 13.5px;
    font-weight: 600;
    color: var(--ink-2);
  }

  .outside-list {
    list-style: none;
    margin: 10px 0 0;
    padding: 10px 0 0;
    border-top: 1px solid var(--rule);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .outside-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    font-size: 13px;
  }

  .outside-main {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    min-width: 0;
  }

  .outside-date {
    font-family: var(--font-mono);
    font-size: 12px;
    color: var(--ink-3);
  }

  .outside-title {
    color: var(--ink);
    font-weight: 500;
  }

  .outside-title.is-done {
    text-decoration: line-through;
    color: var(--ink-3);
  }

  .outside-actions {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .empty-box {
    text-align: center;
    padding: 36px 20px;
    color: var(--ink-2);
  }

  @media (max-width: 760px) {
    .form-grid {
      grid-template-columns: 1fr;
    }

    .calendar-grid {
      min-width: 0;
      grid-template-columns: 1fr;
    }

    .day-col {
      min-height: 0;
    }
  }
</style>
