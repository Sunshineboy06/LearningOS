<script lang="ts">
  import Icon from '../Icon.svelte';
  import TextShimmer from '../motion/TextShimmer.svelte';
  import CourseExamCard from './CourseExamCard.svelte';
  import { type ExamPlan } from '../../lib';
  import {
    fallbackDisplayCount,
    formatDisplayCount,
    readingProgressForDisplay as readingProgress,
    resolveDisplayCounts,
    type DisplayCount
  } from '../reader/materialText';
  import {
    formatLocalDate,
    listArticles,
    listKnowledgePoints,
    listWeekCalendar,
    onArticlesChanged,
    onExamsChanged,
    onKnowledgeChanged,
    onPlannerChanged,
    parseIsoDate,
    type ArticleSummary,
    type KnowledgePoint,
    type SpaceStats,
    type StudySpace,
    type StudyTask,
    type WeekCalendar
  } from '../../lib';

  type OverviewTab = 'wrongs' | 'mock' | 'diagnostic' | 'materials' | 'knowledge' | 'plan' | 'exams' | 'memory';

  interface Props {
    spaceId: string;
    space: StudySpace;
    stats: SpaceStats | null;
    onOpenArticle: (id: string, page?: number) => void;
    onOpenTab: (tab: OverviewTab) => void;
    onGoReview?: () => void;
    plans: ExamPlan[];
    selected?: ExamPlan;
    choose: (id:string) => void;
  }

  let {
    spaceId,
    space,
    stats,
    onOpenArticle,
    onOpenTab,
    onGoReview,
    plans, selected, choose
  }: Props = $props();

  let articles = $state<ArticleSummary[]>([]);
  let displayCounts = $state<Record<string, DisplayCount>>({});
  let knowledge = $state<KnowledgePoint[]>([]);
  let calendar = $state<WeekCalendar | null>(null);
  let loading = $state(true);
  let errorMsg = $state('');
  let loadSeq = 0;

  let todayStr = $state(formatLocalDate(new Date()));

  function clampProgress(value: number): number {
    return Math.max(0, Math.min(1, value));
  }

  function dueLabel(task: StudyTask, today: string): string {
    if (!task.dueDate) return '未排期';
    let diff: number | null = null;
    try {
      const target = parseIsoDate(task.dueDate);
      const base = parseIsoDate(today);
      diff = Math.round((target.getTime() - base.getTime()) / (24 * 60 * 60 * 1000));
    } catch {
      diff = null;
    }
    if (diff === null) return task.dueDate;
    if (diff < 0) return `逾期 ${Math.abs(diff)} 天`;
    if (diff === 0) return '今天';
    if (diff === 1) return '明天';
    return task.dueDate.slice(5).replace('-', '月') + '日';
  }

  function countWeek(cal: WeekCalendar | null): { done: number; total: number } {
    if (!cal) return { done: 0, total: 0 };
    let done = 0;
    let total = 0;
    for (const date of cal.dates) {
      for (const task of cal.days[date] ?? []) {
        if (task.status === 'skipped') continue;
        total += 1;
        if (task.status === 'done') done += 1;
      }
    }
    return { done, total };
  }

  function pendingSort(a: StudyTask, b: StudyTask): number {
    const aDue = a.dueDate ?? '9999-12-31';
    const bDue = b.dueDate ?? '9999-12-31';
    if (aDue !== bDue) return aDue.localeCompare(bDue);
    return a.priority - b.priority || a.createdAt - b.createdAt;
  }

  async function refresh(): Promise<void> {
    const seq = ++loadSeq;
    try {
      todayStr = formatLocalDate(new Date());
      const [allArticles, points, week] = await Promise.all([
        listArticles(),
        listKnowledgePoints(spaceId),
        listWeekCalendar(spaceId)
      ]);
      if (seq !== loadSeq) return;
      articles = allArticles.filter((article) => article.spaceId === spaceId);
      void resolveDisplayCounts(articles).then((map) => {
        if (seq === loadSeq) displayCounts = map;
      });
      knowledge = points;
      calendar = week;
      errorMsg = '';
    } catch (err) {
      if (seq === loadSeq) {
        errorMsg = err instanceof Error ? err.message : '读取课程数据失败';
      }
    } finally {
      if (seq === loadSeq) loading = false;
    }
  }

  $effect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void refresh();
      }, 80);
    };
    void refresh();
    const unsubs = [
      onArticlesChanged(schedule),
      onKnowledgeChanged(schedule),
      onPlannerChanged(schedule),
      onExamsChanged(schedule)
    ];
    return () => {
      for (const unsub of unsubs) unsub();
      if (timer !== null) clearTimeout(timer);
    };
  });

  let week = $derived(countWeek(calendar));
  let weekPct = $derived(week.total > 0 ? Math.round((week.done / week.total) * 100) : 0);
  let weekTasks = $derived.by(() => {
    const cal = calendar;
    if (!cal) return [];
    const list: StudyTask[] = [];
    for (const date of cal.dates) list.push(...(cal.days[date] ?? []));
    return list.sort(pendingSort);
  });

  let nextMaterial = $derived(
    articles
      .filter((article) => article.readability === 'ok' && article.studyStatus !== 'completed' && readingProgress(article) < 0.95)
      .sort((a, b) => {
        const aStarted = readingProgress(a) > 0 ? 0 : 1;
        const bStarted = readingProgress(b) > 0 ? 0 : 1;
        return aStarted - bStarted || b.updatedAt - a.updatedAt;
      })[0] ?? null
  );

  let chapterPoints = $derived(knowledge.filter((point) => !point.parentId));
  let weakPoints = $derived(
    [...knowledge].filter((point) => point.masteryScore < 75).sort((a, b) => a.masteryScore - b.masteryScore)
  );

  function reviewFlashcards(): void {
    if (onGoReview) onGoReview();
    else onOpenTab('knowledge');
  }
