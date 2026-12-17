<script lang="ts">
  import {
    aiConfigured,
    analyzeSpaceMemories,
    confirmMemory,
    createMemory,
    deleteMemory,
    detectMemoryConflicts,
    isMemoryLocked,
    listMemories,
    onMemoryChanged,
    rejectMemory,
    toggleMemoryLock,
    updateMemory,
    type LongTermMemory,
    type MemoryCategory,
    type MemoryConflictDetail,
    type MemoryStatus
  } from '../../lib';
  import { formatRelativeTime } from '../format';
  import Icon from '../Icon.svelte';

  interface Props {
    spaceId: string;
    onChanged?: () => void;
  }

  let { spaceId, onChanged }: Props = $props();

  const CATEGORY_OPTIONS: Array<{ value: MemoryCategory; label: string }> = [
    { value: 'preference', label: '学习偏好' },
    { value: 'confusion', label: '易混概念' },
    { value: 'terminology', label: '专业术语' },
    { value: 'habit', label: '学习习惯' },
    { value: 'goal', label: '学习目标' }
  ];

  const SOURCE_LABELS: Record<LongTermMemory['sourceType'], string> = {
    manual: '手动录入',
    chat: '对话提炼',
    exam: '测验归纳',
    reading: '阅读沉淀',
    ai: 'AI 分析'
  };

  let allMemories = $state<LongTermMemory[]>([]);
  let conflicts = $state<MemoryConflictDetail[]>([]);
  let dismissedConflictIds = $state<Set<string>>(new Set());
  let loading = $state(true);

  let activeStatus = $state<MemoryStatus>('candidate');
  let categoryFilter = $state<MemoryCategory | 'all'>('all');
  let search = $state('');

  // Extract from chat
  let analyzing = $state(false);
  let analyzeBanner = $state<{ ok: boolean; text: string } | null>(null);
  let noticeMsg = $state('');
  let errorMsg = $state('');

  // Manual create form
  let showCreateForm = $state(false);
  let newCategory = $state<MemoryCategory>('preference');
  let newContent = $state('');
  let newEvidence = $state('');
  let newTags = $state('');
  let newStatus = $state<'confirmed' | 'candidate'>('confirmed');
  let newLocked = $state(false);
  let creating = $state(false);

  // Per-item busy & delete confirm
  let busyIds = $state<Set<string>>(new Set());
  let confirmingDeleteId = $state<string | null>(null);

  // W4: in-place correction
  let editingId = $state<string | null>(null);
  let editText = $state('');
  let editCategory = $state<MemoryCategory>('preference');

  let loadSeq = 0;

  let memoryMap = $derived(new Map(allMemories.map((m) => [m.id, m])));
  let hasAi = $derived(aiConfigured());

  async function refresh() {
    const seq = ++loadSeq;
    try {
      const [list, detected] = await Promise.all([
        listMemories(spaceId),
        detectMemoryConflicts(spaceId)
      ]);
      if (seq !== loadSeq) return;
      allMemories = list;
      conflicts = detected;
    } catch (err) {
      if (seq === loadSeq) {
        errorMsg = err instanceof Error ? err.message : '加载长期记忆失败';
      }
    } finally {
      if (seq === loadSeq) loading = false;
    }
  }

  $effect(() => {
    const currentSpace = spaceId;
    if (!currentSpace) return;
    loading = true;
    dismissedConflictIds = new Set();
    void refresh();
    const unsub = onMemoryChanged(() => {
      void refresh();
    });
    return unsub;
  });

  let statusCounts = $derived.by(() => {
    let candidate = 0;
    let confirmed = 0;
    let rejected = 0;
    for (const m of allMemories) {
      if (m.status === 'candidate') candidate++;
      else if (m.status === 'confirmed') confirmed++;
      else if (m.status === 'rejected') rejected++;
    }
    return { candidate, confirmed, rejected };
  });

  let visibleConflicts = $derived(
    conflicts.filter((c) => !dismissedConflictIds.has(c.id))
  );

  let filteredMemories = $derived.by(() => {
    const q = search.trim().toLowerCase();
    return allMemories.filter((m) => {
      if (m.status !== activeStatus) return false;
      if (categoryFilter !== 'all' && m.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        m.content.toLowerCase().includes(q) ||
        (m.evidence?.toLowerCase().includes(q) ?? false) ||
        (m.tags?.some((t) => t.toLowerCase().includes(q)) ?? false)
      );
    });
  });

  function categoryLabel(cat: MemoryCategory): string {
    return CATEGORY_OPTIONS.find((c) => c.value === cat)?.label ?? cat;
  }

  function setBusy(id: string, busy: boolean) {
    const next = new Set(busyIds);
    if (busy) next.add(id);
    else next.delete(id);
    busyIds = next;
  }

  async function handleAnalyzeChats() {
    if (analyzing) return;
    analyzing = true;
    errorMsg = '';
    noticeMsg = '';
    analyzeBanner = null;
    try {
      const res = await analyzeSpaceMemories(spaceId);
      analyzeBanner = { ok: res.ok, text: res.message };
      if (res.created.length > 0) {
        activeStatus = 'candidate';
      }
      await refresh();
      onChanged?.();
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : '提炼候选记忆失败';
    } finally {
      analyzing = false;
    }
  }

  async function handleCreateMemory(e: SubmitEvent) {
    e.preventDefault();
    if (creating) return;
    const content = newContent.trim();
    if (!content) {
      errorMsg = '请输入记忆内容';
      return;
    }
    creating = true;
    errorMsg = '';
    noticeMsg = '';
    try {
      const tags = newTags
        .split(/[,，、\s]+/)
        .map((t) => t.trim())
        .filter(Boolean);
      await createMemory({
        spaceId,
        category: newCategory,
        content,
        evidence: newEvidence.trim() || undefined,
        status: newStatus,
        tags,
        locked: newLocked,
        sourceType: 'manual'
      });
      newContent = '';
      newEvidence = '';
      newTags = '';
      newLocked = false;
      showCreateForm = false;
      activeStatus = newStatus;
      noticeMsg = '已保存新的长期记忆。';
      await refresh();
      onChanged?.();
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : '添加记忆失败';
    } finally {
      creating = false;
    }
  }

  function startEdit(m: LongTermMemory) {
    editingId = m.id;
    editText = m.content;
    editCategory = m.category;
    confirmingDeleteId = null;
  }

  async function saveEdit(m: LongTermMemory) {
    setBusy(m.id, true);
    errorMsg = '';
    try {
      await updateMemory(m.id, { content: editText, category: editCategory });
      editingId = null;
      noticeMsg = '已更新这条记忆。';
      await refresh();
      onChanged?.();
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : '保存失败';
    } finally {
      setBusy(m.id, false);
    }
  }

  async function handleConfirm(m: LongTermMemory) {
    setBusy(m.id, true);
    errorMsg = '';
    try {
      await confirmMemory(m.id);
      noticeMsg = '已确认该条长期记忆，将在本课程 AI 伴读与规划中生效。';
      await refresh();
      onChanged?.();
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : '确认失败';
    } finally {
      setBusy(m.id, false);
    }
  }

  async function handleReject(m: LongTermMemory) {
    if (isMemoryLocked(m)) {
      errorMsg = '该记忆已锁定防漂移，请先解锁后再驳回。';
      return;
    }
    setBusy(m.id, true);
    errorMsg = '';
    try {
      await rejectMemory(m.id);
      noticeMsg = '已将该条记忆移入「已驳回」。';
      await refresh();
      onChanged?.();
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : '驳回失败';
    } finally {
      setBusy(m.id, false);
    }
  }

  async function handleToggleLock(m: LongTermMemory) {
    const nextLocked = !isMemoryLocked(m);
    setBusy(m.id, true);
    errorMsg = '';
    try {
      await toggleMemoryLock(m.id, nextLocked);
      noticeMsg = nextLocked
        ? '已开启「锁定防漂移」：该记忆将被置顶保护且禁止直接驳回或删除。'
        : '已解除锁定，现在可以驳回或删除该条记忆。';
      await refresh();
      onChanged?.();
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : '切换锁定状态失败';
    } finally {
      setBusy(m.id, false);
    }
  }

  async function handleDelete(m: LongTermMemory) {
    if (isMemoryLocked(m)) {
      errorMsg = '该记忆已锁定防漂移，请先解锁后再删除。';
      return;
    }
    setBusy(m.id, true);
    errorMsg = '';
    try {
      await deleteMemory(m.id);
      confirmingDeleteId = null;
      noticeMsg = '已将该记忆移入回收站。';
      await refresh();
      onChanged?.();
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : '删除记忆失败';
    } finally {
      setBusy(m.id, false);
    }
  }

  async function handleResolveConflictKeep(
    conflict: MemoryConflictDetail,
    keepWhich: 'existing' | 'candidate' | 'both'
  ) {
    errorMsg = '';
    if (keepWhich === 'both') {
      const next = new Set(dismissedConflictIds);
      next.add(conflict.id);
      dismissedConflictIds = next;
      noticeMsg = '已保留两条记忆并忽略此条冲突提示。';
      return;
    }

    const keepId = keepWhich === 'existing' ? conflict.existingMemoryId : conflict.candidateMemoryId;
    const dropId = keepWhich === 'existing' ? conflict.candidateMemoryId : conflict.existingMemoryId;

    if (!dropId) return;
    const dropMem = memoryMap.get(dropId);
    if (dropMem && isMemoryLocked(dropMem)) {
      errorMsg = '待驳回的那条记忆处于锁定状态，请先解锁后再处理冲突。';
      return;
    }

    try {
      if (keepId) {
        const keepMem = memoryMap.get(keepId);
        if (keepMem && keepMem.status === 'candidate') {
          await confirmMemory(keepId);
        }
      }
      await rejectMemory(dropId);
      noticeMsg = '冲突已解决：已保留选定记忆并驳回冲突项。';
      await refresh();
      onChanged?.();
    } catch (err) {
      errorMsg = err instanceof Error ? err.message : '处理冲突失败';
    }
  }
