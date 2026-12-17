<script lang="ts">
  import { nearest } from '../components/spaces/examDates';
  import { listExamPlansForSpace, onExamPlansChanged, type ExamPlan } from '../lib';
  import {
    aiConfigured,
    getSpace,
    getSpaceStats,
    listLessons,
    onArticlesChanged,
    onLessonsChanged,
    onExamsChanged,
    onFlashcardsChanged,
    onKnowledgeChanged,
    onMemoryChanged,
    onPlannerChanged,
    onSpacesChanged,
    recalculateSpaceMastery,
    saveLastLearningLocation,
    toggleSpaceFavorite,
    type SpaceCategory,
    type SpaceStats,
    type StudySpace
  } from '../lib';
  import Icon, { type IconName } from '../components/Icon.svelte';
  import KnowledgeTab from '../components/spaces/KnowledgeTab.svelte';
  import PlannerTab from '../components/spaces/PlannerTab.svelte';
  import SpaceMaterialsTab from '../components/spaces/SpaceMaterialsTab.svelte';
  import ExamsTab from '../components/spaces/ExamsTab.svelte';
  import LessonsTab from '../components/spaces/LessonsTab.svelte';
  import CourseStatus from '../components/spaces/CourseStatus.svelte';

  interface Props {
    spaceId: string;
    initialTab?: string;
    initialMode?: 'sprint';
    onBack: () => void;
    onOpenArticle: (id: string, page?: number) => void;
    onGoSettings: (focus?: 'ai' | 'account') => void;
    onGoReview?: () => void;
    onTabChange?: (tab: string) => void;
    onModeChange?: (mode: 'continuous' | 'sprint') => void;
    onOpenLesson?: (lessonId: string) => void;
  }

  let {
    spaceId,
    initialTab,
    onBack,
    onOpenArticle,
    onGoSettings,
    onTabChange,
    onOpenLesson
  }: Props = $props();

  type DetailTab = 'lessons' | 'materials' | 'knowledge';
  type InitialRoute = DetailTab | 'plan';

  interface TabMeta {
    id: DetailTab;
    label: string;
    icon: IconName;
  }

  const TABS: TabMeta[] = [
    { id: 'lessons', label: '课堂', icon: 'lesson' },
    { id: 'materials', label: '资料', icon: 'library' },
    { id: 'knowledge', label: '知识与练习', icon: 'brain' }
  ];

  const CATEGORY_LABELS: Record<SpaceCategory, string> = {
    general: '综合课程',
    math: '数学逻辑',
    science: '自然科学',
    language: '语言文学',
    programming: '编程技术',
    custom: '自定义'
  };

  function normalizeRoute(raw?: string): InitialRoute {
    const clean = raw?.trim().toLowerCase();
    if (clean === 'plan') return 'plan';
    if (clean === 'materials') return 'materials';
    if (
      clean === 'knowledge' ||
      clean === 'exams' ||
      clean === 'practice' ||
      clean === 'wrongs' ||
      clean === 'mock' ||
      clean === 'diagnostic'
    ) {
      return 'knowledge';
    }
    // lessons, overview, memory (App redirects memory to footprints), unknown -> 课堂
    return 'lessons';
  }

  let selectedTab = $state<DetailTab | null>(null);
  let plannerOpen = $state(false);
  let initialTabKey = $derived((initialTab ?? '').trim().toLowerCase());
  let initialRoute = $derived(normalizeRoute(initialTab));
  let activeTab = $derived<DetailTab>(
    selectedTab ?? (initialRoute === 'plan' ? 'lessons' : initialRoute)
  );
  let plans = $state<ExamPlan[]>([]);
  let selectedId = $state('');
  let selected = $derived(plans.find(p => p.id === selectedId) ?? nearest(plans));
  let space = $state<StudySpace | null>(null);
  let stats = $state<SpaceStats | null>(null);
  let overallMastery = $state<number>(0);
  let lessonCount = $state(0);
  let loading = $state(true);
  let recalculating = $state(false);
  let togglingFav = $state(false);

  let loadSeq = 0;

  let hasAi = $derived(aiConfigured());

  // Reset local overrides whenever the external route tab changes; ?tab=plan opens the planner editor.
  $effect(() => {
    const route = initialRoute;
    selectedTab = null;
    plannerOpen = route === 'plan';
  });

  async function refresh(runRecalc = false) {
    const seq = ++loadSeq;
    const currentId = spaceId;
    if (!currentId) {
      space = null;
      stats = null;
      loading = false;
      return;
    }

    try {
      const [sp, exams] = await Promise.all([getSpace(currentId), listExamPlansForSpace(currentId)]);
      if (seq !== loadSeq) return;
      if (!sp) {
        space = null;
        stats = null;
        loading = false;
        return;
      }
      plans = exams;
      space = sp;

      const [st, masterySummary, lessons] = await Promise.all([
        getSpaceStats(currentId),
        runRecalc ? recalculateSpaceMastery(currentId) : Promise.resolve(null),
        listLessons(currentId)
      ]);
      if (seq !== loadSeq) return;
      stats = st;
      lessonCount = lessons.length;
      overallMastery = masterySummary ? masterySummary.overallMastery : st.averageMastery;
    } finally {
      if (seq === loadSeq) loading = false;
    }
  }

  $effect(() => {
    const currentId = spaceId;
    if (!currentId) return;
    loading = true;
    void refresh(true);

    const unsubs = [
      onExamPlansChanged(() => void refresh(false)),
      onSpacesChanged(() => void refresh(false)),
      onArticlesChanged(() => void refresh(false)),
      onKnowledgeChanged(() => void refresh(false)),
      onPlannerChanged(() => void refresh(false)),
      onExamsChanged(() => void refresh(false)),
      onFlashcardsChanged(() => void refresh(false)),
      onMemoryChanged(() => void refresh(false)),
      onLessonsChanged(() => void refresh(false))
    ];
    return () => {
      for (const unsub of unsubs) unsub();
    };
  });

  // Record last learning location whenever space, tab or planner state changes
  $effect(() => {
    if (!space) return;
    const tabMeta = TABS.find((t) => t.id === activeTab);
    saveLastLearningLocation({
      route: `#/spaces/${encodeURIComponent(space.id)}?tab=${plannerOpen ? 'plan' : activeTab}`,
      label: `${space.name} · ${plannerOpen ? '学习规划' : tabMeta?.label ?? '课堂'}`,
      spaceId: space.id
    });
  });

  function switchTab(next: DetailTab | string) {
    const route = normalizeRoute(next);
    if (route === 'plan') {
      openPlanner();
      return;
    }
    const target: DetailTab = route;
    const needsRoute = target !== activeTab || plannerOpen || initialTabKey === 'plan' ||
      (initialTabKey !== '' && initialTabKey !== target);
    plannerOpen = false;
    selectedTab = target;
    if (needsRoute) onTabChange?.(target);
  }

  function openPlanner() {
    plannerOpen = true;
    onTabChange?.('plan');
  }

  function closePlanner() {
    const target = activeTab;
    plannerOpen = false;
    selectedTab = target;
    onTabChange?.(target);
  }

  async function handleRecalculateMastery() {
    if (!space || recalculating) return;
    recalculating = true;
    try {
      const summary = await recalculateSpaceMastery(space.id);
      overallMastery = summary.overallMastery;
      await refresh(false);
    } finally {
      recalculating = false;
    }
  }

  async function handleToggleFavorite() {
    if (!space || togglingFav) return;
    togglingFav = true;
    try {
      const updated = await toggleSpaceFavorite(space.id);
      if (updated) space = updated;
    } finally {
      togglingFav = false;
    }
  }

  function handleChildChanged() {
    void refresh(false);
  }