</script>

<div class="overview">
  {#if errorMsg}
    <div class="overview-error tile-card" role="alert">
      <span>{errorMsg}</span>
      <button type="button" class="btn btn-sm" onclick={() => void refresh()}>重试</button>
    </div>
  {:else if loading}
    <div class="overview-loading tile-card"><TextShimmer text="正在整理课程总览…" /></div>
  {:else}
    <CourseExamCard
      {spaceId}
      spaceName={space.name}
      {plans}
      {selected}
      {choose}
      {stats}
    />

    <div class="overview-grid">
      <section class="ov-panel tile-card continue-panel">
        <header class="ov-head">
          <div>
            <p class="ov-kicker">持续学习</p>
            <h3>接着上次的位置</h3>
          </div>
          <button type="button" class="ov-link" onclick={() => onOpenTab('materials')}>全部资料</button>
        </header>
        {#if nextMaterial}
          {@const pct = Math.round(clampProgress(readingProgress(nextMaterial)) * 100)}
          <div class="continue-body">
            <h2>{nextMaterial.title}</h2>
            <p>
              {formatDisplayCount(displayCounts[nextMaterial.id] ?? fallbackDisplayCount(nextMaterial.wordCount))}
              {pct > 0 ? ` · 阅读位置 ${pct}%` : ' · 还未开始阅读'}
            </p>
            <div class="ov-progress" aria-hidden="true">
              <i style="width: {pct}%"></i>
            </div>
          </div>
          <div class="ov-actions">
            <button
              type="button"
              class="btn btn-primary"
              onclick={() => onOpenArticle(nextMaterial.id, nextMaterial.lastPage)}
            >
              <Icon name="play" size={16} />继续学习
            </button>
          </div>
        {:else}
          <div class="ov-empty">
            <p>这门课还没有待学资料。可以上传教材、讲义，或从书架关联已有材料。</p>
            <div class="ov-actions">
              <button type="button" class="btn btn-primary" onclick={() => onOpenTab('materials')}><Icon name="plus" size={16} />添加资料</button>
            </div>
          </div>
        {/if}
      </section>

      <section class="ov-panel tile-card">
        <header class="ov-head">
          <div>
            <p class="ov-kicker">本周节奏</p>
            <h3>{week.total > 0 ? `${week.done} / ${week.total} 项任务完成` : '本周还没有排任务'}</h3>
          </div>
          <button type="button" class="ov-link" onclick={() => onOpenTab('plan')}>学习规划</button>
        </header>
        <div class="week-bar" aria-hidden="true">
          <i style="width: {weekPct}%"></i>
        </div>
        {#if weekTasks.length > 0}
          <div class="week-list">
            {#each weekTasks.slice(0, 3) as task (task.id)}
              <div class="week-row" class:is-done={task.status === 'done'}>
                <span class="week-dot" aria-hidden="true"></span>
                <span class="week-copy">
                  <strong>{task.title}</strong>
                  <small>{dueLabel(task, todayStr)}</small>
                </span>
              </div>
            {/each}
          </div>
        {:else}
          <div class="ov-empty compact">
            <p>把章节或资料拆成 2–3 个本周任务，课程就不会只在考试前才想起来。</p>
            <div class="ov-actions">
              <button type="button" class="btn btn-sm" onclick={() => onOpenTab('plan')}><Icon name="calendar" size={16} />安排本周</button>
            </div>
          </div>
        {/if}
      </section>
    </div>

    <div class="overview-grid">
      <section class="ov-panel tile-card">
        <header class="ov-head">
          <div>
            <p class="ov-kicker">章节与掌握</p>
            <h3>{chapterPoints.length > 0 ? `${chapterPoints.length} 个章节 · ${knowledge.length} 个知识点` : '还没有章节'}</h3>
          </div>
          <button type="button" class="ov-link" onclick={() => onOpenTab('knowledge')}>章节知识</button>
        </header>
        {#if knowledge.length === 0}
          <div class="ov-empty">
            <p>把课程目录拆成章节，再把关键概念放进去。后面的任务、错题和复习都会挂在这些点上。</p>
            <div class="ov-actions">
              <button type="button" class="btn btn-sm" onclick={() => onOpenTab('knowledge')}><Icon name="columns" size={16} />建立章节树</button>
            </div>
          </div>
        {:else}
          <div class="mastery-row">
            <div>
              <small>综合掌握度</small>
              <strong>{Math.round(stats?.averageMastery ?? 0)}%</strong>
            </div>
            <div>
              <small>薄弱知识点</small>
              <strong class:is-warn={(stats?.weakKnowledgeCount ?? 0) > 0}>{stats?.weakKnowledgeCount ?? 0}</strong>
            </div>
          </div>
          {#if weakPoints.length > 0}
            <div class="weak-list">
              {#each weakPoints.slice(0, 3) as point (point.id)}
                <button type="button" class="weak-row" onclick={() => onOpenTab('knowledge')}>
                  <span>{point.name}</span>
                  <strong>{Math.round(point.masteryScore)}%</strong>
                </button>
              {/each}
            </div>
          {:else}
            <p class="ov-note">当前没有低于 75% 的知识点，保持每周复习即可。</p>
          {/if}
        {/if}
      </section>

      <section class="ov-panel tile-card">
        <header class="ov-head">
          <div>
            <p class="ov-kicker">复习与错题</p>
            <h3>闪卡与错题</h3>
          </div>
        </header>
        <div class="review-summary">
          <div>
            <small>到期闪卡</small>
            <strong>{stats?.dueFlashcardsCount ?? 0}</strong>
          </div>
          <div>
            <small>未掌握错题</small>
            <strong class:is-warn={(stats?.openWrongQuestionsCount ?? 0) > 0}>{stats?.openWrongQuestionsCount ?? 0}</strong>
          </div>
        </div>
        <div class="ov-actions">
          <button type="button" class="btn btn-sm" onclick={reviewFlashcards}><Icon name="review" size={16} />复习闪卡</button>
          <button type="button" class="btn btn-sm" onclick={() => onOpenTab('wrongs')}><Icon name="exam" size={16} />看错题</button>
        </div>
      </section>
    </div>
  {/if}
</div>

<style>
  .overview {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .overview-loading,
  .overview-error {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    padding: 18px 22px;
    font-size: 13px;
    color: var(--ink-2);
  }

  .overview-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 14px;
  }

  .ov-panel {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 20px;
    min-width: 0;
  }

  .ov-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }

  .ov-kicker {
    margin: 0 0 5px;
    font-size: 11.5px;
    font-weight: 600;
    color: var(--ink-3);
  }

  .ov-head h3 {
    margin: 0;
    font-size: 16px;
    line-height: 1.35;
    color: var(--ink);
  }

  .ov-link {
    padding: 3px 0;
    border: 0;
    background: none;
    color: var(--ink-2);
    font-family: inherit;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
  }

  .ov-link:hover {
    color: var(--ink);
    text-decoration: underline;
    text-underline-offset: 3px;
  }

  .continue-body h2 {
    margin: 0;
    font-size: 21px;
    line-height: 1.3;
    letter-spacing: -0.015em;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .continue-body p {
    margin: 8px 0 0;
    font-size: 12px;
    color: var(--ink-2);
  }

  .ov-progress,
  .week-bar {
    height: 5px;
    margin-top: 15px;
    border-radius: 9999px;
    background: var(--rule);
    overflow: hidden;
  }

  .ov-progress i,
  .week-bar i {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--ink);
  }

  .ov-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: auto;
  }

  .ov-empty {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .ov-empty p {
    margin: 0;
    font-size: 13px;
    line-height: 1.65;
    color: var(--ink-2);
  }

  .ov-empty.compact {
    gap: 10px;
  }

  .week-list,
  .weak-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .week-row {
    display: flex;
    align-items: flex-start;
    gap: 9px;
    padding: 8px 10px;
    border-radius: 8px;
    background: var(--surface-subtle);
  }

  .week-row.is-done {
    opacity: 0.6;
  }

  .week-dot {
    width: 6px;
    height: 6px;
    margin-top: 6px;
    border-radius: 50%;
    background: var(--ink-3);
    flex-shrink: 0;
  }

  .week-row.is-done .week-dot {
    background: var(--green-500);
  }

  .week-copy {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .week-copy strong {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--ink);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .week-copy small {
    font-size: 11px;
    color: var(--ink-3);
  }

  .mastery-row,
  .review-summary {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }

  .mastery-row > div,
  .review-summary > div {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 11px 12px;
    border-radius: 9px;
    background: var(--surface-subtle);
  }

  .mastery-row small,
  .review-summary small {
    font-size: 11px;
    color: var(--ink-3);
  }

  .mastery-row strong,
  .review-summary strong {
    font-size: 21px;
    line-height: 1.1;
    color: var(--ink);
    font-variant-numeric: tabular-nums;
  }

  .is-warn {
    color: var(--danger) !important;
  }

  .weak-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 9px 11px;
    border: 0;
    border-radius: 8px;
    background: var(--surface-subtle);
    color: var(--ink);
    font-family: inherit;
    font-size: 12.5px;
    text-align: left;
    cursor: pointer;
  }

  .weak-row:hover {
    background: var(--surface-hover);
  }

  .weak-row span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .weak-row strong {
    flex-shrink: 0;
    color: var(--ink-2);
    font-variant-numeric: tabular-nums;
  }

  .ov-note {
    margin: 0;
    font-size: 12px;
    color: var(--ink-3);
  }

  @media (max-width: 760px) {
    .overview-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }
</style>
