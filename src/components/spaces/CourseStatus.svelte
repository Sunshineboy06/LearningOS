<script lang="ts">
  import {
    listWeekCalendar,
    onPlannerChanged,
    type ExamPlan,
    type SpaceStats,
    type StudyTask,
    type WeekCalendar
  } from '../../lib';
  import CourseExamCard from './CourseExamCard.svelte';

  interface Props {
    spaceId: string;
    spaceName: string;
    mastery: number;
    stats: SpaceStats | null;
    plans: ExamPlan[];
    selected?: ExamPlan;
    choose: (id: string) => void;
    onOpenPlanner: () => void;
    onOpenTab?: (tab: 'lessons' | 'knowledge') => void;
  }

  let {
    spaceId,
    spaceName,
    mastery,
    stats,
    plans,
    selected,
    choose,
    onOpenPlanner,
    onOpenTab
  }: Props = $props();

  let calendar = $state<WeekCalendar | null>(null);
  let loadSeq = 0;

  async function refreshCalendar() {
    const seq = ++loadSeq;
    try {
      const cal = await listWeekCalendar(spaceId);
      if (seq !== loadSeq) return;
      calendar = cal;
    } catch {
      if (seq === loadSeq) calendar = null;
    }
  }

  let spaceKey = $derived(spaceId);
  $effect(() => {
    void spaceKey;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void refreshCalendar();
      }, 80);
    };
    void refreshCalendar();
    const unsub = onPlannerChanged(schedule);
    return () => {
      unsub();
      if (timer !== null) clearTimeout(timer);
    };
  });

  let weekTasks = $derived.by(() => {
    const cal = calendar;
    if (!cal) return [] as StudyTask[];
    const list: StudyTask[] = [];
    for (const date of cal.dates) list.push(...(cal.days[date] ?? []));
    return list
      .filter((task) => task.status !== 'skipped')
      .sort(
        (a, b) =>
          (a.dueDate ?? '9999-12-31').localeCompare(b.dueDate ?? '9999-12-31') ||
          a.priority - b.priority ||
          a.createdAt - b.createdAt
      );
  });
  let weekTotal = $derived(weekTasks.length);
  let weekDone = $derived(weekTasks.filter((task) => task.status === 'done').length);
  let weekPct = $derived(weekTotal > 0 ? Math.round((weekDone / weekTotal) * 100) : 0);
  let previewTasks = $derived(weekTasks.slice(0, 2));
  let knowledgeCount = $derived(stats?.knowledgeCount ?? 0);
  let weakCount = $derived(stats?.weakKnowledgeCount ?? 0);
  let hasEnoughKnowledge = $derived(knowledgeCount >= 3);
  let isEmptyCourse = $derived(
    mastery <= 0 &&
      knowledgeCount === 0 &&
      (stats?.materialsTotal ?? 0) === 0 &&
      (stats?.pendingTasksCount ?? 0) === 0 &&
      (stats?.completedTasksCount ?? 0) === 0 &&
      (stats?.flashcardsTotal ?? 0) === 0 &&
      (stats?.openWrongQuestionsCount ?? 0) === 0 &&
      weekTotal === 0 &&
      plans.length === 0
  );
</script>