</script>

<div class="detail-page">
  {#if loading}
    <div class="empty-card tile-card" role="status">正在加载课程…</div>
  {:else if !space}
    <div class="empty-card tile-card">
      <h1 class="empty-title">未找到该课程</h1>
      <p class="empty-sub">该课程可能已被删除或链接无效。你可以返回课程列表重新选择。</p>
      <button type="button" class="btn btn-primary" onclick={onBack}>
        <Icon name="back" size={16} />
        返回课程列表
      </button>
    </div>
  {:else}
    <!-- 顶部课程概览卡片 -->
    <header class="space-header tile-card">
      <div class="header-top-row">
        <button type="button" class="back-link" onclick={onBack}>
          <Icon name="back" size={15} />
          <span>全部课程</span>
        </button>

        <div class="header-right-actions">
          <button
            type="button"
            class="btn btn-sm"
            class:is-fav-btn={space.isFavorite}
            disabled={togglingFav}
            onclick={handleToggleFavorite}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill={space.isFavorite ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
            </svg>
            {space.isFavorite ? '已星标' : '星标'}
          </button>
        </div>
      </div>

      <div class="header-main">
        <div class="header-copy">
          <div class="title-line">
            <span class="cat-badge">{CATEGORY_LABELS[space.category] ?? '综合课程'}</span>
            {#if space.status === 'archived'}
              <span class="archived-badge">已归档</span>
            {/if}
            {#if (selected?.targetScore ?? space.targetScore) != null}
              <span class="score-badge">
                <Icon name="award" size={12} />
                目标 {selected?.targetScore ?? space.targetScore} 分
              </span>
            {/if}
          </div>

          <h1 class="space-name">{space.name}</h1>
          {#if space.description}
            <p class="space-desc">{space.description}</p>
          {/if}
        </div>
      </div>

      {#if stats}
        <details class="summary">
          <summary>课程数据与工具</summary>
          <div class="kpi-strip">
            <span>资料 {stats.materialsCompleted} / {stats.materialsTotal}</span>
            <span>薄弱点 {stats.weakKnowledgeCount}</span>
            <span>待办 {stats.pendingTasksCount}</span>
            <span>到期闪卡 {stats.dueFlashcardsCount}</span>
            <span>未掌握错题 {stats.openWrongQuestionsCount}</span>
          </div>
          {#if !hasAi}
            <button
              type="button"
              class="btn btn-ghost btn-sm"
              onclick={() => onGoSettings('ai')}
            >
              <Icon name="sparkles" size={14} />
              配置 AI 引擎
            </button>
          {/if}

          <button
            type="button"
            class="btn btn-sm"
            disabled={recalculating}
            onclick={handleRecalculateMastery}
          >
            <Icon name="sync" size={14} />
            {recalculating ? '校准中…' : '校准掌握度'}
          </button>

        </details>
      {/if}
    </header>

    <!-- 顶部课程状态条：掌握度 + 考试卡 + 本周任务入口 -->
    <CourseStatus
      {spaceId}
      spaceName={space.name}
      mastery={overallMastery}
      {stats}
      {plans}
      {selected}
      choose={(id) => (selectedId = id)}
      onOpenPlanner={openPlanner}
    />

    <!-- 三个分页导航：课堂 / 资料 / 知识与练习 -->
    <div class="tab-nav" role="tablist" aria-label="课程模块导航">
      {#each TABS as tab (tab.id)}
        <button
          type="button"
          role="tab"
          aria-selected={!plannerOpen && activeTab === tab.id}
          class="tab-btn"
          class:is-active={!plannerOpen && activeTab === tab.id}
          onclick={() => switchTab(tab.id)}
        >
          <Icon name={tab.icon} size={15} />
          <span>{tab.label}</span>
          {#if tab.id === 'lessons' && lessonCount > 0}
            <span class="tab-badge">{lessonCount}</span>
          {:else if tab.id === 'materials' && stats && stats.materialsTotal > 0}
            <span class="tab-badge">{stats.materialsTotal}</span>
          {:else if tab.id === 'knowledge' && stats && stats.knowledgeCount > 0}
            <span class="tab-badge">{stats.knowledgeCount}</span>
          {/if}
        </button>
      {/each}
    </div>

    <!-- 分页内容 / 学习规划编辑页 -->
    <section class="tab-body" role="tabpanel">
      {#if plannerOpen}
        <div class="planner-shell tile-card" aria-label="学习规划编辑页">
          <div class="planner-head">
            <div>
              <h2 class="planner-title">学习规划</h2>
              <p class="v-hint">本周任务也会出现在首页「接着来」；从课程状态条的「本周任务」可随时回到这里。</p>
            </div>
            <button type="button" class="btn btn-sm" onclick={closePlanner}>
              <Icon name="back" size={13} />
              返回课程
            </button>
          </div>
          <PlannerTab {spaceId} onChanged={handleChildChanged} />
        </div>
      {:else if activeTab === 'lessons'}
        <LessonsTab {spaceId} spaceName={space.name} onOpenLesson={(id) => onOpenLesson?.(id)} />
      {:else if activeTab === 'materials'}
        <SpaceMaterialsTab {spaceId} {onOpenArticle} />
      {:else if activeTab === 'knowledge'}
        <div class="practice-sections">
          <KnowledgeTab {spaceId} embedded />
          <ExamsTab {spaceId} pane={initialTab} onPaneChange={onTabChange} onChanged={handleChildChanged} {onOpenArticle} />
        </div>
      {/if}
    </section>
  {/if}
</div>

<style>
  .detail-page {
    max-width: var(--content-max, 1680px);
    width: 100%;
    margin: 0 auto;
    padding: 24px var(--page-gutter, 48px) 80px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .empty-card {
    text-align: center;
    padding: 48px 24px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
  }

  .empty-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 22px;
    color: var(--ink);
  }

  .empty-sub {
    margin: 0 0 8px;
    font-size: 14px;
    color: var(--ink-2);
    max-width: 440px;
  }

  .space-header {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .header-top-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }

  .back-link {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 13px;
    font-weight: 600;
    color: var(--ink-2);
    padding: 4px 8px;
    margin-left: -8px;
    border-radius: 8px;
  }

  .back-link:hover {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .header-right-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .is-fav-btn {
    background: var(--brass-wash);
    border-color: var(--brass-soft);
    color: var(--brass-ink);
  }

  .header-main {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
  }

  .header-copy {
    flex: 1 1 360px;
    min-width: 0;
  }

  .title-line {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    margin-bottom: 6px;
  }

  .cat-badge,
  .archived-badge,
  .score-badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 9px;
    border-radius: 99px;
    font-size: 11.5px;
    font-weight: 600;
  }

  .cat-badge {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .archived-badge {
    background: var(--paper-2);
    border: 1px solid var(--rule);
    color: var(--ink-3);
  }

  .score-badge {
    background: var(--brass-wash);
    color: var(--brass-ink);
  }

  .space-name {
    margin: 0;
    font-family: var(--font-display);
    font-size: 26px;
    font-weight: 600;
    color: var(--ink);
    line-height: 1.25;
  }

  .space-desc {
    margin: 6px 0 0;
    font-size: 13.5px;
    color: var(--ink-2);
    line-height: 1.55;
  }

  .summary { font-size: 13px; color: var(--ink-2); }
  .summary summary { cursor: pointer; width: fit-content; }
  .kpi-strip { display: flex; flex-wrap: wrap; gap: 8px 24px; padding: 12px 0; }
  .space-name { overflow-wrap: anywhere; }
  .tab-nav {
    display: flex;
    align-items: center;
    gap: 6px;
    overflow-x: auto;
    padding: 5px;
    border-radius: 14px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
  }

  .tab-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 8px 12px;
    border-radius: 10px;
    font-size: 13.5px;
    font-weight: 600;
    color: var(--ink-2);
    white-space: nowrap;
    transition: all var(--duration-fast) ease;
  }

  .tab-btn:hover {
    color: var(--ink);
    background: color-mix(in srgb, var(--card) 60%, transparent);
  }

  .tab-btn.is-active {
    background: var(--primary-wash);
    color: var(--green-700);
  }

  .tab-badge {
    padding: 1px 6px;
    border-radius: 99px;
    font-size: 11px;
    background: var(--green-wash);
    color: var(--green-800);
  }

  .tab-body {
    min-height: 300px;
  }

  .practice-sections {
    display: flex;
    flex-direction: column;
    gap: 20px;
    min-width: 0;
  }

  .planner-shell {
    padding: 18px 20px;
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-width: 0;
  }

  .planner-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .planner-title {
    margin: 0 0 4px;
    font-family: var(--font-display);
    font-size: 19px;
    font-weight: 600;
    color: var(--ink);
  }

  @media (max-width: 760px) {
    .detail-page {
      padding: 18px 14px 84px;
    }

    .space-header { padding: 16px; gap: 12px; }
    .header-main { gap: 8px; }
    .space-name { font-size: 22px; }
    .tab-nav { display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap: 4px; }
    .tab-btn { padding: 8px 2px; gap: 4px; justify-content: center; font-size: 12px; }
    .tab-btn :global(svg) { display: none; }
    .tab-badge { padding-inline: 3px; }
    .planner-shell { padding: 14px; }
  }
</style>
