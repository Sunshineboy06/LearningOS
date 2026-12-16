<script lang="ts">
  import { nearest } from '../components/spaces/examDates';
  import { listExamPlansForSpace, onExamPlansChanged, type ExamPlan } from '../lib';
  import {
    aiConfigured,
    formatLocalDate,
    getSpace,
    getSpaceStats,
    onArticlesChanged,
    onExamsChanged,
    onFlashcardsChanged,
    onKnowledgeChanged,
    onMemoryChanged,
    onPlannerChanged,
    onSpacesChanged,
    parseIsoDate,
    recalculateSpaceMastery,
    saveLastLearningLocation,
    toggleSpaceFavorite,
    type SpaceCategory,
    type SpaceStats,
    type StudySpace
  } from '../lib';
  import Icon, { type IconName } from '../components/Icon.svelte';
  import KnowledgeTab from '../components/spaces/KnowledgeTab.svelte';
  import MemoryTab from '../components/spaces/MemoryTab.svelte';
  import PlannerTab from '../components/spaces/PlannerTab.svelte';
  import SpaceMaterialsTab from '../components/spaces/SpaceMaterialsTab.svelte';
  import SpaceOverviewTab from '../components/spaces/SpaceOverviewTab.svelte';
  import ExamsTab from '../components/spaces/ExamsTab.svelte';
  import LessonsTab from '../components/spaces/LessonsTab.svelte';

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
    initialMode,
    onBack,
    onOpenArticle,
    onGoSettings,
    onGoReview,
    onTabChange,
    onModeChange,
    onOpenLesson
  }: Props = $props();

  type DetailTab = 'overview' | 'lessons' | 'materials' | 'knowledge' | 'plan' | 'exams' | 'memory';
  type StudyMode = 'continuous' | 'sprint';

  interface TabMeta {
    id: DetailTab;
    label: string;
    icon: IconName;
  }

  const TABS: TabMeta[] = [
    { id: 'overview', label: '总览', icon: 'today' },
    { id: 'lessons', label: '课堂', icon: 'lesson' },
    { id: 'materials', label: '学习资料', icon: 'library' },
    { id: 'knowledge', label: '章节知识', icon: 'brain' },
    { id: 'plan', label: '学习规划', icon: 'calendar' },
    { id: 'exams', label: '题库与模考', icon: 'award' },
    { id: 'memory', label: '长期记忆', icon: 'sparkles' }
  ];

  const VALID_TABS = new Set<DetailTab>(TABS.map((t) => t.id));

  const CATEGORY_LABELS: Record<SpaceCategory, string> = {
    general: '综合课程',
    math: '数学逻辑',
    science: '自然科学',
    language: '语言文学',
    programming: '编程技术',
    custom: '自定义'
  };

  type ExamTab = 'wrongs' | 'mock' | 'diagnostic';
  function normalizeTab(raw?: string): DetailTab {
    if (raw === 'wrongs' || raw === 'mock' || raw === 'diagnostic') return 'exams';
    const clean = raw?.trim().toLowerCase() as DetailTab | undefined;
    return clean && VALID_TABS.has(clean) ? clean : 'overview';
  }

  const todayStr = formatLocalDate(new Date());

  let selectedTab = $state<DetailTab | null>(null);
  let activeTab = $derived<DetailTab>(selectedTab ?? normalizeTab(initialTab));
  let selectedMode = $state<StudyMode | null>(null);
  let mode = $derived<StudyMode>(selectedMode ?? (initialMode === 'sprint' ? 'sprint' : 'continuous'));
  let plans = $state<ExamPlan[]>([]);
  let selectedId = $state('');
  let selected = $derived(plans.find(p => p.id === selectedId) ?? nearest(plans));
  let space = $state<StudySpace | null>(null);
  let stats = $state<SpaceStats | null>(null);
  let overallMastery = $state<number>(0);
  let loading = $state(true);
  let recalculating = $state(false);
  let togglingFav = $state(false);

  let loadSeq = 0;

  let hasAi = $derived(aiConfigured());

  // Reset local tab override whenever external initialTab prop updates
  $effect(() => {
    initialTab;
    selectedTab = null;
  });

  $effect(() => {
    initialMode;
    selectedMode = null;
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

      const [st, masterySummary] = await Promise.all([
        getSpaceStats(currentId),
        runRecalc ? recalculateSpaceMastery(currentId) : Promise.resolve(null)
      ]);
      if (seq !== loadSeq) return;
      stats = st;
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
      onMemoryChanged(() => void refresh(false))
    ];
    return () => {
      for (const unsub of unsubs) unsub();
    };
  });

  // Record last learning location whenever space or tab changes
  $effect(() => {
    if (!space) return;
    const tabMeta = TABS.find((t) => t.id === activeTab);
    saveLastLearningLocation({
      route: `#/spaces/${encodeURIComponent(space.id)}?tab=${initialTab ?? activeTab}${mode === 'sprint' ? '&mode=sprint' : ''}`,
      label: `${space.name} · ${tabMeta?.label ?? '学习资料'}`,
      spaceId: space.id
    });
  });

  let examCountdown = $derived.by(() => {
    if (!selected) return null;
    try {
      const target = parseIsoDate(selected.date);
      const today = parseIsoDate(todayStr);
      const diffDays = Math.round((target.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));
      return { date: selected.date, diffDays };
    } catch {
      return null;
    }
  });

  function switchTab(tab: DetailTab | ExamTab) {
    if (tab === activeTab) return;
    selectedTab = normalizeTab(tab);
    onTabChange?.(tab);
  }

  function switchMode(next: StudyMode) {
    selectedMode = next;
    onModeChange?.(next);
    if (activeTab !== 'overview') switchTab('overview');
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
          {#if activeTab === 'overview'}
            <div class="mode-switch" role="tablist" aria-label="学习阶段">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'continuous'}
                class="mode-btn"
                class:is-active={mode === 'continuous'}
                onclick={() => switchMode('continuous')}
              >
                持续学习
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'sprint'}
                class="mode-btn"
                class:is-active={mode === 'sprint'}
                onclick={() => switchMode('sprint')}
              >
                考试冲刺
              </button>
            </div>
          {/if}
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
            {#if examCountdown}
              <span
                class="countdown-badge"
                class:is-urgent={examCountdown.diffDays >= 0 && examCountdown.diffDays <= 14}
                class:is-past={examCountdown.diffDays < 0}
              >
                <Icon name="calendar" size={12} />
                {#if examCountdown.diffDays > 0}
                  距考试 {examCountdown.diffDays} 天（{examCountdown.date}）
                {:else if examCountdown.diffDays === 0}
                  今天考试（{examCountdown.date}）
                {:else}
                  考试已过 {Math.abs(examCountdown.diffDays)} 天
                {/if}
              </span>
            {/if}
            {#if (selected?.targetScore ?? space.targetScore) != null}
              <span class="score-badge">
                <Icon name="award" size={12} />
                目标 {selected?.targetScore ?? space.targetScore} 分
              </span>
            {/if}
          </div>

          <h1 class="space-name">{space.name}</h1>
          {#if space.description && activeTab === 'overview'}
            <p class="space-desc">{space.description}</p>
          {/if}
        </div>

        {#if activeTab === 'overview'}
        <div class="mastery-badge" aria-label="综合掌握度 {overallMastery}%">
          <div class="mastery-value" class:is-good={overallMastery >= 80} class:is-mid={overallMastery >= 50 && overallMastery < 80}>
            {overallMastery}%
          </div>
          <div class="mastery-label">综合掌握度</div>
          <div class="mastery-sub">{stats?.knowledgeCount ?? 0} 个知识点</div>
        </div>
        {/if}
      </div>

      {#if stats && activeTab === 'overview'}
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

    <!-- 子标签页导航 -->
    <div class="tab-nav" role="tablist" aria-label="课程模块导航">
      {#each TABS as tab (tab.id)}
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === tab.id}
          class="tab-btn"
          class:is-active={activeTab === tab.id}
          onclick={() => switchTab(tab.id)}
        >
          <Icon name={tab.icon} size={15} />
          <span>{tab.label}</span>
          {#if tab.id === 'materials' && stats && stats.materialsTotal > 0}
            <span class="tab-badge">{stats.materialsTotal}</span>
          {:else if tab.id === 'knowledge' && stats && stats.knowledgeCount > 0}
            <span class="tab-badge">{stats.knowledgeCount}</span>
          {:else if tab.id === 'plan' && stats && stats.pendingTasksCount > 0}
            <span class="tab-badge">{stats.pendingTasksCount}</span>
          {:else if tab.id === 'exams' && stats && stats.openWrongQuestionsCount > 0}
            <span class="tab-badge is-warn">{stats.openWrongQuestionsCount}</span>
          {/if}
        </button>
      {/each}
    </div>

    <!-- 标签页内容区 -->
    <section class="tab-body" role="tabpanel">
      {#if activeTab === 'overview'}
        <SpaceOverviewTab
          {spaceId}
          {space}
          {stats}
          {mode}
          {onOpenArticle}
          {onGoReview}
          onOpenTab={(tab) => switchTab(tab)}
          onSwitchMode={(next) => switchMode(next)}
          {plans}
          {selected}
          choose={id => selectedId = id}
        />
      {:else if activeTab === 'lessons'}
        <LessonsTab {spaceId} spaceName={space.name} onOpenLesson={(id) => onOpenLesson?.(id)} />
      {:else if activeTab === 'materials'}
        <SpaceMaterialsTab {spaceId} {onOpenArticle} />
      {:else if activeTab === 'knowledge'}
        <KnowledgeTab {spaceId} />
      {:else if activeTab === 'plan'}
        <PlannerTab {spaceId} onChanged={handleChildChanged} />
      {:else if activeTab === 'exams'}
        <ExamsTab {spaceId} pane={initialTab} onPaneChange={onTabChange} onChanged={handleChildChanged} {onOpenArticle} />
      {:else if activeTab === 'memory'}
        <MemoryTab {spaceId} onChanged={handleChildChanged} />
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
  .countdown-badge,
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

  .countdown-badge {
    background: var(--paper-2);
    color: var(--ink-2);
  }

  .countdown-badge.is-urgent {
    background: var(--brass-wash);
    color: var(--brass-ink);
  }

  .countdown-badge.is-past {
    background: var(--danger-wash);
    color: var(--danger);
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

  .mastery-badge {
    min-width: 124px;
    padding: 12px 16px;
    border-radius: 14px;
    border: 1px solid color-mix(in srgb, var(--green-700) 30%, var(--rule));
    background: var(--green-wash);
    text-align: center;
    flex-shrink: 0;
  }

  .mastery-value {
    font-family: var(--font-display);
    font-size: 26px;
    font-weight: 700;
    color: var(--green-800);
    line-height: 1.1;
  }

  .mastery-value.is-good {
    color: var(--success);
  }

  .mastery-value.is-mid {
    color: var(--brass-ink);
  }

  .mastery-label {
    margin-top: 4px;
    font-size: 12px;
    font-weight: 600;
    color: var(--ink);
  }

  .mastery-sub {
    margin-top: 2px;
    font-size: 11px;
    color: var(--ink-2);
  }

  .summary { font-size: 13px; color: var(--ink-2); }
  .summary summary { cursor: pointer; width: fit-content; }
  .kpi-strip { display: flex; flex-wrap: wrap; gap: 8px 24px; padding: 12px 0; }
  .space-name { overflow-wrap: anywhere; }
  .mode-switch {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 3px;
    border-radius: 9999px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
  }

  .mode-btn {
    padding: 7px 16px;
    border: 0;
    border-radius: 9999px;
    background: transparent;
    color: var(--ink-2);
    font-family: inherit;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
  }

  .mode-btn:hover {
    color: var(--ink);
    background: var(--surface-hover);
  }

  .mode-btn.is-active {
    background: var(--ink);
    color: var(--paper-2);
  }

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

  .tab-badge.is-warn {
    background: var(--danger-wash);
    color: var(--danger);
  }

  .tab-body {
    min-height: 300px;
  }

  @media (max-width: 760px) {
    .detail-page {
      padding: 18px 14px 84px;
    }

    .space-header { padding: 16px; gap: 12px; }
    .header-main { gap: 8px; }
    .mastery-badge { display: flex; gap: 9px; align-items: center; padding: 7px 10px; }
    .mastery-value { font-size: 16px; }
    .mastery-sub, .mastery-label { margin-top: 0; }
    .space-name { font-size: 22px; }
    .mode-btn { padding: 6px 10px; }
    .tab-nav { display: grid; grid-template-columns: repeat(4, minmax(0,1fr)); gap: 4px; }
    .tab-btn { padding: 8px 2px; gap: 4px; justify-content: center; font-size: 12px; }
    .tab-btn :global(svg) { display: none; }
    .tab-badge { padding-inline: 3px; }
  }
</style>