</script>

<div class="memory-tab">
  <!-- 顶部提炼与新增横幅 -->
  <section class="memory-hero tile-card" aria-label="长期记忆管理控制台">
    <div class="hero-top">
      <div>
        <h2 class="section-title">跨会话长期记忆沉淀</h2>
        <p class="section-desc">
          沉淀本课程的学习偏好、易混概念、专业术语与目标。已确认记忆会自动注入伴读问答、学习规划与考试冲刺。
        </p>
      </div>

      <div class="hero-actions">
        <button
          type="button"
          class="btn btn-accent btn-sm"
          disabled={analyzing}
          onclick={handleAnalyzeChats}
        >
          <Icon name="sparkles" size={15} />
          {analyzing ? '提炼分析中…' : '从本课程对话提炼候选记忆'}
        </button>

        <button
          type="button"
          class="btn btn-primary btn-sm"
          onclick={() => (showCreateForm = !showCreateForm)}
        >
          <Icon name={showCreateForm ? 'minus' : 'plus'} size={15} />
          {showCreateForm ? '收起添加表单' : '手动添加记忆'}
        </button>
      </div>
    </div>

    <div class="hero-footnote">
      <span class="ai-status" class:is-ready={hasAi}>
        {hasAi ? 'AI 记忆提炼已就绪' : '还没配好 AI。可以用账号登录，也可以自己填 API Key；仍可手动录入与冲突检测'}
      </span>
      <span class="counts-inline">
        待确认 <strong>{statusCounts.candidate}</strong> · 已确认 <strong>{statusCounts.confirmed}</strong> · 已驳回 <strong>{statusCounts.rejected}</strong>
      </span>
    </div>
  </section>

  {#if analyzeBanner}
    <div class="alert" class:alert-success={analyzeBanner.ok} role="status">
      <span>{analyzeBanner.text}</span>
      <button type="button" class="dismiss-btn" aria-label="关闭提示" onclick={() => (analyzeBanner = null)}>
        <Icon name="close" size={14} />
      </button>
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

  <!-- 手动添加记忆表单 -->
  {#if showCreateForm}
    <form class="create-card tile-card" onsubmit={handleCreateMemory}>
      <h3 class="card-subtitle">手动添加长期记忆</h3>
      <div class="form-grid">
        <div class="form-field">
          <label for="mem-cat">记忆分类</label>
          <select id="mem-cat" class="field-select" bind:value={newCategory}>
            {#each CATEGORY_OPTIONS as opt}
              <option value={opt.value}>{opt.label}</option>
            {/each}
          </select>
        </div>

        <div class="form-field">
          <label for="mem-status">初始状态</label>
          <select id="mem-status" class="field-select" bind:value={newStatus}>
            <option value="confirmed">直接确认生效</option>
            <option value="candidate">先放入待确认候选</option>
          </select>
        </div>

        <div class="form-field">
          <label for="mem-tags">标签（逗号或空格分隔）</label>
          <input
            id="mem-tags"
            type="text"
            class="field-input"
            placeholder="例如：微积分, 推导"
            bind:value={newTags}
          />
        </div>

        <div class="form-field is-wide">
          <label for="mem-content">记忆内容 *</label>
          <textarea
            id="mem-content"
            class="field-textarea"
            rows="2"
            placeholder="例如：讲解概率分布时，优先用直觉案例再给严格公式推导"
            bind:value={newContent}
            required
          ></textarea>
        </div>

        <div class="form-field is-wide">
          <label for="mem-evidence">依据或备注（可选）</label>
          <input
            id="mem-evidence"
            type="text"
            class="field-input"
            placeholder="记录形成该记忆的背景或对话摘录…"
            bind:value={newEvidence}
          />
        </div>

        <div class="form-field is-wide">
          <label class="checkbox-label">
            <input type="checkbox" bind:checked={newLocked} />
            <span>锁定防漂移（保护该条核心记忆不被误驳回或删除）</span>
          </label>
        </div>
      </div>

      <div class="form-actions">
        <button type="button" class="btn btn-sm" onclick={() => (showCreateForm = false)}>取消</button>
        <button type="submit" class="btn btn-primary btn-sm" disabled={creating}><Icon name="check" size={16} />
          {creating ? '保存中…' : '保存记忆'}
        </button>
      </div>
    </form>
  {/if}

  <!-- 冲突检测告警卡片 -->
  {#if visibleConflicts.length > 0}
    <section class="conflicts-section" aria-label="记忆冲突检测告警">
      <div class="conflicts-head">
        <h3 class="card-subtitle">检测到 {visibleConflicts.length} 处潜在记忆冲突或重复</h3>
      </div>

      <div class="conflict-list">
        {#each visibleConflicts as conflict (conflict.id)}
          {@const existingMem = memoryMap.get(conflict.existingMemoryId)}
          {@const candidateMem = conflict.candidateMemoryId ? memoryMap.get(conflict.candidateMemoryId) : undefined}
          {@const existingLocked = existingMem ? isMemoryLocked(existingMem) : false}
          {@const candidateLocked = candidateMem ? isMemoryLocked(candidateMem) : false}
          <article class="conflict-card tile-card">
            <div class="conflict-top">
              <span class="conflict-badge is-{conflict.conflictKind}">
                {conflict.conflictKind === 'contradiction' ? '语义冲突' : '高度重复'}
              </span>
              <span class="conflict-sim">相似度 {Math.round(conflict.similarity * 100)}%</span>
              <span class="conflict-reason">{conflict.reason}</span>
            </div>

            <div class="conflict-compare">
              <div class="compare-side">
                <div class="compare-label">
                  <span>记忆 A（{existingMem?.status === 'confirmed' ? '已确认' : '候选'}）</span>
                  {#if existingLocked}
                    <span class="lock-pill">已锁定</span>
                  {/if}
                </div>
                <p>{conflict.existingContent}</p>
              </div>
              <div class="compare-side">
                <div class="compare-label">
                  <span>记忆 B（{candidateMem?.status === 'confirmed' ? '已确认' : '候选'}）</span>
                  {#if candidateLocked}
                    <span class="lock-pill">已锁定</span>
                  {/if}
                </div>
                <p>{conflict.candidateContent}</p>
              </div>
            </div>

            <div class="conflict-actions">
              <button
                type="button"
                class="btn btn-sm"
                disabled={candidateLocked}
                title={candidateLocked ? '记忆 B 已锁定，请先解锁后再驳回' : '保留记忆 A 并驳回记忆 B'}
                onclick={() => handleResolveConflictKeep(conflict, 'existing')}
              ><Icon name="check" size={16} />
                保留 A（驳回 B）
              </button>
              <button
                type="button"
                class="btn btn-sm"
                disabled={existingLocked}
                title={existingLocked ? '记忆 A 已锁定，请先解锁后再驳回' : '保留记忆 B 并驳回记忆 A'}
                onclick={() => handleResolveConflictKeep(conflict, 'candidate')}
              ><Icon name="check" size={16} />
                保留 B（驳回 A）
              </button>
              <button
                type="button"
                class="btn btn-ghost btn-sm"
                onclick={() => handleResolveConflictKeep(conflict, 'both')}
              ><Icon name="check" size={16} />
                两条均保留
              </button>
            </div>
          </article>
        {/each}
      </div>
    </section>
  {/if}

  <!-- 三态 Tab 与筛选 -->
  <div class="toolbar">
    <div class="status-tabs" role="tablist" aria-label="记忆状态筛选">
      <button
        type="button"
        role="tab"
        aria-selected={activeStatus === 'candidate'}
        class="status-tab"
        class:is-active={activeStatus === 'candidate'}
        onclick={() => (activeStatus = 'candidate')}
      >
        待确认候选 ({statusCounts.candidate})
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={activeStatus === 'confirmed'}
        class="status-tab"
        class:is-active={activeStatus === 'confirmed'}
        onclick={() => (activeStatus = 'confirmed')}
      >
        已确认记忆 ({statusCounts.confirmed})
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={activeStatus === 'rejected'}
        class="status-tab"
        class:is-active={activeStatus === 'rejected'}
        onclick={() => (activeStatus = 'rejected')}
      >
        已驳回 ({statusCounts.rejected})
      </button>
    </div>

    <div class="filter-right">
      <select class="field-select mini-select" aria-label="按分类筛选" bind:value={categoryFilter}>
        <option value="all">全部分类</option>
        {#each CATEGORY_OPTIONS as opt}
          <option value={opt.value}>{opt.label}</option>
        {/each}
      </select>

      <div class="search-wrap">
        <span class="search-icon" aria-hidden="true"><Icon name="search" size={14} /></span>
        <input
          type="search"
          class="search-input"
          placeholder="搜索记忆内容或标签…"
          bind:value={search}
        />
      </div>
    </div>
  </div>

  <!-- 记忆列表 -->
  {#if loading}
    <div class="empty-box">正在加载长期记忆…</div>
  {:else if filteredMemories.length === 0}
    <div class="empty-box tile-card">
      <p class="empty-title">
        {#if activeStatus === 'candidate'}
          暂无待确认的候选记忆
        {:else if activeStatus === 'confirmed'}
          还没有已确认的课程长期记忆
        {:else}
          暂无已驳回的记忆
        {/if}
      </p>
      <p class="empty-sub">
        {#if activeStatus === 'candidate'}
          点击上方「从本课程对话提炼候选记忆」，或手动添加你的学习偏好与易混概念。
        {:else if activeStatus === 'confirmed'}
          确认候选记忆或手动录入后，系统会在本课程的 AI 讲解和规划中持续参考这些画像。
        {:else}
          被驳回的候选或冲突记忆会暂存于此，必要时可以重新确认启用。
        {/if}
      </p>
    </div>
  {:else}
    <ul class="memory-list">
      {#each filteredMemories as m (m.id)}
        {@const locked = isMemoryLocked(m)}
        {@const busy = busyIds.has(m.id)}
        {@const displayTags = (m.tags ?? []).filter((t) => t !== 'locked')}
        <li class="memory-card tile-card" class:is-locked={locked}>
          <div class="memory-main">
            <div class="memory-badges">
              <span class="cat-badge">{categoryLabel(m.category)}</span>
              <span class="meta-pill">{SOURCE_LABELS[m.sourceType] ?? m.sourceType}</span>
              <span class="meta-pill">置信度 {Math.round(m.confidence * 100)}%</span>
              {#if locked}
                <span class="lock-pill">
                  <Icon name="pin" size={11} />
                  已锁定防漂移
                </span>
              {/if}
            </div>

            {#if editingId === m.id}
              <div class="memory-edit">
                <textarea class="v-input" rows="3" aria-label="记忆内容" bind:value={editText}></textarea>
                <div class="memory-edit-row">
                  <select class="v-input" aria-label="记忆分类" bind:value={editCategory}>
                    {#each CATEGORY_OPTIONS as opt (opt.value)}<option value={opt.value}>{opt.label}</option>{/each}
                  </select>
                  <button type="button" class="btn btn-primary btn-sm" disabled={busy || !editText.trim()} onclick={() => saveEdit(m)}>保存</button>
                  <button type="button" class="btn btn-ghost btn-sm" onclick={() => (editingId = null)}>取消</button>
                </div>
              </div>
            {:else}
              <p class="memory-content">{m.content}</p>
            {/if}

            {#if m.evidence}
              <p class="memory-evidence">依据：{m.evidence}</p>
            {/if}

            <div class="memory-foot-meta">
              {#if displayTags.length > 0}
                <div class="tag-row">
                  {#each displayTags as tag (tag)}
                    <span class="tag-chip">#{tag}</span>
                  {/each}
                </div>
              {/if}
              <span class="time-text">更新于 {formatRelativeTime(m.updatedAt)}</span>
              {#if m.lastUsedAt}
                <span class="time-text">· 最近注入 {formatRelativeTime(m.lastUsedAt)}</span>
              {/if}
            </div>

            {#if locked}
              <p class="lock-hint">已锁定防漂移：驳回与删除按钮已禁用，如需修改请先点击「解除锁定」。</p>
            {/if}
          </div>

          <div class="memory-actions">
            {#if editingId !== m.id}
              <button type="button" class="btn btn-ghost btn-sm" disabled={busy} onclick={() => startEdit(m)}>编辑</button>
            {/if}
            {#if m.status !== 'confirmed'}
              <button
                type="button"
                class="btn btn-primary btn-sm"
                disabled={busy}
                onclick={() => handleConfirm(m)}
              >
                <Icon name="check" size={14} />
                {m.status === 'rejected' ? '重新确认' : '确认记忆'}
              </button>
            {/if}

            {#if m.status !== 'rejected'}
              <button
                type="button"
                class="btn btn-sm"
                class:is-lock-on={locked}
                disabled={busy}
                onclick={() => handleToggleLock(m)}
              >
                <Icon name="pin" size={14} />
                {locked ? '解除锁定' : '锁定防漂移'}
              </button>

              <button
                type="button"
                class="btn btn-ghost btn-sm"
                disabled={busy || locked}
                title={locked ? '已锁定防漂移，需先解锁后才能驳回' : '驳回该记忆'}
                onclick={() => handleReject(m)}
              >
                驳回
              </button>
            {/if}

            {#if confirmingDeleteId === m.id && !locked}
              <button
                type="button"
                class="btn btn-danger btn-sm"
                disabled={busy}
                onclick={() => handleDelete(m)}
              ><Icon name="trash" size={16} />
                确认删除
              </button>
              <button type="button" class="btn btn-ghost btn-sm" onclick={() => (confirmingDeleteId = null)}>
                取消
              </button>
            {:else}
              <button
                type="button"
                class="icon-btn"
                disabled={busy || locked}
                aria-label="删除记忆"
                title={locked ? '已锁定防漂移，需先解锁后才能删除' : '移入回收站'}
                onclick={() => (confirmingDeleteId = m.id)}
              >
                <Icon name="trash" size={15} />
              </button>
            {/if}
          </div>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .memory-tab {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .memory-hero {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .hero-top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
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
    margin: 5px 0 0;
    font-size: 13px;
    color: var(--ink-2);
  }

  .hero-actions {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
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

  .ai-status {
    padding: 2px 9px;
    border-radius: 99px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    color: var(--ink-3);
  }

  .ai-status.is-ready {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 30%, transparent);
    color: var(--green-800);
  }

  .counts-inline strong {
    color: var(--ink);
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

  .checkbox-label {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-size: 13px;
    color: var(--ink);
    cursor: pointer;
  }

  .form-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }

  /* Conflicts */
  .conflicts-section {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .conflict-list {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .conflict-card {
    border-color: color-mix(in srgb, var(--brass) 55%, var(--rule));
    background: color-mix(in srgb, var(--brass-wash) 45%, var(--card));
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .conflict-top {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    font-size: 12.5px;
  }

  .conflict-badge {
    padding: 2px 9px;
    border-radius: 99px;
    font-size: 11px;
    font-weight: 700;
  }

  .conflict-badge.is-contradiction {
    background: var(--danger-wash);
    color: var(--danger);
  }

  .conflict-badge.is-duplicate {
    background: var(--brass-soft);
    color: var(--brass-ink);
  }

  .conflict-sim {
    font-weight: 600;
    color: var(--ink);
  }

  .conflict-reason {
    color: var(--ink-2);
  }

  .conflict-compare {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }

  .compare-side {
    padding: 10px 12px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--card);
  }

  .compare-label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    font-size: 11.5px;
    font-weight: 600;
    color: var(--ink-3);
    margin-bottom: 4px;
  }

  .compare-side p {
    margin: 0;
    font-size: 13px;
    color: var(--ink);
    line-height: 1.5;
  }

  .conflict-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  /* Toolbar */
  .toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }

  .status-tabs {
    display: inline-flex;
    gap: 6px;
    flex-wrap: wrap;
  }

  .status-tab {
    padding: 6px 13px;
    border-radius: 99px;
    font-size: 13px;
    font-weight: 600;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink-2);
  }

  .status-tab.is-active {
    background: var(--green-wash);
    border-color: color-mix(in srgb, var(--green-700) 40%, transparent);
    color: var(--green-800);
  }

  .filter-right {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .mini-select {
    width: auto;
    min-width: 106px;
    padding: 5px 9px;
    font-size: 12.5px;
    border-radius: 8px;
  }

  .search-wrap {
    position: relative;
    min-width: 190px;
  }

  .search-icon {
    position: absolute;
    left: 10px;
    top: 50%;
    transform: translateY(-50%);
    color: var(--ink-3);
    display: inline-flex;
    pointer-events: none;
  }

  .search-input {
    width: 100%;
    padding: 6px 10px 6px 32px;
    border-radius: 9px;
    border: 1px solid var(--rule);
    background: var(--card);
    font-size: 13px;
    color: var(--ink);
  }

  /* Memory list */
  .memory-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .memory-card {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 14px;
    flex-wrap: wrap;
  }

  .memory-card.is-locked {
    border-color: color-mix(in srgb, var(--green-700) 42%, var(--rule));
  }

  .memory-main {
    flex: 1 1 360px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 7px;
  }

  .memory-badges {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .cat-badge {
    padding: 2px 9px;
    border-radius: 99px;
    font-size: 11px;
    font-weight: 600;
    background: var(--green-wash);
    color: var(--green-800);
  }

  .meta-pill {
    padding: 2px 8px;
    border-radius: 99px;
    font-size: 11px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    color: var(--ink-3);
  }

  .lock-pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 8px;
    border-radius: 99px;
    font-size: 11px;
    font-weight: 600;
    background: var(--brass-wash);
    color: var(--brass-ink);
  }

  .memory-edit {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .memory-edit-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }
  .memory-edit-row select {
    width: auto;
  }
  .memory-content {
    margin: 0;
    font-size: 14.5px;
    font-weight: 500;
    color: var(--ink);
    line-height: 1.55;
    word-break: break-word;
  }

  .memory-evidence {
    margin: 0;
    padding: 6px 10px;
    border-left: 2.5px solid var(--accent);
    background: var(--paper-2);
    border-radius: 0 7px 7px 0;
    font-size: 12.5px;
    color: var(--ink-2);
  }

  .memory-foot-meta {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    font-size: 12px;
    color: var(--ink-3);
  }

  .tag-row {
    display: inline-flex;
    gap: 5px;
    flex-wrap: wrap;
  }

  .tag-chip {
    padding: 1px 7px;
    border-radius: 6px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    font-size: 11px;
    color: var(--ink-2);
  }

  .lock-hint {
    margin: 0;
    font-size: 12px;
    color: var(--brass-ink);
  }

  .memory-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    flex-shrink: 0;
  }

  .is-lock-on {
    background: var(--brass-wash);
    border-color: var(--brass-soft);
    color: var(--brass-ink);
  }

  .empty-box {
    text-align: center;
    padding: 34px 20px;
    color: var(--ink-2);
  }

  .empty-title {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
    color: var(--ink);
  }

  .empty-sub {
    margin: 6px auto 0;
    max-width: 440px;
    font-size: 13px;
    color: var(--ink-3);
  }

  @media (max-width: 720px) {
    .form-grid,
    .conflict-compare {
      grid-template-columns: 1fr;
    }
  }
</style>
