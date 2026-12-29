<script lang="ts">
  import { iceCue } from '../iceVoiceEvents';
  import { atlasDialog } from '../components/atlasDialog';
  import { scheduledCourses } from '../components/spaces/examDates';
  import {
    archiveSpace,
    createSpace,
    deleteSpace,
    formatLocalDate,
    getSpaceStats,
    listSpaces, onExamPlansChanged,
    onArticlesChanged,
    onExamsChanged,
    onFlashcardsChanged,
    onKnowledgeChanged,
    onPlannerChanged,
    onSpacesChanged,
    parseIsoDate,
    restoreSpace,
    toggleSpaceFavorite,
    updateSpace,
    type SpaceCategory,
    type SpaceStats,
    type StudySpace
  } from '../lib';
  import { formatRelativeTime } from '../components/format';
  import StudyArt from '../components/StudyArt.svelte';
  import Icon from '../components/Icon.svelte';
  import Guide from '../components/Guide.svelte';
  import SpotlightCard from '../components/motion/SpotlightCard.svelte';

  interface Props {
    cardsDueTotal?: number;
    onGoCards: (spaceId?: string) => void;
    create?: boolean;
    onOpenSpace: (id: string, tab?: string, mode?: 'sprint') => void;
  }

  let { onOpenSpace, create, onGoCards, cardsDueTotal = 0 }: Props = $props();

  type FilterTab = 'active' | 'favorite' | 'archived';

  const CATEGORY_OPTIONS: Array<{ value: SpaceCategory; label: string }> = [
    { value: 'general', label: '综合课程' },
    { value: 'math', label: '数学逻辑' },
    { value: 'science', label: '自然科学' },
    { value: 'language', label: '语言文学' },
    { value: 'programming', label: '编程技术' },
    { value: 'custom', label: '自定义' }
  ];

  const todayStr = formatLocalDate(new Date());

  let spaces = $state<StudySpace[]>([]);
  let statsMap = $state<Record<string, SpaceStats>>({});
  let loading = $state(true);

  let activeTab = $state<FilterTab>('active');
  let categoryFilter = $state<SpaceCategory | 'all'>('all');
  let search = $state('');

  let noticeMsg = $state('');
  let errorMsg = $state('');
  let loadError = $state('');

  // Modal state
  let showModal = $state(false);
  let editingSpace = $state<StudySpace | null>(null);
  let formName = $state('');
  let formCategory = $state<SpaceCategory>('general');
  let formDescription = $state('');
  let formTargetScore = $state<string | number | null>('');

  let formFavorite = $state(false);
  let formError = $state('');
  let saving = $state(false);

  // Two-step soft delete confirm
  let confirmingDeleteId = $state<string | null>(null);
  let detachOnDelete = $state(true);
  let busyIds = $state<Set<string>>(new Set());

  let loadSeq = 0;

  // A database upgrade blocked by another tab never rejects: it just waits. Fail fast with
  // an actionable message instead of leaving the page on "正在加载课程…" forever.
  const BLOCKED_HINT = '本地数据库被其他 Learning OS 标签页或窗口占用，新版本无法升级。请关闭其他标签页后重试。';

  function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(BLOCKED_HINT)), ms);
      work.then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (err) => {
          clearTimeout(timer);
          reject(err);
        }
      );
    });
  }

  async function refresh() {
    const seq = ++loadSeq;
    try {
      const list = await withTimeout(listSpaces({ includeArchived: true }).then(scheduledCourses), 8000);
      const statsEntries = await Promise.all(
        list.map(async (sp) => [sp.id, await getSpaceStats(sp.id)] as const)
      );
      if (seq !== loadSeq) return;
      spaces = list;
      statsMap = Object.fromEntries(statsEntries);
      loadError = '';
    } catch (err) {
      if (seq === loadSeq) {
        const message = err instanceof Error && err.message ? err.message : '加载课程失败';
        if (spaces.length === 0) loadError = message;
        else errorMsg = `刷新课程失败：${message}`;
      }
    } finally {
      if (seq === loadSeq) loading = false;
    }
  }

  function retryLoad() {
    loadError = '';
    loading = true;
    void refresh();
  }

  $effect(() => {
    void refresh();
    const unsubs = [
      onExamPlansChanged(() => void refresh()),
      onSpacesChanged(() => void refresh()),
      onArticlesChanged(() => void refresh()),
      onKnowledgeChanged(() => void refresh()),
      onPlannerChanged(() => void refresh()),
      onFlashcardsChanged(() => void refresh()),
      onExamsChanged(() => void refresh())
    ];
    return () => {
      for (const unsub of unsubs) unsub();
    };
  });

  // Esc key closes modal
  $effect(() => {
    if (!showModal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.isComposing && !e.defaultPrevented) {
        e.preventDefault();
        showModal = false;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  let counts = $derived.by(() => {
    let active = 0;
    let favorite = 0;
    let archived = 0;
    for (const sp of spaces) {
      if (sp.status === 'archived') {
        archived++;
      } else {
        active++;
        if (sp.isFavorite) favorite++;
      }
    }
    return { active, favorite, archived };
  });

  let filteredSpaces = $derived.by(() => {
    const q = search.trim().toLowerCase();
    return spaces.filter((sp) => {
      if (activeTab === 'active' && sp.status !== 'active') return false;
      if (activeTab === 'favorite' && (sp.status !== 'active' || !sp.isFavorite)) return false;
      if (activeTab === 'archived' && sp.status !== 'archived') return false;
      if (categoryFilter !== 'all' && sp.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        sp.name.toLowerCase().includes(q) ||
        sp.description.toLowerCase().includes(q) ||
        categoryLabel(sp.category).toLowerCase().includes(q)
      );
    });
  });

  function categoryLabel(cat: SpaceCategory): string {
    return CATEGORY_OPTIONS.find((item) => item.value === cat)?.label ?? '综合课程';
  }

  function examDaysDelta(examDate?: string | null): number | null {
    if (!examDate) return null;
    try {
      const target = parseIsoDate(examDate);
      const today = parseIsoDate(todayStr);
      return Math.round((target.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));
    } catch {
      return null;
    }
  }

  function isCourseEmpty(st: SpaceStats | undefined): boolean {
    if (!st) return false;
    return (
      (st.materialsTotal ?? 0) === 0 &&
      (st.knowledgeCount ?? 0) === 0 &&
      (st.pendingTasksCount ?? 0) === 0 &&
      (st.completedTasksCount ?? 0) === 0 &&
      (st.flashcardsTotal ?? 0) === 0 &&
      (st.dueFlashcardsCount ?? 0) === 0 &&
      (st.openWrongQuestionsCount ?? 0) === 0 &&
      (st.averageMastery ?? 0) <= 0
    );
  }

  function courseSummary(
    sp: StudySpace,
    st: SpaceStats | undefined
  ): { text: string; hint: string; open: () => void } | null {
    if (!st) return null;
    if ((st.openWrongQuestionsCount ?? 0) > 0) {
      return {
        text: `还有 ${st.openWrongQuestionsCount} 道错题待攻克`,
        hint: '去错题本',
        open: () => onOpenSpace(sp.id, 'wrongs')
      };
    }
    if ((st.pendingTasksCount ?? 0) > 0) {
      return {
        text: `${st.pendingTasksCount} 个任务待办`,
        hint: '看计划',
        open: () => onOpenSpace(sp.id, 'plan')
      };
    }
    if ((st.dueFlashcardsCount ?? 0) > 0) {
      return {
        text: `${st.dueFlashcardsCount} 张闪卡到期`,
        hint: '去复习',
        open: () => onGoCards(sp.id)
      };
    }
    if ((st.knowledgeCount ?? 0) > 0) {
      return {
        text: `综合掌握度 ${Math.round(st.averageMastery ?? 0)}% · ${st.knowledgeCount} 个知识点`,
        hint: '看知识',
        open: () => onOpenSpace(sp.id, 'knowledge')
      };
    }
    if ((st.materialsTotal ?? 0) > 0) {
      return {
        text: `资料进度 ${st.materialsCompleted ?? 0} / ${st.materialsTotal} 份`,
        hint: '看资料',
        open: () => onOpenSpace(sp.id, 'materials')
      };
    }
    if ((st.completedTasksCount ?? 0) > 0) {
      return {
        text: `已完成 ${st.completedTasksCount} 个学习任务`,
        hint: '看计划',
        open: () => onOpenSpace(sp.id, 'plan')
      };
    }
    return null;
  }

  function setBusy(id: string, busy: boolean) {
    const next = new Set(busyIds);
    if (busy) next.add(id);
    else next.delete(id);
    busyIds = next;
  }

  $effect(() => {
    if (create) {
      openCreateModal();
      window.history.replaceState(null, '', '#/spaces');
    }
  });

  function openCreateModal() {
    editingSpace = null;
    formName = '';
    formCategory = 'general';
    formDescription = '';
    formTargetScore = '';

    formFavorite = false;
    formError = '';
    showModal = true;
  }

  function openEditModal(sp: StudySpace) {
    editingSpace = sp;
    formName = sp.name;
    formCategory = sp.category;
    formDescription = sp.description;
    formTargetScore = sp.targetScore != null ? String(sp.targetScore) : '';

    formFavorite = sp.isFavorite;
    formError = '';
    showModal = true;
  }

  async function handleSaveModal(e: SubmitEvent) {
    e.preventDefault();
    if (saving) return;
    const name = formName.trim();
    if (!name) {
      formError = '请输入课程名称';
      return;
    }

    let targetScore: number | null = null;
    const rawTargetScore = formTargetScore == null ? '' : String(formTargetScore).trim();
    if (rawTargetScore) {
      const n = Number(rawTargetScore);
      if (!Number.isFinite(n) || n < 0) {
        formError = '目标分数需为非负数字';
        return;
      }
      targetScore = n;
    }

    saving = true;
    formError = '';
    try {
      if (editingSpace) {
        await withTimeout(
          updateSpace(editingSpace.id, {
            name,
            category: formCategory,
            description: formDescription.trim(),
            targetScore,
            isFavorite: formFavorite
          }),
          8000
        );
        noticeMsg = `已更新课程「${name}」。`;
      } else {
        const created = await withTimeout(
          createSpace({
            name,
            category: formCategory,
            description: formDescription.trim(),
            targetScore,
            isFavorite: formFavorite
          }),
          8000
        );
        showModal = false;
        iceCue('course_05');
        onOpenSpace(created.id);
        return;
      }
      showModal = false;
      await refresh();
    } catch (err) {
      formError = err instanceof Error ? err.message : '保存课程失败';
    } finally {
      saving = false;
    }
  }

  async function handleToggleFavorite(sp: StudySpace) {
    setBusy(sp.id, true);
    try {
      await toggleSpaceFavorite(sp.id);
    } finally {
      setBusy(sp.id, false);
    }
  }

  async function handleArchiveOrRestore(sp: StudySpace) {
    setBusy(sp.id, true);
    errorMsg = '';
    try {
      if (sp.status === 'archived') {
        await restoreSpace(sp.id);
        noticeMsg = `已恢复课程「${sp.name}」。`;
      } else {
        await archiveSpace(sp.id);
        noticeMsg = `已归档课程「${sp.name}」，可随时在「已归档」中恢复。`;
      }
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : '操作失败';
    } finally {
      setBusy(sp.id, false);
    }
  }

  async function handleDeleteSpace(sp: StudySpace) {
    setBusy(sp.id, true);
    errorMsg = '';
    try {
      await deleteSpace(sp.id, { detachMaterials: detachOnDelete });
      confirmingDeleteId = null;
      noticeMsg = `已将「${sp.name}」移入回收站，30 天内可在设置中恢复。`;
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : '删除失败';
    } finally {
      setBusy(sp.id, false);
    }
  }
</script>

<div class="page">
  <header class="page-head" data-tour="spaces-head">
    <div>
      <h1 class="page-title">课程 <img src="./ice/skins/academy.webp" alt="" width="36" height="54" style="vertical-align: middle" /> <Guide id="spaces" /></h1>
      <p class="page-sub">
        {spaces.length ? `进行中 ${counts.active} 门 · 已归档 ${counts.archived} 门` : '在这里管理课程资料、学习计划和考试。'}
      </p>
    </div>
    {#if spaces.length}
    <button type="button" class="btn btn-primary" data-tour="spaces-create" onclick={openCreateModal}>
      <Icon name="plus" size={16} />
      新建课程
    </button>
    {/if}
  </header>

  {#if cardsDueTotal > 0}
    <button type="button" class="due-link" onclick={() => onGoCards()}>
      <Icon name="review" size={16} />{cardsDueTotal} 张闪卡到期 <strong>开始复习</strong>
    </button>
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

  <!-- 状态标签与搜索过滤 -->
  {#if spaces.length}
  <div class="controls-bar" data-tour="spaces-controls">
    <div class="status-tabs chapter-nav" role="tablist" aria-label="课程状态筛选">
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === 'active'}
        class="tab-pill"
        class:is-active={activeTab === 'active'}
        onclick={() => (activeTab = 'active')}
      >
        进行中 <span class="tab-count">{counts.active}</span>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === 'favorite'}
        class="tab-pill"
        class:is-active={activeTab === 'favorite'}
        onclick={() => (activeTab = 'favorite')}
      >
        已星标 <span class="tab-count">{counts.favorite}</span>
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={activeTab === 'archived'}
        class="tab-pill"
        class:is-active={activeTab === 'archived'}
        onclick={() => (activeTab = 'archived')}
      >
        已归档 <span class="tab-count">{counts.archived}</span>
      </button>
    </div>

    <div class="filter-right">
      <select class="field-select cat-select" aria-label="按课程门类筛选" bind:value={categoryFilter}>
        <option value="all">全部门类</option>
        {#each CATEGORY_OPTIONS as opt}
          <option value={opt.value}>{opt.label}</option>
        {/each}
      </select>

      <div class="search-wrap">
        <span class="search-icon" aria-hidden="true"><Icon name="search" size={15} /></span>
        <input
          type="search"
          class="search-input"
          placeholder="搜索课程名称或简介…"
          bind:value={search}
        />
      </div>
    </div>
  </div>

  {/if}
  <!-- 课程卡片网格 -->
  {#if loading}
    <div class="empty-box tile-card">正在加载课程…</div>
  {:else if loadError && spaces.length === 0}
    <div class="spaces-error tile-card" role="alert">
      <p>课程加载失败：{loadError}</p>
      <button type="button" class="btn btn-sm" onclick={retryLoad}>重试</button>
    </div>
  {:else if filteredSpaces.length === 0}
    <div class="empty-box tile-card">
      {#if spaces.length === 0}
        <StudyArt kind="course" />
        <p class="empty-title">添加第一门课</p>
        <p class="empty-sub">只需填写课程名，考试日期和学习目标可以稍后补充。</p>
        <div class="empty-actions">
          <button type="button" class="btn btn-primary" onclick={openCreateModal}>
            <Icon name="plus" size={16} />
            新建课程
          </button>
        </div>
      {:else}
        <p class="empty-title">当前筛选条件下没有课程</p>
        <div class="empty-actions">
          <button
            type="button"
            class="btn btn-sm"
            onclick={() => {
              activeTab = 'active';
              categoryFilter = 'all';
              search = '';
            }}
          ><Icon name="rotate" size={16} />
            重置筛选
          </button>
        </div>
      {/if}
    </div>
  {:else}
    <div class="spaces-grid" data-tour="spaces-grid">
      {#each filteredSpaces as sp (sp.id)}
        {@const st = statsMap[sp.id]}
        {@const daysLeft = examDaysDelta(sp.examDate)}
        {@const courseEmpty = isCourseEmpty(st)}
        {@const summary = courseEmpty ? null : courseSummary(sp, st)}
        {@const busy = busyIds.has(sp.id)}
        <SpotlightCard label={sp.name} class="space-spotlight">
        <article class="space-card tile-card" class:is-archived={sp.status === 'archived'}>
          <div class="card-accent cat-{sp.category}" aria-hidden="true"></div>

          <div class="card-head">
            <span class="cat-badge">{categoryLabel(sp.category)}</span>

            <div class="card-head-right">
              {#if sp.status === 'archived'}
                <span class="archived-badge">已归档</span>
              {/if}
              <button
                type="button"
                class="star-btn"
                class:is-fav={sp.isFavorite}
                disabled={busy}
                aria-label={sp.isFavorite ? '取消星标' : '设为星标'}
                title={sp.isFavorite ? '取消星标' : '设为星标'}
                onclick={() => handleToggleFavorite(sp)}
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill={sp.isFavorite ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
                </svg>
              </button>
            </div>
          </div>

          <button
            type="button"
            class="space-title-btn"
            onclick={() => onOpenSpace(sp.id)}
          >
            {sp.name}
          </button>

          {#if sp.description}<p class="space-desc">{sp.description}</p>{/if}

          <!-- 考试倒计时与目标分 -->
          <div class="goal-pills">
            {#if daysLeft !== null}
              {#if daysLeft >= 0}
                <button
                  type="button"
                  class="goal-pill is-sprint"
                  class:is-urgent={daysLeft <= 14}
                  title="查看课程考试"
                  onclick={() => onOpenSpace(sp.id, 'exams')}
                >
                  <Icon name="calendar" size={12} />
                  {#if daysLeft > 0}
                    距考试 {daysLeft} 天
                  {:else}
                    今天考试
                  {/if}
                </button>
              {:else}
                <span class="goal-pill is-past">
                  <Icon name="calendar" size={12} />
                  考试已过 {Math.abs(daysLeft)} 天
                </span>
              {/if}
            {/if}
            {#if sp.targetScore != null}
              <span class="goal-pill is-score">
                <Icon name="award" size={12} />
                目标 {sp.targetScore} 分
              </span>
            {/if}
            {#if !courseEmpty}
              <span class="updated-pill">更新于 {formatRelativeTime(sp.updatedAt)}</span>
            {/if}
          </div>

          {#if courseEmpty}
            <div class="card-start" aria-label="开始这门课">
              <button type="button" class="btn btn-sm" onclick={() => onOpenSpace(sp.id, 'lessons')}>
                <Icon name="lesson" size={15} />开始第一讲
              </button>
              <button type="button" class="btn btn-sm btn-ghost" onclick={() => onOpenSpace(sp.id, 'materials')}>
                <Icon name="upload" size={15} />加第一份资料
              </button>
            </div>
          {:else if summary}
            <button type="button" class="card-summary" onclick={summary.open}>
              <span class="card-summary-text">{summary.text}</span>
              <span class="card-summary-go">{summary.hint}</span>
            </button>
          {/if}

          <!-- 卡片底栏操作 -->
          {#if confirmingDeleteId === sp.id}
            <div class="delete-confirm-box">
              <label class="checkbox-label">
                <input type="checkbox" bind:checked={detachOnDelete} />
                <span>同时将关联材料移出到通用书架（保留材料）</span>
              </label>
              <div class="delete-confirm-btns">
                <button
                  type="button"
                  class="btn btn-danger btn-sm"
                  disabled={busy}
                  onclick={() => handleDeleteSpace(sp)}
                ><Icon name="trash" size={16} />
                  确认移入回收站
                </button>
                <button
                  type="button"
                  class="btn btn-ghost btn-sm"
                  onclick={() => (confirmingDeleteId = null)}
                >
                  取消
                </button>
              </div>
            </div>
          {:else}
            <div class="card-foot">
              <button
                type="button"
                class="btn btn-primary btn-sm enter-btn"
                onclick={() => onOpenSpace(sp.id)}
              >
                <Icon name="lesson" size={16} />进入课程
              </button>
              <div class="card-foot-icons">
                <button
                  type="button"
                  class="btn btn-ghost btn-sm"
                  disabled={busy}
                  onclick={() => openEditModal(sp)}
                >
                  编辑
                </button>
                <button
                  type="button"
                  class="btn btn-ghost btn-sm"
                  disabled={busy}
                  onclick={() => handleArchiveOrRestore(sp)}
                >
                  {sp.status === 'archived' ? '恢复' : '归档'}
                </button>
                <button
                  type="button"
                  class="icon-btn"
                  disabled={busy}
                  aria-label="删除课程"
                  title="移入回收站"
                  onclick={() => {
                    detachOnDelete = true;
                    confirmingDeleteId = sp.id;
                  }}
                >
                  <Icon name="trash" size={15} />
                </button>
              </div>
            </div>
          {/if}
        </article>
        </SpotlightCard>
      {/each}
    </div>
  {/if}
</div>

<!-- 新建 / 编辑课程弹窗 -->
{#if showModal}
  <div class="modal-backdrop">
    <button
      type="button"
      class="backdrop-hit"
      aria-label="关闭弹窗"
      onclick={() => (showModal = false)}
    ></button>
    <div
      class="modal-panel tile-card" use:atlasDialog={() => { if (!saving) showModal = false; }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="space-modal-title"
    >
      <div class="modal-head">
        <h2 id="space-modal-title">{editingSpace ? '编辑课程' : '新建课程'}</h2>
        <button type="button" class="icon-btn" aria-label="关闭" onclick={() => (showModal = false)}>
          <Icon name="close" size={17} />
        </button>
      </div>

      {#if formError}
        <div class="alert alert-error" role="alert">{formError}</div>
      {/if}

      <form class="modal-form" onsubmit={handleSaveModal}>
        <div class="form-field">
          <label for="sp-name">课程名称 *</label>
          <input
            id="sp-name"
            type="text"
            class="field-input"
            placeholder="例如：线性代数 / 雅思学术阅读 / 计算机网络"
            bind:value={formName}
            required
          />
        </div>

        <div class="form-row-2">
          <div class="form-field">
            <label for="sp-cat">课程门类</label>
            <select id="sp-cat" class="field-select" bind:value={formCategory}>
              {#each CATEGORY_OPTIONS as opt}
                <option value={opt.value}>{opt.label}</option>
              {/each}
            </select>
          </div>

          <div class="form-field">
            <label for="sp-score">目标分数（可选）</label>
            <input
              id="sp-score"
              type="number"
              class="field-input"
              min="0"
              step="0.5"
              placeholder="例如：90"
              bind:value={formTargetScore}
            />
          </div>
        </div>

        <div class="form-field">
          {#if editingSpace}
            <button type="button" class="btn btn-sm" onclick={() => editingSpace && onOpenSpace(editingSpace.id, 'exams')}><Icon name="exam" size={16} />设置考试</button>
          {:else}
            <p>创建后直接进入课程，点击页首的「添加考试」即可设置日期。</p>
          {/if}
        </div>

        <div class="form-field">
          <label for="sp-desc">课程简介与学习目标（可选）</label>
          <textarea
            id="sp-desc"
            class="field-textarea"
            rows="3"
            placeholder="记录参考书目、考核范围或阶段冲刺目标…"
            bind:value={formDescription}
          ></textarea>
        </div>

        <label class="checkbox-label">
          <input type="checkbox" bind:checked={formFavorite} />
          <span>设为星标（置顶显示）</span>
        </label>

        <div class="modal-foot">
          <button type="button" class="btn btn-sm" onclick={() => (showModal = false)}>取消</button>
          <button type="submit" class="btn btn-primary btn-sm" disabled={saving}><Icon name="check" size={16} />
            {saving ? '保存中…' : editingSpace ? '保存修改' : '创建课程'}
          </button>
        </div>
      </form>
    </div>
  </div>
{/if}

<style>
  .due-link { display:flex; align-items:center; gap:10px; width:100%; padding:12px 16px; margin-bottom:16px;
    border-radius:var(--radius-card); background:var(--mat-well); color:var(--ink); font-size:14px; }
  .due-link strong { margin-left:auto; color:var(--green-700); }
  .due-link:hover { background:var(--green-wash); }
  .page {
    max-width: var(--content-max);
    width: 100%;
    margin: 0 auto;
    padding: var(--page-top-pad, 24px) var(--page-gutter, 48px) 80px;
    display: flex;
    flex-direction: column;
    gap: 18px;
  }

  .page-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
  }

  .page-sub {
    margin: 6px 0 0;
    font-size: 14px;
    color: var(--ink-2);
    max-width: 640px;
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

  .controls-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }





  .tab-count {
    font-size: 11.5px;
    padding: 1px 6px;
    border-radius: 99px;
    background: var(--paper-2);
    color: var(--ink-2);
  }

  .tab-pill.is-active .tab-count {
    background: var(--card);
    color: var(--green-800);
  }

  .filter-right {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .cat-select {
    width: auto;
    min-width: 112px;
    padding: 6px 10px;
    font-size: 13px;
  }

  .search-wrap {
    position: relative;
    min-width: 210px;
  }

  .search-icon {
    position: absolute;
    left: 11px;
    top: 50%;
    transform: translateY(-50%);
    color: var(--ink-3);
    display: inline-flex;
    pointer-events: none;
  }

  .search-input {
    width: 100%;
    padding: 7px 12px 7px 34px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--card);
    font-size: 13px;
    color: var(--ink);
  }

  .spaces-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
    gap: 16px;
  }

  .space-card {
    position: relative;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding-top: 20px;
    transition: border-color var(--duration-fast) ease, transform var(--duration-fast) ease;
  }
  :global(.space-spotlight) { border-radius: var(--radius-card, 16px); display: flex; }
  :global(.space-spotlight > .motion-spotlight-content) { display: flex; width: 100%; }
  :global(.space-spotlight) .space-card { flex: 1; }

  .space-card:hover {
    border-color: var(--rule-strong);
  }

  .space-card.is-archived {
    opacity: 0.8;
  }

  .card-accent {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 4px;
    background: var(--green-500);
  }

  .card-accent.cat-math {
    background: var(--cv3);
  }

  .card-accent.cat-science {
    background: var(--cv1);
  }

  .card-accent.cat-language {
    background: var(--brass);
  }

  .card-accent.cat-programming {
    background: var(--cv4);
  }

  .card-accent.cat-custom {
    background: var(--cv2);
  }

  .card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .cat-badge {
    padding: 2px 9px;
    border-radius: 99px;
    font-size: 11.5px;
    font-weight: 600;
    background: var(--green-wash);
    color: var(--green-800);
  }

  .card-head-right {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .archived-badge {
    padding: 2px 8px;
    border-radius: 99px;
    font-size: 11px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    color: var(--ink-3);
  }

  .star-btn {
    width: 30px;
    height: 30px;
    border-radius: 8px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--ink-3);
  }

  .star-btn:hover {
    background: var(--brass-wash);
    color: var(--brass);
  }

  .star-btn.is-fav {
    color: var(--brass);
  }

  .space-title-btn {
    text-align: left;
    font-family: var(--font-display);
    font-size: 19px;
    font-weight: 600;
    color: var(--ink);
    line-height: 1.3;
    word-break: break-word;
  }

  .space-title-btn:hover {
    color: var(--green-700);
  }

  .space-desc {
    margin: 0;
    font-size: 13px;
    color: var(--ink-2);
    line-height: 1.5;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    min-height: 39px;
  }

  .goal-pills {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .goal-pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 9px;
    border-radius: 99px;
    font-size: 11.5px;
    font-weight: 600;
    background: var(--paper-2);
    color: var(--ink-2);
    border: 0;
    font-family: inherit;
  }

  button.goal-pill {
    cursor: pointer;
  }

  button.goal-pill:hover {
    color: var(--ink);
    background: var(--surface-hover);
  }

  .goal-pill.is-urgent {
    background: var(--brass-wash);
    color: var(--brass-ink);
  }

  .goal-pill.is-past {
    background: var(--danger-wash);
    color: var(--danger);
  }

  .goal-pill.is-score {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .updated-pill {
    font-size: 11.5px;
    color: var(--ink-3);
    margin-left: auto;
  }

  .spaces-error {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    padding: 16px 20px;
  }

  .spaces-error p {
    margin: 0;
    color: var(--ink-2);
  }

  .card-start {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .card-summary {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    width: 100%;
    padding: 9px 12px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--paper);
    font: inherit;
    font-size: 12.5px;
    color: var(--ink-2);
    text-align: left;
    cursor: pointer;
    transition:
      border-color var(--duration-fast) ease,
      color var(--duration-fast) ease;
  }

  .card-summary:hover {
    border-color: var(--rule-strong);
    color: var(--ink);
  }

  .card-summary-text {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .card-summary-go {
    flex: none;
    font-size: 12px;
    font-weight: 600;
    color: var(--green-700);
    white-space: nowrap;
  }

  .card-foot {
    margin-top: auto;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    padding-top: 8px;
    border-top: 1px solid var(--rule);
  }

  .card-foot-icons {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .delete-confirm-box {
    margin-top: auto;
    padding: 10px;
    border-radius: 10px;
    background: var(--danger-wash);
    border: 1px solid color-mix(in srgb, var(--danger) 30%, transparent);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .delete-confirm-btns {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
  }

  .empty-box {
    text-align: center;
    padding: 44px 20px;
    color: var(--ink-2);
  }

  .empty-title {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
    color: var(--ink);
  }

  .empty-sub {
    margin: 6px auto 0;
    max-width: 460px;
    font-size: 13.5px;
    color: var(--ink-3);
  }

  .empty-actions {
    margin-top: 16px;
    display: flex;
    justify-content: center;
  }

  /* Modal */
  .modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 60;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px;
  }

  .backdrop-hit {
    position: absolute;
    inset: 0;
    background: var(--backdrop);
  }

  .modal-panel {
    position: relative;
    z-index: 1;
    width: 100%;
    max-width: 520px;
    max-height: min(88vh, 680px);
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 14px;
    box-shadow: var(--shadow-card);
  }

  .modal-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .modal-head h2 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 20px;
    color: var(--ink);
  }

  .modal-form {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .form-row-2 {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }

  .form-field {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .form-field label {
    font-size: 12.5px;
    font-weight: 500;
    color: var(--ink-2);
  }

  .checkbox-label {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-size: 13px;
    color: var(--ink);
    cursor: pointer;
  }

  .modal-foot {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    padding-top: 10px;
    border-top: 1px solid var(--rule);
  }

  @media (max-width: 720px) {
    .page {
      padding: var(--page-top-pad, 16px) 14px 84px;
    }

    .spaces-grid {
      grid-template-columns: 1fr;
    }

    .form-row-2 {
      grid-template-columns: 1fr;
    }
  }
</style>
