<script lang="ts">
  import { untrack } from 'svelte';
  import { nearest } from '../components/spaces/examDates';
  import type { Feature } from '../components/tour/tours';
  import { listExamPlansForSpace, onExamPlansChanged, type ExamPlan } from '../lib';
  import {
    aiConfigured,
    getChatSession,
    getSpace,
    getSpaceStats,
    listArticles,
    listChatMessages,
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
    type ChatMessage,
    type ChatSession,
    type SpaceCategory,
    type SpaceStats,
    type StudySpace
  } from '../lib';
  import { readCourseReturn, rememberCourseReturn } from '../components/navigation';
  import Icon, { type IconName } from '../components/Icon.svelte';
  import Guide from '../components/Guide.svelte';
  import { announceSubview } from '../components/tour/tour-events';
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
    initialWrongId?: string;
    initialQuestionId?: string;
    initialKpId?: string;
    chatSessionId?: string;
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
    initialWrongId,
    initialQuestionId,
    initialKpId,
    chatSessionId,
    onBack,
    onOpenArticle,
    onGoSettings,
    onTabChange,
    onOpenLesson
  }: Props = $props();

  type DetailTab = 'lessons' | 'materials' | 'knowledge' | 'practice';
  type InitialRoute = DetailTab | 'plan';

  interface TabMeta {
    id: DetailTab;
    label: string;
    icon: IconName;
  }

  const TABS: TabMeta[] = [
    { id: 'lessons', label: '课堂', icon: 'lesson' },
    { id: 'materials', label: '资料', icon: 'library' },
    { id: 'knowledge', label: '知识', icon: 'brain' },
    { id: 'practice', label: '练习', icon: 'question' }
  ];

  const CATEGORY_LABELS: Record<SpaceCategory, string> = {
    general: '综合课程',
    math: '数学逻辑',
    science: '自然科学',
    language: '语言文学',
    programming: '编程技术',
    custom: '自定义'
  };

  function normalizeRoute(raw?: string, wrongId?: string, questionId?: string): InitialRoute {
    const clean = raw?.trim().toLowerCase();
    if (clean === 'plan') return 'plan';
    if (clean === 'materials') return 'materials';
    if (clean === 'knowledge') {
      return wrongId || questionId ? 'practice' : 'knowledge';
    }
    if (
      clean === 'exams' ||
      clean === 'practice' ||
      clean === 'wrongs' ||
      clean === 'mock' ||
      clean === 'diagnostic'
    ) {
      return 'practice';
    }
    // lessons, overview, memory (App redirects memory to footprints), unknown -> 课堂
    return 'lessons';
  }

  function returnKeyForRoute(raw: string, wrongId?: string): string {
    const clean = raw.trim().toLowerCase();
    if (clean === 'plan' || clean === 'chat') return '';
    if (clean === 'wrongs') return 'wrongs';
    if (clean === 'exams') return wrongId ? 'wrongs' : 'exams';
    if (clean === 'knowledge') return wrongId ? 'wrongs' : 'knowledge';
    if (clean === 'materials') return 'materials';
    if (clean === 'lessons' || clean === '' || clean === 'overview') return 'lessons';
    if (clean === 'practice' || clean === 'mock' || clean === 'diagnostic') return 'practice';
    return clean || 'lessons';
  }

  const initialRawTab = untrack(() => (initialTab ?? '').trim().toLowerCase());
  const initialWrongIdValue = untrack(() => initialWrongId);
  const initialQuestionIdValue = untrack(() => initialQuestionId);
  let initialTabKey = $derived((initialTab ?? '').trim().toLowerCase());
  let selectedTab = $state<DetailTab>(
    initialRawTab === 'plan' || initialRawTab === 'chat'
      ? 'lessons'
      : (normalizeRoute(initialRawTab, initialWrongIdValue, initialQuestionIdValue) as DetailTab)
  );
  let plannerOpen = $state(initialRawTab === 'plan');
  let currentSubKey = $state(initialRawTab === 'plan' || initialRawTab === 'chat' ? 'lessons' : returnKeyForRoute(initialRawTab, initialWrongIdValue));
  let returnTabBeforePlan = $state('');
  let chatRouteActive = $state(initialRawTab === 'chat');
  let chatLoading = $state(false);
  let chatMissing = $state(false);
  let chatSession = $state<ChatSession | null>(null);
  let chatMessages = $state<ChatMessage[]>([]);
  let chatLoadSeq = 0;
  let lastRouteEffectKey = '';
  let lastEffectSpaceId = '';
  let activeTab = $derived<DetailTab>(selectedTab);
  let spaceSubviewTour: Feature = $derived(
    plannerOpen
      ? 'spacePlanner'
      : activeTab === 'lessons'
        ? 'spaceLessons'
        : activeTab === 'materials'
          ? 'spaceMaterials'
          : activeTab === 'practice'
            ? 'spaceExams'
            : 'spaceKnowledge'
  );
  $effect(() => {
    if (!space || chatRouteActive) return;
    announceSubview(spaceSubviewTour);
  });
  let plans = $state<ExamPlan[]>([]);
  let selectedId = $state('');
  let selected = $derived(plans.find(p => p.id === selectedId) ?? nearest(plans));
  let space = $state<StudySpace | null>(null);
  let stats = $state<SpaceStats | null>(null);
  let overallMastery = $state<number>(0);
  let lessonCount = $state(0);
  let materialsTotal = $state(0);
  let materialsCompleted = $state(0);
  let loading = $state(true);
  let loadError = $state('');
  let recalculating = $state(false);
  let togglingFav = $state(false);

  let loadSeq = 0;

  let hasAi = $derived(aiConfigured());

  // External route changes drive the visible tab; ?tab=plan opens the planner while remembering
  // which tab/subpage/mode the user came from so "返回课程" restores it.
  $effect(() => {
    const raw = (initialTab ?? '').trim().toLowerCase();
    const wrongId = initialWrongId?.trim() || undefined;
    const questionId = initialQuestionId?.trim() || undefined;
    const kpId = initialKpId?.trim() || undefined;
    const sessionId = chatSessionId?.trim() || undefined;
    const key = `${spaceId}|${raw}|${wrongId ?? ''}|${questionId ?? ''}|${kpId ?? ''}|${sessionId ?? ''}`;
    if (key === lastRouteEffectKey) return;
    lastRouteEffectKey = key;
    if (spaceId !== lastEffectSpaceId) {
      lastEffectSpaceId = spaceId;
      returnTabBeforePlan = '';
      currentSubKey = 'lessons';
    }
    if (raw === 'chat') {
      plannerOpen = false;
      chatRouteActive = true;
      void loadChatFallback(sessionId);
      return;
    }
    chatRouteActive = false;
    chatLoadSeq += 1;
    if (raw === 'plan') {
      plannerOpen = true;
      selectedTab = normalizeRoute(currentSubKey || returnTabBeforePlan) as DetailTab;
      if (!returnTabBeforePlan) {
        const saved = readCourseReturn(spaceId);
        returnTabBeforePlan = saved?.tab || currentSubKey || 'lessons';
      }
      return;
    }
    const nextTab = normalizeRoute(
      (raw === '' && spaceId ? readCourseReturn(spaceId)?.tab : '') || raw,
      wrongId,
      questionId
    ) as DetailTab;
    plannerOpen = false;
    selectedTab = nextTab;
    const subKey = returnKeyForRoute(raw, wrongId);
    if (subKey) {
      currentSubKey = subKey;
      returnTabBeforePlan = subKey;
      rememberCourseReturn(spaceId, subKey);
    }
  });

  let browserRequestSeq = $state(0);
  $effect(() => {
    if (typeof window === 'undefined') return;
    const onBrowserCommand = (event: Event) => {
      if ((event as CustomEvent<{ action?: string }>).detail?.action !== 'open') return;
      if (plannerOpen || activeTab !== 'materials' || chatRouteActive) switchTab('materials');
      browserRequestSeq += 1;
    };
    window.addEventListener('ice-study-browser-command', onBrowserCommand);
    return () => window.removeEventListener('ice-study-browser-command', onBrowserCommand);
  });
  async function loadChatFallback(sessionId?: string) {
    const seq = ++chatLoadSeq;
    chatLoading = true;
    chatMissing = false;
    chatSession = null;
    chatMessages = [];
    if (!sessionId) {
      chatLoading = false;
      chatMissing = true;
      return;
    }
    try {
      const found = await getChatSession(sessionId);
      if (seq !== chatLoadSeq) return;
      if (!found || (found.spaceId && found.spaceId !== spaceId)) {
        chatMissing = true;
        return;
      }
      chatSession = found;
      const rows = await listChatMessages(found.id);
      if (seq !== chatLoadSeq) return;
      chatMessages = rows;
    } catch {
      if (seq === chatLoadSeq) chatMissing = true;
    } finally {
      if (seq === chatLoadSeq) chatLoading = false;
    }
  }

  async function refresh(runRecalc = false) {
    const seq = ++loadSeq;
    const currentId = spaceId;
    if (!currentId) {
      space = null;
      stats = null;
      loadError = '';
      loading = false;
      return;
    }

    try {
      const [sp, exams] = await Promise.all([getSpace(currentId), listExamPlansForSpace(currentId)]);
      if (seq !== loadSeq) return;
      if (!sp) {
        space = null;
        stats = null;
        loadError = '';
        loading = false;
        return;
      }
      plans = exams;
      space = sp;

      const [st, masterySummary, lessons, articles] = await Promise.all([
        getSpaceStats(currentId),
        runRecalc ? recalculateSpaceMastery(currentId) : Promise.resolve(null),
        listLessons(currentId),
        listArticles({ spaceId: currentId })
      ]);
      if (seq !== loadSeq) return;
      stats = st;
      lessonCount = lessons.length;
      materialsTotal = articles.length;
      materialsCompleted = articles.filter((item) => item.studyStatus === 'completed').length;
      overallMastery = masterySummary ? masterySummary.overallMastery : st.averageMastery;
      loadError = '';
    } catch (err) {
      if (seq === loadSeq && !space) {
        loadError = err instanceof Error && err.message ? err.message : '加载课程失败，请稍后重试。';
      }
    } finally {
      if (seq === loadSeq) loading = false;
    }
  }

  function retryLoad() {
    loadError = '';
    loading = true;
    void refresh(true);
  }

  $effect(() => {
    const currentId = spaceId;
    if (!currentId) return;
    loading = true;
    loadError = '';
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
    if (!space || chatRouteActive) return;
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
      initialTabKey === 'chat' || (initialTabKey !== '' && initialTabKey !== target);
    plannerOpen = false;
    selectedTab = target;
    currentSubKey = target;
    returnTabBeforePlan = target;
    rememberCourseReturn(spaceId, target);
    if (needsRoute) onTabChange?.(target);
  }

  function handleExamsPaneChange(pane: string) {
    const key = pane === 'wrongs' ? 'wrongs' : 'exams';
    currentSubKey = key;
    returnTabBeforePlan = key;
    rememberCourseReturn(spaceId, key);
    onTabChange?.(pane);
  }

  function openPlanner() {
    returnTabBeforePlan =
      currentSubKey || returnKeyForRoute(initialTabKey, initialWrongId) || 'lessons';
    rememberCourseReturn(spaceId, returnTabBeforePlan);
    plannerOpen = true;
    onTabChange?.('plan');
  }

  function closePlanner() {
    const target = returnTabBeforePlan || readCourseReturn(spaceId)?.tab || activeTab || 'lessons';
    plannerOpen = false;
    selectedTab = normalizeRoute(target) as DetailTab;
    currentSubKey = target;
    returnTabBeforePlan = target;
    rememberCourseReturn(spaceId, target);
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
  {:else if loadError && !space}
    <div class="empty-card tile-card" role="alert">
      <h1 class="empty-title">课程加载失败</h1>
      <p class="empty-sub">{loadError}</p>
      <div class="load-error-actions">
        <button type="button" class="btn btn-primary" onclick={retryLoad}>
          <Icon name="sync" size={16} />
          重试
        </button>
        <button type="button" class="btn" onclick={onBack}>
          <Icon name="back" size={16} />
          返回课程列表
        </button>
      </div>
    </div>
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
    <!-- 顶部课程概览（与其它页面同一套标题区，不再用卡片页头） -->
    <header class="v-head space-header" data-tour="space-detail-head">
      <div class="v-head-row">
        <div class="space-title-row">
          <button type="button" class="back-link" onclick={onBack}>
            <Icon name="back" size={15} />
            <span>全部课程</span>
          </button>
          <h1 class="v-title space-name">{space.name}</h1>
        </div>

        <div class="header-right-actions">
          <Guide id={spaceSubviewTour} />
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

      <div class="space-meta">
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
        {#if space.description}
          <p class="v-sub space-desc">{space.description}</p>
        {/if}
      </div>

      {#if stats}
        <details class="summary" data-tour="space-detail-stats">
          <summary>课程数据与工具</summary>
          <div class="kpi-strip">
            <span>资料 {materialsCompleted} / {materialsTotal}</span>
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

    {#if chatRouteActive}
      <section class="tile-card chat-fallback" aria-label="课程旧对话">
        {#if chatLoading}
          <p class="v-hint" role="status">正在加载对话内容…</p>
        {:else if chatMissing}
          <h2 class="chat-fallback-title">找不到这个对话</h2>
          <p class="v-hint">
            {chatSessionId
              ? '这个对话可能已被删除，或不属于当前课程。你可以返回课堂继续学习。'
              : '这个链接缺少对话编号，无法打开原对话。请返回课堂继续学习。'}
          </p>
          <div class="chat-fallback-actions">
            <button type="button" class="btn btn-primary btn-sm" onclick={() => switchTab('lessons')}>
              <Icon name="back" size={14} />返回课堂
            </button>
            <button type="button" class="btn btn-sm" onclick={onBack}>全部课程</button>
          </div>
        {:else if chatSession}
          <h2 class="chat-fallback-title">关于本课程的旧对话</h2>
          <p class="v-hint">
            这个对话没有关联到具体课堂或考试，已在这里显示原有对话内容：{chatSession.title}
          </p>
          {#if chatMessages.length === 0}
            <p class="v-hint">这个对话还没有消息。</p>
          {:else}
            <ul class="chat-fallback-list">
              {#each chatMessages as msg (msg.id)}
                <li class="chat-fallback-msg is-{msg.role}">
                  <span class="chat-fallback-role">{msg.role === 'user' ? '我' : 'AI'}</span>
                  <p class="chat-fallback-text">{msg.content}</p>
                </li>
              {/each}
            </ul>
          {/if}
          <div class="chat-fallback-actions">
            <button type="button" class="btn btn-primary btn-sm" onclick={() => switchTab('lessons')}>
              <Icon name="back" size={14} />返回课堂
            </button>
            <button type="button" class="btn btn-sm" onclick={onBack}>全部课程</button>
          </div>
        {/if}
      </section>
    {:else}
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
      onOpenTab={(tab) => switchTab(tab)}
    />

    <!-- 四个分页导航：课堂 / 资料 / 知识 / 练习 -->
    <div class="tab-nav" role="tablist" aria-label="课程模块导航" data-tour="space-detail-tabs">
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
          {:else if tab.id === 'materials' && materialsTotal > 0}
            <span class="tab-badge">{materialsTotal}</span>
          {:else if tab.id === 'knowledge' && stats && stats.knowledgeCount > 0}
            <span class="tab-badge">{stats.knowledgeCount}</span>
          {:else if tab.id === 'practice' && stats && stats.openWrongQuestionsCount > 0}
            <span class="tab-badge">{stats.openWrongQuestionsCount}</span>
          {/if}
        </button>
      {/each}
    </div>

    <!-- 分页内容 / 学习规划编辑页 -->
    <section class="tab-body" role="tabpanel" data-tour="space-detail-body">
      {#if plannerOpen}
        <div class="planner-shell tile-card" aria-label="学习规划编辑页" data-tour="space-detail-planner">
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
        <SpaceMaterialsTab {spaceId} {onOpenArticle} browserRequest={browserRequestSeq} />
      {:else if activeTab === 'knowledge'}
        <KnowledgeTab {spaceId} embedded focusKpId={initialKpId} />
      {:else if activeTab === 'practice'}
        <ExamsTab
          {spaceId}
          pane={initialTab}
          initialWrongId={initialWrongId}
          initialQuestionId={initialQuestionId}
          onPaneChange={handleExamsPaneChange}
          onChanged={handleChildChanged}
          {onOpenArticle}
        />
      {/if}
    </section>
    {/if}
  {/if}
</div>

<style>
  .detail-page {
    max-width: var(--content-max, 1680px);
    width: 100%;
    margin: 0 auto;
    padding: var(--page-top-pad, 24px) var(--page-gutter, 48px) 80px;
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

  .load-error-actions {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .space-header {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-bottom: 0;
  }

  .space-title-row {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    flex-wrap: nowrap;
  }

  .back-link {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 13px;
    font-weight: 600;
    color: var(--ink-2);
    padding: 4px 8px;
    margin-left: -8px;
    border-radius: 8px;
    white-space: nowrap;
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

  .space-meta {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .title-line {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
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
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .space-desc {
    margin-top: 2px;
  }

  .summary { font-size: 13px; color: var(--ink-2); }
  .summary summary { cursor: pointer; width: fit-content; }
  .kpi-strip { display: flex; flex-wrap: wrap; gap: 8px 24px; padding: 12px 0; }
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

  .chat-fallback {
    padding: 22px 24px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .chat-fallback-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 20px;
    color: var(--ink);
  }

  .chat-fallback-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .chat-fallback-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
    max-height: 520px;
    overflow: auto;
  }

  .chat-fallback-msg {
    border: 1px solid var(--rule);
    border-radius: 10px;
    background: var(--paper-2);
    padding: 10px 12px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .chat-fallback-role {
    font-size: 11.5px;
    font-weight: 600;
    color: var(--ink-3);
  }

  .chat-fallback-text {
    margin: 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font-size: 13.5px;
    line-height: 1.65;
    color: var(--ink);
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
      padding: var(--page-top-pad, 16px) 14px 84px;
    }

    .space-header { gap: 6px; }
    .back-link span { display: none; }
    .tab-nav { display: grid; grid-template-columns: repeat(4, minmax(0,1fr)); gap: 4px; }
    .tab-btn { padding: 8px 2px; gap: 4px; justify-content: center; font-size: 12px; }
    .tab-btn :global(svg) { display: none; }
    .tab-badge { padding-inline: 3px; }
    .planner-shell { padding: 14px; }
  }
</style>
