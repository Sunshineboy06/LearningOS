<script lang="ts">
  import CourseExam from './CourseExam.svelte';
  import { listLessons, type ExamPlan } from '../../lib';
  import {
    formatLocalDate,
    listArticles,
    listExams,
    listKnowledgePoints,
    listStudyTasks,
    listWeekCalendar,
    onArticlesChanged,
    onExamsChanged,
    onKnowledgeChanged,
    onPlannerChanged,
    parseIsoDate,
    type ArticleSummary,
    type KnowledgePoint,
    type MockExam,
    type SpaceStats,
    type StudySpace,
    type StudyTask,
    type WeekCalendar
  } from '../../lib';
  import Icon from '../Icon.svelte';

  type OverviewTab = 'wrongs' | 'mock' | 'diagnostic' | 'materials' | 'knowledge' | 'plan' | 'exams' | 'memory';

  interface Props {
    spaceId: string;
    space: StudySpace;
    stats: SpaceStats | null;
    mode: 'continuous' | 'sprint';
    onOpenArticle: (id: string, page?: number) => void;
    onOpenTab: (tab: OverviewTab) => void;
    onSwitchMode: (mode: 'continuous' | 'sprint') => void;
    onGoReview?: () => void;
    plans: ExamPlan[];
    selected?: ExamPlan;
    choose: (id:string) => void;
  }

  let {
    spaceId,
    space,
    stats,
    mode,
    onOpenArticle,
    onOpenTab,
    onSwitchMode,
    onGoReview,
    plans, selected, choose
  }: Props = $props();

  let articles = $state<ArticleSummary[]>([]);
  let knowledge = $state<KnowledgePoint[]>([]);
  let tasks = $state<StudyTask[]>([]);
  let calendar = $state<WeekCalendar | null>(null);
  let exams = $state<MockExam[]>([]);
  let loading = $state(true);
  let errorMsg = $state('');
  let loadSeq = 0;

  let todayStr = $state(formatLocalDate(new Date()));

  function clampProgress(value: number): number {
    return Math.max(0, Math.min(1, value));
  }

  function daysUntil(dateStr: string | null | undefined, today: string): number | null {
    if (!dateStr) return null;
    try {
      const target = parseIsoDate(dateStr);
      const base = parseIsoDate(today);
      return Math.round((target.getTime() - base.getTime()) / (24 * 60 * 60 * 1000));
    } catch {
      return null;
    }
  }

  function dueLabel(task: StudyTask, today: string): string {
    if (!task.dueDate) return '未排期';
    const diff = daysUntil(task.dueDate, today);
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
      const [allArticles, points, allTasks, week, allExams] = await Promise.all([
        listArticles(),
        listKnowledgePoints(spaceId),
        listStudyTasks(spaceId),
        listWeekCalendar(spaceId),
        listExams(spaceId)
      ]);
      if (seq !== loadSeq) return;
      articles = allArticles.filter((article) => article.spaceId === spaceId);
      knowledge = points;
      tasks = allTasks;
      calendar = week;
      exams = allExams;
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
  let pendingTasks = $derived(
    tasks.filter(task => {
      if (task.articleId && !articles.some(a => a.id === task.articleId && a.readability === 'ok')) return false;
      if (!selected || mode !== 'sprint') return true;
      if (task.dueDate && task.dueDate > selected.date) return false;
      if (task.articleId && selected.lessonIds.length && !materialIds.has(task.articleId)) return false;
      return !task.knowledgePointId || !selected.knowledgePointIds.length || selected.knowledgePointIds.includes(task.knowledgePointId);
    }).filter((task) => task.status !== 'done' && task.status !== 'skipped').sort(pendingSort)
  );
  let weekTasks = $derived.by(() => {
    const cal = calendar;
    if (!cal) return [];
    const list: StudyTask[] = [];
    for (const date of cal.dates) list.push(...(cal.days[date] ?? []));
    return list.sort(pendingSort);
  });

  let nextMaterial = $derived(
    articles
      .filter((article) => article.readability === 'ok' && article.studyStatus !== 'completed' && article.progress < 0.95)
      .sort((a, b) => {
        const aStarted = a.progress > 0 ? 0 : 1;
        const bStarted = b.progress > 0 ? 0 : 1;
        return aStarted - bStarted || b.updatedAt - a.updatedAt;
      })[0] ?? null
  );

  let chapterPoints = $derived(knowledge.filter((point) => !point.parentId));
  let weakPoints = $derived(
    [...knowledge].filter((point) => point.masteryScore < 75).sort((a, b) => a.masteryScore - b.masteryScore)
  );

  let examDays = $derived(daysUntil(selected?.date, todayStr));
  let materialIds = $state(new Set<string>());
  $effect(() => {
    const plan = selected;
    let current = true;
    materialIds = new Set(plan?.referenceArticleIds);
    if (plan?.lessonIds.length) {
      void listLessons(spaceId).then(rows => {
        if (current) materialIds = new Set([...plan.referenceArticleIds, ...rows.filter(l => plan.lessonIds.includes(l.id)).flatMap(l => l.articleIds)]);
      });
    }
    return () => {current = false;};
  });
  let latestExam = $derived(
    exams
      .filter((exam) => exam.status === 'submitted' && exam.submittedAt)
      .sort((a, b) => (b.submittedAt ?? 0) - (a.submittedAt ?? 0))[0] ?? null
  );

  let todayFocusTasks = $derived.by(() => {
    const hard = pendingTasks.filter(
      (task) => (task.dueDate && task.dueDate <= todayStr) || task.priority === 1
    );
    const list = hard.length > 0 ? hard : pendingTasks;
    return list.slice(0, 3);
  });

  let todayFocusLabel = $derived(
    pendingTasks.some((task) => task.dueDate && task.dueDate <= todayStr) ? '今天先做' : '接下来做'
  );

  function openTask(task: StudyTask): void {
    if (task.articleId) {
      onOpenArticle(task.articleId);
    } else if (task.knowledgePointId) {
      onOpenTab('knowledge');
    } else {
      onOpenTab('plan');
    }
  }

  function reviewFlashcards(): void {
    if (onGoReview) onGoReview();
    else onOpenTab('knowledge');
  }

  function scoreText(exam: MockExam): string {
    if (exam.score == null) return '已交卷';
    return `${exam.score} / ${exam.totalPoints} 分`;
  }
</script>

<div class="overview">
  {#if errorMsg}
    <div class="overview-error tile-card" role="alert">
      <span>{errorMsg}</span>
      <button type="button" class="btn btn-sm" onclick={() => void refresh()}>重试</button>
    </div>
  {:else if loading}
    <div class="overview-loading tile-card" role="status">正在整理课程总览…</div>
  {:else if mode === 'sprint'}
    <CourseExam {spaceId} name={space.name} {plans} {selected} {choose} />
    {#if !selected || examDays === null}
      <section class="sprint-empty tile-card">
        <span class="empty-icon" aria-hidden="true"><Icon name="calendar" size={22} /></span>
        <h2>还没有设置考试日期</h2>
        <p>点击上方「设置考试」，填写日期并选择考试范围。</p>
        <div class="empty-actions">

          <button type="button" class="btn" onclick={() => onSwitchMode('continuous')}>先看持续学习</button>
        </div>
      </section>
    {:else if examDays < 0}
      <section class="sprint-empty tile-card">
        <span class="empty-icon" aria-hidden="true"><Icon name="calendar" size={22} /></span>
        <h2>这场考试已经过去 {Math.abs(examDays)} 天</h2>
        <p>如果成绩还没出，可以继续看错题和模考；要准备下一次考试，请更新课程里的考试日期。</p>
        <div class="empty-actions">
          <button type="button" class="btn btn-primary" onclick={() => onSwitchMode('continuous')}>回到持续学习</button>
          <button type="button" class="btn" onclick={() => onOpenTab('wrongs')}>看错题与模考</button>
        </div>
      </section>
    {:else}
      <section class="sprint-hero tile-card">
        <div class="sprint-count">
          <span class="sprint-kicker">考试冲刺</span>
          {#if examDays === 0}
            <h2>今天考试</h2>
          {:else}
            <h2><span>D-{examDays}</span> 距离考试</h2>
          {/if}
          <p>{selected?.date} · {space.name}</p>
        </div>
        <div class="sprint-facts">
          {#if selected?.targetScore != null}
            <div class="sprint-fact">
              <small>目标分</small>
              <strong>{selected?.targetScore}</strong>
            </div>
          {/if}
          <div class="sprint-fact">
            <small>最近模考</small>
            {#if latestExam}
              <strong>{scoreText(latestExam)}</strong>
              <span>{latestExam.title}</span>
            {:else}
              <strong>还没有</strong>
              <span>做一次模考看看当前水平</span>
            {/if}
          </div>
          <button type="button" class="btn btn-primary" onclick={() => onOpenTab('plan')}>
            调整冲刺计划
          </button>
        </div>
      </section>

      <div class="overview-grid">
        <section class="ov-panel tile-card">
          <header class="ov-head">
            <div>
              <p class="ov-kicker">{todayFocusLabel}</p>
              <h3>{selected.title} · 今日任务</h3>
            </div>
            <button type="button" class="ov-link" onclick={() => onOpenTab('plan')}>全部计划</button>
          </header>
          {#if todayFocusTasks.length > 0}
            <div class="task-list">
              {#each todayFocusTasks as task (task.id)}
                <button type="button" class="task-row" onclick={() => openTask(task)}>
                  <span class="task-priority p-{task.priority}" aria-label="优先级 {task.priority}"></span>
                  <span class="task-copy">
                    <strong>{task.title}</strong>
                    <small>{dueLabel(task, todayStr)} · 约 {task.estimatedMinutes} 分钟</small>
                  </span>
                  <Icon name="chevron-down" size={14} />
                </button>
              {/each}
            </div>
          {:else}
            <div class="ov-empty">
              <p>还没有待办任务。可以先刷一组题，或者把薄弱知识点排成今天的任务。</p>
              <div class="ov-actions">
                <button type="button" class="btn btn-sm" onclick={() => onOpenTab('exams')}>去练习</button>
                <button type="button" class="btn btn-sm" onclick={() => onOpenTab('plan')}>排任务</button>
              </div>
            </div>
          {/if}
        </section>

        <section class="ov-panel tile-card">
          <header class="ov-head">
            <div>
              <p class="ov-kicker">还差什么</p>
              <h3>先看真实缺口，不猜分数</h3>
            </div>
          </header>
          <div class="gap-grid">
            <button type="button" class="gap-cell" onclick={() => onOpenTab('knowledge')}>
              <small>薄弱知识点</small>
              <strong class:is-warn={(stats?.weakKnowledgeCount ?? 0) > 0}>{stats?.weakKnowledgeCount ?? 0}</strong>
              <span>章节知识</span>
            </button>
            <button type="button" class="gap-cell" onclick={() => onOpenTab('wrongs')}>
              <small>未掌握错题</small>
              <strong class:is-warn={(stats?.openWrongQuestionsCount ?? 0) > 0}>{stats?.openWrongQuestionsCount ?? 0}</strong>
              <span>题库与错题</span>
            </button>
            <button type="button" class="gap-cell" onclick={reviewFlashcards}>
              <small>到期闪卡</small>
              <strong>{stats?.dueFlashcardsCount ?? 0}</strong>
              <span>去复习</span>
            </button>
            <button type="button" class="gap-cell" onclick={() => onOpenTab('materials')}>
              <small>未完成资料</small>
              <strong>{(stats?.materialsTotal ?? 0) - (stats?.materialsCompleted ?? 0)}</strong>
              <span>学习资料</span>
            </button>
          </div>
          {#if weakPoints.length > 0}
            <div class="weak-block">
              <p class="ov-kicker">优先补这些点</p>
              <div class="weak-list">
                {#each weakPoints.slice(0, 3) as point (point.id)}
                  <button type="button" class="weak-row" onclick={() => onOpenTab('knowledge')}>
                    <span>{point.name}</span>
                    <strong>{Math.round(point.masteryScore)}%</strong>
                  </button>
                {/each}
              </div>
            </div>
          {/if}
        </section>
      </div>

      <section class="practice-strip tile-card">
        <div>
          <p class="ov-kicker">冲刺练习</p>
          <h3>用题目找缺口，用错题收回缺口</h3>
        </div>
        <div class="practice-actions">
          <button type="button" class="btn btn-sm" onclick={() => onOpenTab('exams')}>题库刷题</button>
          <button type="button" class="btn btn-sm" onclick={() => onOpenTab('wrongs')}>错题本</button>
          <button type="button" class="btn btn-sm" onclick={() => onOpenTab('mock')}>组卷模考</button>
          <button type="button" class="btn btn-sm" onclick={() => onOpenTab('diagnostic')}>能力诊断</button>
        </div>
      </section>
    {/if}
  {:else}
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
          {@const pct = Math.round(clampProgress(nextMaterial.progress) * 100)}
          <div class="continue-body">
            <h2>{nextMaterial.title}</h2>
            <p>{nextMaterial.wordCount.toLocaleString()} 词{pct > 0 ? ` · 已学习 ${pct}%` : ' · 还未开始'}</p>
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
              继续学习
            </button>
          </div>
        {:else}
          <div class="ov-empty">
            <p>这门课还没有待学资料。可以上传教材、讲义，或从书架关联已有材料。</p>
            <div class="ov-actions">
              <button type="button" class="btn btn-primary" onclick={() => onOpenTab('materials')}>添加资料</button>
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
              <button type="button" class="btn btn-sm" onclick={() => onOpenTab('plan')}>安排本周</button>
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
              <button type="button" class="btn btn-sm" onclick={() => onOpenTab('knowledge')}>建立章节树</button>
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
            <p class="ov-kicker">复习与考试</p>
            <h3>{selected?.date ? '考试准备' : '闪卡与错题'}</h3>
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
          <button type="button" class="btn btn-sm" onclick={reviewFlashcards}>复习闪卡</button>
          <button type="button" class="btn btn-sm" onclick={() => onOpenTab('wrongs')}>看错题</button>
        </div>
        {#if selected?.date && examDays !== null}
          <div class="exam-inline" class:is-urgent={examDays >= 0 && examDays <= 27}>
            <div>
              <small>{examDays >= 0 ? '距离考试' : '考试已过'}</small>
              <strong>
                {#if examDays > 0}
                  {examDays} 天
                {:else if examDays === 0}
                  今天
                {:else}
                  {Math.abs(examDays)} 天
                {/if}
              </strong>
              <span>{selected?.date}</span>
            </div>
            {#if examDays >= 0}
              <button
                type="button"
                class="btn btn-sm {examDays <= 27 ? 'btn-primary' : ''}"
                onclick={() => onSwitchMode('sprint')}
              >
                进入考试冲刺
              </button>
            {/if}
          </div>
        {:else}
          <div class="exam-inline is-idle">
            <div>
              <small>考试目标</small>
              <strong>未设置</strong>
              <span>在考试冲刺中选择范围和日期</span>
            </div>
            <button type="button" class="btn btn-sm" onclick={() => onSwitchMode('sprint')}>设置考试</button>
          </div>
        {/if}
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

  .ov-head h3,
  .practice-strip h3 {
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
  .task-list,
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

  .exam-inline {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px;
    border-radius: 9px;
    background: var(--surface-subtle);
    border: 1px solid var(--rule);
  }

  .exam-inline.is-urgent {
    border-color: color-mix(in srgb, var(--color-cyan, #00b2ff) 45%, var(--rule));
    background: color-mix(in srgb, var(--color-cyan, #00b2ff) 8%, var(--surface-subtle));
  }

  .exam-inline > div {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .exam-inline small {
    font-size: 11px;
    color: var(--ink-3);
  }

  .exam-inline strong {
    font-size: 18px;
    line-height: 1.2;
    color: var(--ink);
  }

  .exam-inline span {
    font-size: 11px;
    color: var(--ink-3);
  }

  .exam-inline.is-idle strong {
    font-size: 14px;
  }

  .sprint-hero {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 22px;
    padding: 24px;
  }

  .sprint-kicker {
    font-size: 12px;
    font-weight: 600;
    color: var(--ink-3);
  }

  .sprint-count h2 {
    margin: 6px 0 4px;
    font-size: clamp(26px, 3vw, 36px);
    line-height: 1.15;
    letter-spacing: -0.03em;
    color: var(--ink);
  }

  .sprint-count h2 span {
    font-variant-numeric: tabular-nums;
  }

  .sprint-count p {
    margin: 0;
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .sprint-facts {
    display: flex;
    align-items: flex-end;
    gap: 18px;
    flex-wrap: wrap;
  }

  .sprint-fact {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .sprint-fact small {
    font-size: 11px;
    color: var(--ink-3);
  }

  .sprint-fact strong {
    font-size: 15px;
    color: var(--ink);
  }

  .sprint-fact span {
    font-size: 11px;
    color: var(--ink-3);
  }

  .sprint-empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    padding: 46px 24px;
    text-align: center;
  }

  .empty-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    border-radius: 13px;
    background: var(--surface-subtle);
    border: 1px solid var(--rule);
  }

  .sprint-empty h2 {
    margin: 4px 0 0;
    font-size: 19px;
    color: var(--ink);
  }

  .sprint-empty p {
    margin: 0;
    max-width: 48ch;
    font-size: 13px;
    line-height: 1.65;
    color: var(--ink-2);
  }

  .empty-actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px;
    margin-top: 8px;
  }

  .task-row {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 10px 11px;
    border: 0;
    border-radius: 9px;
    background: var(--surface-subtle);
    color: var(--ink);
    font-family: inherit;
    text-align: left;
    cursor: pointer;
  }

  .task-row:hover {
    background: var(--surface-hover);
  }

  .task-priority {
    width: 5px;
    height: 28px;
    border-radius: 9999px;
    background: var(--rule-strong);
    flex-shrink: 0;
  }

  .task-priority.p-1 {
    background: var(--danger);
  }

  .task-priority.p-2 {
    background: var(--color-cyan, #00b2ff);
  }

  .task-copy {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    flex: 1;
  }

  .task-copy strong {
    font-size: 12.5px;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .task-copy small {
    font-size: 11px;
    color: var(--ink-3);
  }

  .task-row > :global(svg) {
    flex-shrink: 0;
    color: var(--ink-3);
    transform: rotate(-90deg);
  }

  .gap-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 9px;
  }

  .gap-cell {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 3px;
    padding: 12px;
    border: 0;
    border-radius: 9px;
    background: var(--surface-subtle);
    font-family: inherit;
    text-align: left;
    cursor: pointer;
  }

  .gap-cell:hover {
    background: var(--surface-hover);
  }

  .gap-cell small {
    font-size: 11px;
    color: var(--ink-3);
  }

  .gap-cell strong {
    font-size: 23px;
    line-height: 1.1;
    color: var(--ink);
    font-variant-numeric: tabular-nums;
  }

  .gap-cell span {
    font-size: 11px;
    color: var(--ink-2);
  }

  .weak-block {
    padding-top: 2px;
  }

  .practice-strip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 18px;
    padding: 18px 20px;
  }

  .practice-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    justify-content: flex-end;
  }

  @media (max-width: 900px) {
    .sprint-hero {
      align-items: flex-start;
      flex-direction: column;
    }

    .sprint-facts {
      align-items: flex-start;
    }

    .practice-strip {
      align-items: flex-start;
      flex-direction: column;
    }

    .practice-actions {
      justify-content: flex-start;
    }
  }

  @media (max-width: 760px) {
    .overview-grid {
      grid-template-columns: minmax(0, 1fr);
    }

    .gap-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
  }
</style>