<section class="course-status" class:is-blank={isEmptyCourse} aria-label="课程状态条">
  {#if !isEmptyCourse && hasEnoughKnowledge}
    <div class="mastery-card" aria-label={`综合掌握度 ${Math.round(mastery)}%`}>
      <strong>{Math.round(mastery)}%</strong>
      <span>综合掌握度</span>
      <small>
        {knowledgeCount} 个知识点{weakCount > 0 ? ` · ${weakCount} 个薄弱` : ''}
      </small>
    </div>
  {:else if !isEmptyCourse}
    <div class="mastery-guide" aria-label="建立知识点引导">
      <strong>先攒几个知识点</strong>
      <small>
        {knowledgeCount > 0
          ? `目前只有 ${knowledgeCount} 个知识点，至少 3 个后综合掌握度才有参考价值。`
          : '还没有知识点，至少 3 个后综合掌握度才有参考价值。'}
      </small>
      <div class="guide-actions">
        <button type="button" class="btn btn-sm" onclick={() => onOpenTab?.('knowledge')}>建知识点</button>
        <button type="button" class="btn btn-sm btn-ghost" onclick={() => onOpenTab?.('lessons')}>开始第一讲</button>
      </div>
    </div>
  {/if}

  <div class="exam-slot">
    <CourseExamCard
      {spaceId}
      {spaceName}
      {plans}
      {selected}
      {choose}
      {stats}
    />
  </div>

  <button
    type="button"
    class="week-entry"
    aria-label={weekTotal > 0 ? `本周任务 ${weekDone} / ${weekTotal}，打开学习规划` : '本周还没有排任务，打开学习规划'}
    onclick={onOpenPlanner}
  >
    <span class="week-top">
      <span class="week-title">本周任务</span>
      {#if weekTotal > 0}
        <span class="week-count">{weekDone} / {weekTotal}</span>
      {:else}
        <span class="week-count is-empty">去排任务</span>
      {/if}
    </span>
    <span class="week-sub">{weekTotal > 0 ? '点这里进入学习规划编辑页' : '本周还没有排任务'}</span>
    <span class="week-bar" class:is-hidden={isEmptyCourse} aria-hidden="true"><i style="width: {weekPct}%"></i></span>
    {#if previewTasks.length > 0}
      <span class="week-tasks">
        {#each previewTasks as task (task.id)}
          <span class="week-task" class:is-done={task.status === 'done'}>
            <i aria-hidden="true"></i>
            <span>{task.title}</span>
          </span>
        {/each}
      </span>
    {/if}
    {#if !isEmptyCourse}
      <span class="week-open">打开规划 →</span>
    {/if}
  </button>
</section>

<style>
  .course-status {
    display: grid;
    grid-template-columns: 148px minmax(0, 1fr) 208px;
    gap: 14px;
    align-items: stretch;
  }

  /* Empty course: hide the zero mastery stat and fold the exam/task tools into one compact row. */
  .course-status.is-blank {
    grid-template-columns: minmax(0, 1fr) minmax(190px, 240px);
    gap: 10px;
  }

  .course-status.is-blank .exam-slot :global(.exam-empty) {
    padding: 10px 14px;
  }

  .course-status.is-blank .exam-slot :global(.exam-empty-copy span) {
    display: none;
  }

  .course-status.is-blank .week-entry {
    padding: 10px 14px;
    gap: 3px;
  }

  .course-status.is-blank .week-bar.is-hidden {
    display: none;
  }

  .mastery-guide {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 4px;
    padding: 10px 12px;
    border-radius: 14px;
    border: 1px dashed var(--rule-strong, var(--rule));
    background: var(--paper-2);
    min-width: 0;
    text-align: center;
  }

  .mastery-guide strong {
    font-size: 12.5px;
    font-weight: 650;
    color: var(--ink);
  }

  .mastery-guide small {
    font-size: 11px;
    line-height: 1.4;
    color: var(--ink-2);
  }

  .guide-actions {
    display: flex;
    justify-content: center;
    gap: 4px;
    flex-wrap: wrap;
    margin-top: 2px;
  }

  .mastery-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    padding: 14px 16px;
    border-radius: 14px;
    border: 1px solid color-mix(in srgb, var(--green-700) 30%, var(--rule));
    background: var(--green-wash);
    text-align: center;
    min-width: 0;
  }

  .mastery-card strong {
    font-family: var(--font-display);
    font-size: 30px;
    font-weight: 700;
    line-height: 1.05;
    color: var(--green-800);
    font-variant-numeric: tabular-nums;
  }

  .mastery-card span {
    font-size: 12px;
    font-weight: 650;
    color: var(--ink);
  }

  .mastery-card small {
    font-size: 11px;
    line-height: 1.4;
    color: var(--ink-2);
  }

  .exam-slot {
    min-width: 0;
  }

  .exam-slot :global(.exam-card) {
    height: 100%;
  }

  .week-entry {
    display: flex;
    flex-direction: column;
    gap: 7px;
    min-width: 0;
    padding: 14px 16px;
    border-radius: 14px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition:
      border-color var(--duration-fast) ease,
      box-shadow var(--duration-fast) ease;
  }

  .week-entry:hover {
    border-color: var(--rule-strong, var(--rule));
    box-shadow: 0 8px 22px -16px color-mix(in srgb, var(--ink) 45%, transparent);
  }

  .week-entry:focus-visible {
    outline: 2px solid var(--green-700);
    outline-offset: 1px;
  }

  .week-top {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 6px;
  }

  .week-title {
    font-size: 14px;
    font-weight: 650;
    color: var(--ink);
    white-space: nowrap;
  }

  .week-count {
    font-size: 12px;
    font-weight: 650;
    color: var(--green-700);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .week-count.is-empty {
    color: var(--ink-3);
  }

  .week-sub {
    font-size: 11.5px;
    color: var(--ink-3);
    line-height: 1.4;
  }

  .week-bar {
    display: block;
    height: 5px;
    border-radius: 99px;
    background: var(--rule);
    overflow: hidden;
  }

  .week-bar i {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--green-700);
  }

  .week-tasks {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }

  .week-task {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    font-size: 11.5px;
    color: var(--ink-2);
  }

  .week-task i {
    flex: none;
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--ink-3);
  }

  .week-task span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .week-task.is-done {
    color: var(--ink-3);
    text-decoration: line-through;
  }

  .week-task.is-done i {
    background: var(--green-500, var(--green-700));
  }

  .week-open {
    margin-top: auto;
    font-size: 12px;
    font-weight: 600;
    color: var(--green-700);
  }

  @media (max-width: 960px) {
    .course-status {
      grid-template-columns: 148px minmax(0, 1fr);
    }

    .week-entry {
      grid-column: 1 / -1;
    }
  }

  @media (max-width: 760px) {
    .course-status,
    .course-status.is-blank {
      grid-template-columns: minmax(0, 1fr);
    }

    .mastery-card {
      flex-direction: row;
      align-items: center;
      justify-content: flex-start;
      gap: 10px;
      padding: 10px 13px;
      text-align: left;
    }

    .mastery-guide {
      align-items: center;
      text-align: left;
    }

    .mastery-card strong {
      font-size: 22px;
    }
  }
</style>
