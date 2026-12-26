<script lang="ts">
  import { tick } from 'svelte';
  import Icon from '../Icon.svelte';
  import TextShimmer from '../motion/TextShimmer.svelte';
  import MemoryConflictSection from './MemoryConflictSection.svelte';
  import MemoryDataPanel from './MemoryDataPanel.svelte';
  import MemoryItemRow from './MemoryItemRow.svelte';
  import MemoryProfileSection from './MemoryProfileSection.svelte';
  import MemoryToggle from './MemoryToggle.svelte';
  import {
    CATEGORIES,
    CATEGORY_LABELS,
    EMPTY_MEMORY_STATE,
    LOCKED_MEMORY_LABEL,
    PROFILE_SECTION_ORDER,
    batchSummaryText,
    cleanupConflictsForDeletedMemories,
    conflictStaleReason,
    downloadText as defaultDownload,
    findSensitiveMemoryField,
    isMemoryLockedLocal,
    matchesSpace,
    sensitiveMemoryMessage,
    type DownloadText,
    type MemoryCenterApi,
    type MemoryConflictResolution,
    type MemoryEditPatch,
    type MemoryTabKey
  } from './memoryView';
  import type {
    IceMemoryBatch,
    IceMemoryCandidate,
    IceMemoryConflict,
    IceMemoryState,
    LearnerMemoryProfile,
    LongTermMemory,
    MemoryCategory,
    MemoryConflictDetail,
    StudySpace
  } from '../../lib';

  interface Props {
    /** Injected core adapter. Pass `null`/omit to show the clear unavailable state. */
    api?: MemoryCenterApi | null;
    mode?: 'footprints' | 'space';
    spaceId?: string;
    focusId?: string;
    heading?: string | null;
    refreshKey?: number;
    onChanged?: () => void;
    download?: DownloadText;
    unavailableMessage?: string;
  }

  let {
    api = null,
    mode = 'footprints',
    spaceId,
    focusId,
    heading = '学习记忆',
    refreshKey = 0,
    onChanged,
    download = defaultDownload,
    unavailableMessage
  }: Props = $props();

  const TABS: Array<{ key: MemoryTabKey; label: string }> = [
    { key: 'confirmed', label: '已记住' },
    { key: 'candidate', label: '待确认' },
    { key: 'profile', label: '个人画像' }
  ];

  const FILTER_AUTO_SHOW_THRESHOLD = 6;

  let rawState = $state<IceMemoryState | null>(null);
  let spaces = $state<StudySpace[]>([]);
  let enabled = $state(true);
  let loading = $state(true);
  let loadError = $state('');
  let detectedConflicts = $state<MemoryConflictDetail[]>([]);
  let dismissedDetected = $state<string[]>([]);

  let tab = $state<MemoryTabKey>('confirmed');
  let scope = $state('all');
  let category = $state<MemoryCategory | 'all'>('all');
  let query = $state('');
  let filtersOpen = $state(false);
  let archivedOpen = $state(false);
  let organizeMenuOpen = $state(false);
  let manageOpen = $state(false);
  let menuCourseId = $state('');

  let notice = $state('');
  let error = $state('');
  let busy = $state<string | null>(null);
  let consolidating = $state(false);
  let extracting = $state(false);
  let extractingAll = $state(false);
  let organizing = $state(false);
  let lastBatch = $state<IceMemoryBatch | null>(null);
  let hasAi = $derived(api?.aiConfigured ? api.aiConfigured() : true);
  let profile = $state<LearnerMemoryProfile | null>(null);
  let profileLoading = $state(false);

  // Manual create form.
  let adding = $state(false);
  let newContent = $state('');
  let newCategory = $state<MemoryCategory>('preference');
  let newEvidence = $state('');
  let newTags = $state('');
  let newStatus = $state<'confirmed' | 'candidate'>('confirmed');
  let newLocked = $state(false);
  let newScope = $state('');

  // Per-item UI state.
  let editingId = $state<string | null>(null);
  let editText = $state('');
  let editCategory = $state<MemoryCategory>('preference');
  let editScope = $state('');
  let confirmingDeleteId = $state<string | null>(null);
  let mergingConflictId = $state<string | null>(null);
  let mergeText = $state('');

  let organizeWrapEl = $state<HTMLDivElement | null>(null);
  let focused = '';
  let loadSeq = 0;

  $effect(() => {
    if (mode === 'space' && spaceId) {
      scope = spaceId;
      newScope = spaceId;
    } else {
      scope = spaceId || 'all';
      newScope = spaceId || '';
    }
  });

  $effect(() => {
    if (spaces.length === 0) {
      menuCourseId = '';
      return;
    }
    if (!menuCourseId || !spaces.some((s) => s.id === menuCourseId)) {
      menuCourseId = spaces[0].id;
    }
  });

  async function loadState() {
    const currentApi = api;
    if (!currentApi) {
      rawState = null;
      loading = false;
      return;
    }
    const seq = ++loadSeq;
    try {
      const [nextState, nextSpaces, nextEnabled] = await Promise.all([
        currentApi.getState(),
        currentApi.listSpaces(),
        Promise.resolve()
          .then(() => currentApi.isEnabled())
          .catch(() => true)
      ]);
      if (seq !== loadSeq) return;
      rawState = nextState;
      spaces = nextSpaces;
      enabled = nextEnabled;
      loadError = '';
    } catch (err) {
      if (seq === loadSeq) {
        loadError = err instanceof Error ? err.message : '读取记忆数据失败';
      }
    } finally {
      if (seq === loadSeq) loading = false;
    }
  }

  $effect(() => {
    const currentApi = api;
    const currentSpace = spaceId;
    const currentMode = mode;
    void currentSpace;
    void currentMode;
    loading = true;
    dismissedDetected = [];
    void loadState();
    if (!currentApi) return;
    const unsubscribe = currentApi.subscribe(() => {
      void loadState();
    });
    return () => unsubscribe();
  });

  $effect(() => {
    if (refreshKey > 0) void loadState();
  });

  let current = $derived(rawState ?? EMPTY_MEMORY_STATE);
  let effectiveScope = $derived(mode === 'space' && spaceId ? spaceId : scope);
  let detectionScopeId = $derived.by(() => {
    if (mode === 'space' && spaceId) return spaceId;
    return scope && scope !== 'all' && scope !== 'global' ? scope : null;
  });
  let extractSpaceId = $derived.by(() => {
    if (mode === 'space') return spaceId ?? null;
    if (scope !== 'all' && scope !== 'global') return scope;
    return menuCourseId || null;
  });

  $effect(() => {
    const currentApi = api;
    const target = detectionScopeId;
    void rawState;
    if (!currentApi?.detectConflicts || !target) {
      detectedConflicts = [];
      return;
    }
    let cancelled = false;
    void currentApi
      .detectConflicts(target)
      .then((list) => {
        if (!cancelled) detectedConflicts = list;
      })
      .catch(() => {
        if (!cancelled) detectedConflicts = [];
      });
    return () => {
      cancelled = true;
    };
  });

  function profileScope(): string | null | undefined {
    if (mode === 'space' && spaceId) return spaceId;
    if (scope === 'all') return undefined;
    if (scope === 'global') return null;
    return scope;
  }

  async function loadProfile() {
    const currentApi = api;
    const build = currentApi?.buildLearnerProfile;
    if (!currentApi || !build) {
      profile = null;
      return;
    }
    profileLoading = true;
    try {
      profile = (await build(profileScope())) ?? null;
    } catch {
      profile = null;
    } finally {
      profileLoading = false;
    }
  }

  $effect(() => {
    void rawState;
    void effectiveScope;
    void loadProfile();
  });

  let profileItemCount = $derived(
    profile
      ? PROFILE_SECTION_ORDER.reduce((sum, key) => sum + (profile?.sections[key]?.length ?? 0), 0)
      : 0
  );

  let spaceName = $derived(new Map(spaces.map((space) => [space.id, space.name])));
  let memoryById = $derived(new Map(current.memories.map((memory) => [memory.id, memory])));
  let candidateById = $derived(new Map(current.candidates.map((candidate) => [candidate.id, candidate])));
  let summaryById = $derived(new Map(current.summaries.map((summary) => [summary.id, summary])));
  let eventById = $derived(new Map(current.events.map((event) => [event.id, event])));

  function conflictSpaceId(conflict: IceMemoryConflict): string | null | undefined {
    const candidate =
      current.candidates.find((item) => item.id === conflict.candidateMemoryId) ??
      current.memories.find((item) => item.id === conflict.candidateMemoryId);
    const existing = current.memories.find((item) => item.id === conflict.existingMemoryId);
    return candidate?.spaceId ?? existing?.spaceId;
  }

  let scopedMemories = $derived(current.memories.filter((memory) => matchesSpace(memory.spaceId, effectiveScope)));
  let scopedCandidates = $derived(
    current.candidates.filter((candidate) => matchesSpace(candidate.spaceId, effectiveScope))
  );
  let scopedConflicts = $derived(
    current.conflicts.filter((conflict) => matchesSpace(conflictSpaceId(conflict), effectiveScope))
  );
  let unresolvedConflicts = $derived(scopedConflicts.filter((conflict) => !conflict.resolved));
  let actionableConflicts = $derived(
    unresolvedConflicts.filter((conflict) => conflictStaleReason(conflict, memoryById, candidateById) === null)
  );
  let staleConflicts = $derived(
    unresolvedConflicts.filter((conflict) => conflictStaleReason(conflict, memoryById, candidateById) !== null)
  );

  function detectedConflictStale(conflict: MemoryConflictDetail): boolean {
    const existing = current.memories.find((memory) => memory.id === conflict.existingMemoryId);
    if (!existing) return true;
    if (conflict.candidateMemoryId) {
      const candidate = current.memories.find((memory) => memory.id === conflict.candidateMemoryId);
      if (!candidate) return true;
    }
    return false;
  }

  let activeDetectedConflicts = $derived.by(() => {
    if (!detectionScopeId) return [];
    const pairs = new Set(
      scopedConflicts.map((conflict) => `${conflict.existingContent}\u0000${conflict.candidateContent}`)
    );
    return detectedConflicts.filter(
      (conflict) =>
        !dismissedDetected.includes(conflict.id) &&
        !detectedConflictStale(conflict) &&
        !pairs.has(`${conflict.existingContent}\u0000${conflict.candidateContent}`)
    );
  });

  let confirmedCount = $derived(scopedMemories.filter((memory) => memory.status === 'confirmed').length);
  let candidateCount = $derived(
    scopedCandidates.length + scopedMemories.filter((memory) => memory.status === 'candidate').length
  );
  let archivedCount = $derived(scopedMemories.filter((memory) => memory.status === 'rejected').length);
  let conflictCount = $derived(unresolvedConflicts.length + activeDetectedConflicts.length);
  let pendingTotalCount = $derived(candidateCount + conflictCount);

  let totalRecordCount = $derived(current.memories.length + current.candidates.length);
  let hasActiveFilter = $derived(
    (mode !== 'space' && scope !== 'all') || category !== 'all' || query.trim().length > 0
  );
  let showFilterBar = $derived(
    tab !== 'profile' &&
      (totalRecordCount >= FILTER_AUTO_SHOW_THRESHOLD || hasActiveFilter || filtersOpen)
  );
  let canToggleFilterBar = $derived(
    tab !== 'profile' &&
      totalRecordCount > 0 &&
      totalRecordCount < FILTER_AUTO_SHOW_THRESHOLD &&
      !hasActiveFilter
  );

  function textMatches(value: string | undefined, q: string): boolean {
    return !q || (value ?? '').toLowerCase().includes(q);
  }

  function memoryMatches(memory: LongTermMemory): boolean {
    if (category !== 'all' && memory.category !== category) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      textMatches(memory.content, q) ||
      textMatches(memory.evidence, q) ||
      textMatches(memory.sourceId, q) ||
      (memory.tags ?? []).some((tag) => tag.toLowerCase().includes(q))
    );
  }

  let visibleConfirmed = $derived(
    scopedMemories.filter((memory) => memory.status === 'confirmed' && memoryMatches(memory))
  );
  let visibleStoreCandidates = $derived(
    scopedMemories.filter((memory) => memory.status === 'candidate' && memoryMatches(memory))
  );
  let visibleIceCandidates = $derived(scopedCandidates.filter((candidate) => memoryMatches(candidate)));
  let visibleArchived = $derived(
    scopedMemories.filter((memory) => memory.status === 'rejected' && memoryMatches(memory))
  );
  let visibleConflicts = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return actionableConflicts.filter(
      (conflict) =>
        !q ||
        textMatches(conflict.existingContent, q) ||
        textMatches(conflict.candidateContent, q) ||
        textMatches(conflict.reason, q)
    );
  });
  let visibleStaleConflicts = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return staleConflicts.filter(
      (conflict) =>
        !q ||
        textMatches(conflict.existingContent, q) ||
        textMatches(conflict.candidateContent, q) ||
        textMatches(conflict.reason, q)
    );
  });
  let visibleDetectedConflicts = $derived.by(() => {
    const q = query.trim().toLowerCase();
    return activeDetectedConflicts.filter(
      (conflict) =>
        !q ||
        textMatches(conflict.existingContent, q) ||
        textMatches(conflict.candidateContent, q) ||
        textMatches(conflict.reason, q)
    );
  });

  let lastBatchStored = $derived(
    Boolean(lastBatch && current.batches.some((batch) => batch.id === lastBatch!.id))
  );
  let showLastBatchBanner = $derived(
    Boolean(
      lastBatch &&
        (lastBatchStored ||
          (lastBatch.summaryIds.length === 0 &&
            lastBatch.candidateIds.length === 0 &&
            lastBatch.conflictIds.length === 0))
    )
  );
  let canUndoLast = $derived(Boolean(lastBatch && lastBatchStored));

  let organizeWorking = $derived(consolidating || extracting || extractingAll || organizing);
  let organizeButtonLabel = $derived(
    consolidating
      ? '整理中…'
      : extracting || extractingAll
        ? '提炼中…'
        : organizing
          ? 'AI 整理中…'
          : '整理记忆'
  );

  function tabCount(key: MemoryTabKey): number {
    if (key === 'confirmed') return confirmedCount;
    if (key === 'candidate') return pendingTotalCount;
    return profileItemCount;
  }

  function scopeLabel(memory: LongTermMemory): string {
    return memory.spaceId ? (spaceName.get(memory.spaceId) ?? '已删除的课程') : '全局';
  }

  function summaryEvents(candidate: IceMemoryCandidate) {
    const summary = summaryById.get(candidate.summaryId);
    if (!summary) return [];
    const rows = [];
    for (const eventId of summary.eventIds) {
      const event = eventById.get(eventId);
      if (event) rows.push(event);
    }
    return rows;
  }

  function candidateConflict(candidateId: string): IceMemoryConflict | undefined {
    return current.conflicts.find((conflict) => conflict.candidateMemoryId === candidateId && !conflict.resolved);
  }

  function selectValue(event: Event): string {
    return (event.currentTarget as HTMLSelectElement).value;
  }

  function toggleEnabled() {
    const currentApi = api;
    if (!currentApi) return;
    const next = !enabled;
    currentApi.setEnabled(next);
    enabled = currentApi.isEnabled();
    error = '';
    notice = enabled
      ? '已开启：AI 会参考长期记忆，并记录学习行为与对话摘要用于自动整理。'
      : '已关闭：AI 不再读取记忆，也不再记录行为/对话摘要或自动整理；已有数据仍可查看、导出和删除。';
  }

  function jumpToConflict(conflictId?: string) {
    tab = 'candidate';
    void tick().then(() => {
      const target = conflictId
        ? document.querySelector<HTMLElement>(`[data-conflict-id="${conflictId}"]`)
        : document.querySelector<HTMLElement>('.conflict-section');
      if (target && typeof target.scrollIntoView === 'function') {
        target.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    });
  }

  async function focusMemoryEditInput(id: string) {
    await tick();
    document
      .getElementById(`mem-${id}`)
      ?.querySelector<HTMLTextAreaElement>('textarea[aria-label="记忆内容"]')
      ?.focus();
  }

  async function focusMemoryEditButton(id: string) {
    await tick();
    const row = document.getElementById(`mem-${id}`);
    const target =
      row?.querySelector<HTMLButtonElement>('[data-memory-action="edit"]') ??
      row?.querySelector<HTMLButtonElement>('[data-memory-action="more"]');
    target?.focus();
  }

  async function focusForgetConfirmButton(id: string) {
    await tick();
    document
      .getElementById(`mem-${id}`)
      ?.querySelector<HTMLButtonElement>('[data-memory-action="confirm-forget"]')
      ?.focus();
  }

  async function focusForgetTrigger(id: string) {
    await tick();
    const row = document.getElementById(`mem-${id}`);
    const target =
      row?.querySelector<HTMLButtonElement>('[data-memory-action="forget"]') ??
      row?.querySelector<HTMLButtonElement>('[data-memory-action="more"]');
    target?.focus();
  }

  async function focusActiveTabAfterDelete() {
    await tick();
    document.getElementById(`mc-tab-${tab}`)?.focus();
  }

  async function focusMergeButton(conflictId: string) {
    await tick();
    document
      .querySelector<HTMLButtonElement>(
        `[data-conflict-id="${conflictId}"] [data-conflict-action="merge"]`
      )
      ?.focus();
  }

  function handleTabKeydown(event: KeyboardEvent, index: number) {
    let next = -1;
    if (event.key === 'ArrowRight') next = (index + 1) % TABS.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + TABS.length) % TABS.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = TABS.length - 1;
    else return;
    event.preventDefault();
    const nextKey = TABS[next].key;
    tab = nextKey;
    void tick().then(() => document.getElementById(`mc-tab-${nextKey}`)?.focus());
  }

  async function runAction(
    key: string,
    fn: () => Promise<unknown>,
    done: string,
    failMessage: string,
    onSuccess?: () => void
  ): Promise<boolean> {
    if (!api || busy) return false;
    busy = key;
    error = '';
    notice = '';
    try {
      const result = await fn();
      if (result === false || result === undefined || result === null) {
        await loadState();
        error = failMessage;
        notice = '';
        return false;
      }
      onSuccess?.();
      await loadState();
      notice = done;
      onChanged?.();
      return true;
    } catch (err) {
      error = err instanceof Error ? err.message : failMessage;
      notice = '';
      try {
        await loadState();
      } catch {
        /* loadState records its own error */
      }
      return false;
    } finally {
      busy = null;
    }
  }

  async function extractFromCourse(explicitSpaceId?: string) {
    const currentApi = api;
    const targetSpace = explicitSpaceId ?? extractSpaceId;
    organizeMenuOpen = false;
    if (!currentApi || !targetSpace || extracting || busy || !enabled || !hasAi) return;
    const analyze = currentApi.analyzeSpaceMemories;
    if (!analyze) {
      error = '当前版本暂不支持从课程对话提炼记忆。';
      notice = '';
      return;
    }
    extracting = true;
    busy = 'extract';
    error = '';
    notice = '';
    lastBatch = null;
    try {
      const result = await analyze(targetSpace);
      await loadState();
      if (result.ok) {
        notice = result.message || '已从本课程对话提炼记忆。';
        if (result.created.length > 0) tab = 'candidate';
        onChanged?.();
      } else {
        error = result.message || '未能从本课程对话提炼记忆。';
      }
    } catch (err) {
      error = err instanceof Error ? err.message : '提炼记忆失败';
      notice = '';
    } finally {
      extracting = false;
      busy = null;
    }
  }

  async function extractFromAll() {
    const currentApi = api;
    organizeMenuOpen = false;
    if (!currentApi || extractingAll || busy || !enabled || !hasAi) return;
    const analyze = currentApi.analyzeLearnerMemories;
    if (!analyze) {
      error = '当前版本暂不支持从全部对话提炼记忆。';
      notice = '';
      return;
    }
    extractingAll = true;
    busy = 'extract-all';
    error = '';
    notice = '';
    lastBatch = null;
    try {
      const result = await analyze({ spaceId: null });
      await loadState();
      if (result.ok) {
        notice = result.message || '已从全部对话提炼记忆。';
        if (result.created.length > 0) tab = 'candidate';
        onChanged?.();
      } else {
        error = result.message || '未能从全部对话提炼记忆。';
      }
    } catch (err) {
      error = err instanceof Error ? err.message : '提炼记忆失败';
      notice = '';
    } finally {
      extractingAll = false;
      busy = null;
    }
  }

  function organizeScope(): { spaceId?: string | null; includeGlobal?: boolean } {
    if (mode === 'space' && spaceId) return { spaceId, includeGlobal: true };
    if (scope === 'all') return { includeGlobal: true };
    if (scope === 'global') return { spaceId: null };
    return { spaceId: scope, includeGlobal: true };
  }

  async function runOrganizeWithAi() {
    const currentApi = api;
    organizeMenuOpen = false;
    if (!currentApi || organizing || busy || !enabled || !hasAi) return;
    const organize = currentApi.organizeMemoriesWithAi;
    if (!organize) {
      error = '当前版本暂不支持 AI 整理记忆。';
      notice = '';
      return;
    }
    organizing = true;
    busy = 'organize';
    error = '';
    notice = '';
    lastBatch = null;
    try {
      const result = await organize(organizeScope());
      await loadState();
      if (result.ok) {
        if (result.batch) lastBatch = result.batch;
        notice = result.message || 'AI 整理完成。';
        onChanged?.();
      } else {
        error = result.message || 'AI 整理记忆失败。';
      }
    } catch (err) {
      error = err instanceof Error ? err.message : 'AI 整理记忆失败';
      notice = '';
    } finally {
      organizing = false;
      busy = null;
    }
  }

  async function runConsolidate() {
    const currentApi = api;
    organizeMenuOpen = false;
    if (!currentApi || consolidating || busy || !enabled) return;
    consolidating = true;
    busy = 'consolidate';
    error = '';
    notice = '';
    lastBatch = null;
    try {
      const batch = await currentApi.consolidate();
      lastBatch = batch;
      await loadState();
      onChanged?.();
    } catch (err) {
      error = err instanceof Error ? err.message : '记忆整理失败';
      notice = '';
    } finally {
      consolidating = false;
      busy = null;
    }
  }

  async function undoBatch(batchId: string): Promise<boolean> {
    const currentApi = api;
    if (!currentApi || busy) return false;
    busy = `undo:${batchId}`;
    error = '';
    notice = '';
    try {
      const ok = await currentApi.undoBatch(batchId);
      await loadState();
      if (ok) {
        if (lastBatch?.id === batchId) lastBatch = null;
        notice = '已撤销这次整理：生成的待确认记忆和摘要已撤回。';
        onChanged?.();
      } else {
        error = '这次整理无法撤销（可能已确认了其中的记忆，或已处理了不一致）。';
      }
      return ok;
    } catch (err) {
      error = err instanceof Error ? err.message : '撤销整理失败';
      return false;
    } finally {
      busy = null;
    }
  }

  async function submitCreate() {
    const currentApi = api;
    if (!currentApi || busy || !newContent.trim()) return;
    const content = newContent.trim();
    const evidence = newEvidence.trim() || undefined;
    const scopeId = mode === 'space' && spaceId ? spaceId : newScope || null;
    const tags = newTags
      .split(/[,，、\s]+/)
      .map((tag) => tag.trim())
      .filter(Boolean);
    const sensitiveField = findSensitiveMemoryField({
      content,
      evidence,
      spaceId: scopeId,
      tags
    });
    if (sensitiveField) {
      error = sensitiveMemoryMessage(sensitiveField);
      notice = '';
      return;
    }
    const initialStatus = newStatus;
    busy = 'new';
    error = '';
    notice = '';
    try {
      const created = await currentApi.createMemory({
        content,
        category: newCategory,
        spaceId: scopeId,
        evidence,
        tags,
        status: initialStatus,
        locked: newLocked
      });
      if (!created) {
        await loadState();
        error = '添加记忆失败：未能保存这条记忆。';
        notice = '';
        return;
      }
      newContent = '';
      newEvidence = '';
      newTags = '';
      newLocked = false;
      newStatus = 'confirmed';
      adding = false;
      tab = initialStatus === 'candidate' ? 'candidate' : 'confirmed';
      await loadState();
      notice = initialStatus === 'candidate' ? '已添加为待确认记忆，确认后生效。' : '已添加，AI 会参考这条记忆。';
      onChanged?.();
    } catch (err) {
      error = err instanceof Error ? err.message : '添加记忆失败';
      notice = '';
      await loadState();
    } finally {
      busy = null;
    }
  }

  function startEdit(memory: LongTermMemory) {
    editingId = memory.id;
    editText = memory.content;
    editCategory = memory.category;
    editScope = memory.spaceId ?? '';
    confirmingDeleteId = null;
    mergingConflictId = null;
    error = '';
    notice = '';
    void focusMemoryEditInput(memory.id);
  }

  function cancelEdit(id: string) {
    editingId = null;
    void focusMemoryEditButton(id);
  }

  async function saveEdit(memory: LongTermMemory) {
    const currentApi = api;
    if (!currentApi || busy || !editText.trim()) return;
    const content = editText.trim();
    const patch: MemoryEditPatch = { content, category: editCategory };
    if (mode !== 'space') patch.spaceId = editScope || null;
    const sensitiveField = findSensitiveMemoryField({ content, spaceId: patch.spaceId });
    if (sensitiveField) {
      error = sensitiveMemoryMessage(sensitiveField);
      notice = '';
      return;
    }
    const saved = await runAction(
      `mem:${memory.id}`,
      () => currentApi.updateMemory(memory.id, patch),
      '已保存修改。',
      '保存失败：这条记忆可能已被删除或状态已变化。',
      () => {
        editingId = null;
      }
    );
    if (saved) void focusMemoryEditButton(memory.id);
  }

  async function confirmStoreMemory(memory: LongTermMemory) {
    const currentApi = api;
    if (!currentApi) return;
    await runAction(
      `mem:${memory.id}`,
      () => currentApi.confirmMemory(memory.id),
      memory.status === 'rejected' ? '已重新启用。' : '已记住，AI 会开始参考这条。',
      '确认失败：这条记忆可能已被删除或状态已变化。'
    );
  }

  async function archiveMemory(memory: LongTermMemory) {
    const currentApi = api;
    if (!currentApi) return;
    await runAction(
      `mem:${memory.id}`,
      () => currentApi.rejectMemory(memory.id),
      '已移入「不再使用」，AI 不再参考这条。',
      '移入「不再使用」失败：这条记忆可能已被删除或状态已变化。'
    );
  }

  async function toggleMemoryLock(memory: LongTermMemory, locked: boolean) {
    const currentApi = api;
    if (!currentApi) return;
    await runAction(
      `mem:${memory.id}`,
      () => currentApi.toggleLock(memory.id, !locked),
      locked ? '已解锁。' : `已${LOCKED_MEMORY_LABEL}：不会被移入「不再使用」或忘记，除非先解锁。`,
      '锁定状态更新失败：这条记忆可能已被删除。'
    );
  }

  function startForget(memory: LongTermMemory) {
    confirmingDeleteId = memory.id;
    mergingConflictId = null;
    error = '';
    notice = '';
    void focusForgetConfirmButton(memory.id);
  }

  function cancelForget(id: string) {
    confirmingDeleteId = null;
    void focusForgetTrigger(id);
  }

  async function forgetMemory(memory: LongTermMemory) {
    const currentApi = api;
    if (!currentApi || busy) return;
    const id = memory.id;
    busy = `mem:${id}`;
    error = '';
    notice = '';
    try {
      const ok = await currentApi.deleteMemory(id);
      if (ok !== true) {
        confirmingDeleteId = null;
        await loadState();
        error = '未能忘记这条记忆：它可能已被删除或状态已变化。';
        notice = '';
        void focusForgetTrigger(id);
        return;
      }
      const cleanup = await cleanupConflictsForDeletedMemories(currentApi, [id]);
      confirmingDeleteId = null;
      await loadState();
      onChanged?.();
      if (cleanup.failed > 0 || cleanup.errors.length > 0) {
        notice = '';
        error = `已移入回收站，但有 ${Math.max(cleanup.failed, 1)} 条关联的不一致未能清理（${cleanup.errors[0] ?? '未知错误'}），请在「待确认」顶部处理。`;
      } else {
        notice =
          cleanup.rejected > 0
            ? `已移入回收站，30 天内可以恢复。已清理 ${cleanup.rejected} 条关联的待确认记忆与不一致。`
            : '已移入回收站，30 天内可以恢复。';
      }
      void focusActiveTabAfterDelete();
    } catch (err) {
      error = err instanceof Error ? err.message : '忘记记忆失败';
      notice = '';
      confirmingDeleteId = null;
      try {
        await loadState();
      } catch {
        /* loadState records its own error */
      }
      void focusForgetTrigger(id);
    } finally {
      busy = null;
    }
  }

  async function confirmIceCandidate(candidate: IceMemoryCandidate) {
    const currentApi = api;
    if (!currentApi) return;
    const conflict = candidateConflict(candidate.id);
    if (conflict) {
      error = '这条待确认记忆和之前的记录不一致，请先在上方「和之前不一致」中处理。';
      notice = '';
      jumpToConflict(conflict.id);
      return;
    }
    await runAction(
      `cand:${candidate.id}`,
      () => currentApi.confirmCandidate(candidate.id),
      '已记住，AI 会开始参考这条。',
      '记住失败：这条待确认记忆可能已被处理或状态已变化。'
    );
  }

  async function resolveIceConflict(
    conflict: IceMemoryConflict,
    resolution: MemoryConflictResolution,
    content?: string
  ) {
    const currentApi = api;
    if (!currentApi || busy) return;
    const existing = memoryById.get(conflict.existingMemoryId);
    if (existing && isMemoryLockedLocal(existing) && (resolution === 'replace' || resolution === 'merge')) {
      error = '旧的记录已锁定，请先解锁后再替换或合并。';
      notice = '';
      return;
    }
    if (resolution === 'merge') {
      const sensitiveField = findSensitiveMemoryField({ content: content ?? '' });
      if (sensitiveField) {
        error = sensitiveMemoryMessage(sensitiveField);
        notice = '';
        return;
      }
    }
    busy = `conflict:${conflict.id}`;
    error = '';
    notice = '';
    try {
      const result = await currentApi.resolveConflict(
        conflict.id,
        resolution,
        resolution === 'merge' ? content : undefined
      );
      if (result !== true) {
        await loadState();
        error = '处理不一致失败：它可能已变化或已被处理，请刷新后重试。';
        notice = '';
        return;
      }
      mergingConflictId = null;
      await loadState();
      notice =
        resolution === 'keep_existing'
          ? '已保留旧的记录，丢弃了新的说法。'
          : resolution === 'replace'
            ? '已换成新的说法。'
            : resolution === 'merge'
              ? '已合并为新内容并更新旧记录。'
              : '已保留两条记忆。';
      onChanged?.();
    } catch (err) {
      error = err instanceof Error ? err.message : '处理不一致失败';
      notice = '';
      try {
        await loadState();
      } catch {
        /* loadState records its own error */
      }
    } finally {
      busy = null;
    }
  }

  function startMerge(conflict: IceMemoryConflict) {
    confirmingDeleteId = null;
    mergingConflictId = conflict.id;
    mergeText = `${conflict.existingContent}；${conflict.candidateContent}`;
    error = '';
    notice = '';
    void tick().then(() => {
      document
        .querySelector<HTMLTextAreaElement>('textarea[aria-label="合并后的记忆内容"]')
        ?.focus();
    });
  }

  function cancelMerge(conflictId: string) {
    mergingConflictId = null;
    void focusMergeButton(conflictId);
  }

  async function cleanupStaleConflict(conflict: IceMemoryConflict) {
    const currentApi = api;
    if (!currentApi || busy) return;
    const candidateId = conflict.candidateMemoryId;
    if (!candidateId) {
      error = '这条不一致缺少新的说法，无法清理。';
      notice = '';
      return;
    }
    busy = `stale:${conflict.id}`;
    error = '';
    notice = '';
    try {
      const ok = await currentApi.rejectCandidate(candidateId);
      await loadState();
      if (ok === true) {
        notice = '已移除过时的不一致和新的说法。';
        onChanged?.();
      } else {
        error = '清理过时的不一致失败：它可能已被处理或状态已变化。';
        notice = '';
      }
    } catch (err) {
      error = err instanceof Error ? err.message : '清理过时的不一致失败';
      notice = '';
      try {
        await loadState();
      } catch {
        /* loadState records its own error */
      }
    } finally {
      busy = null;
    }
  }

  async function resolveDetectedConflict(
    conflict: MemoryConflictDetail,
    choice: 'existing' | 'candidate' | 'both'
  ) {
    const currentApi = api;
    if (!currentApi || busy) return;
    error = '';
    notice = '';
    if (choice === 'both') {
      dismissedDetected = [...dismissedDetected, conflict.id];
      notice = '已保留两条记忆，不再提示这条不一致。';
      return;
    }
    const keepId = choice === 'existing' ? conflict.existingMemoryId : conflict.candidateMemoryId;
    const dropId = choice === 'existing' ? conflict.candidateMemoryId : conflict.existingMemoryId;
    if (!dropId) return;
    const dropMemory = memoryById.get(dropId);
    if (dropMemory && isMemoryLockedLocal(dropMemory)) {
      error = '要停用的那条已锁定，请先解锁后再处理。';
      return;
    }
    busy = `detected:${conflict.id}`;
    try {
      if (keepId) {
        const keepMemory = memoryById.get(keepId);
        if (keepMemory && keepMemory.status === 'candidate') {
          const confirmed = await currentApi.confirmMemory(keepId);
          if (!confirmed) {
            await loadState();
            error = '处理不一致未完成：要保留的记忆可能已被删除或状态已变化，请刷新后重试。';
            notice = '';
            return;
          }
        }
      }
      const dropped = await currentApi.rejectMemory(dropId);
      await loadState();
      if (!dropped) {
        error = '处理不一致未完成：另一条记忆可能已被删除或状态已变化，请刷新后重试。';
        notice = '';
        return;
      }
      notice = '已处理：保留了选定的记忆，另一条移入「不再使用」。';
      onChanged?.();
    } catch (err) {
      error = err instanceof Error ? err.message : '处理不一致失败';
      notice = '';
      try {
        await loadState();
      } catch {
        /* loadState records its own error */
      }
    } finally {
      busy = null;
    }
  }

  $effect(() => {
    if (!organizeMenuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (organizeWrapEl && !organizeWrapEl.contains(event.target as Node)) {
        organizeMenuOpen = false;
      }
    };
    const handleKeydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        organizeMenuOpen = false;
      }
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeydown);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeydown);
    };
  });

  $effect(() => {
    const forgetId = confirmingDeleteId;
    if (!forgetId) return;
    const handleKeydown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      cancelForget(forgetId);
    };
    window.addEventListener('keydown', handleKeydown);
    return () => window.removeEventListener('keydown', handleKeydown);
  });

  $effect(() => {
    const mergeId = mergingConflictId;
    if (!mergeId) return;
    const handleKeydown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      cancelMerge(mergeId);
    };
    window.addEventListener('keydown', handleKeydown);
    return () => window.removeEventListener('keydown', handleKeydown);
  });

  // Coming from an AI answer: show the memory where it lives and scroll to it.
  $effect(() => {
    const id = focusId;
    if (!id || focused === id || loading || !rawState) return;
    const memory = rawState.memories.find((item) => item.id === id);
    if (!memory) return;
    focused = id;
    if (memory.status === 'candidate') {
      tab = 'candidate';
    } else if (memory.status === 'rejected') {
      tab = 'confirmed';
      archivedOpen = true;
    } else {
      tab = 'confirmed';
    }
    scope = 'all';
    category = 'all';
    query = '';
    queueMicrotask(() => {
      const element = document.getElementById(`mem-${id}`);
      if (element && typeof element.scrollIntoView === 'function') {
        element.scrollIntoView({ block: 'center' });
      }
    });
  });

  function clearFilters() {
    if (mode !== 'space') scope = 'all';
    category = 'all';
    query = '';
    filtersOpen = false;
  }
</script>

<section class="memory-center" aria-label="学习记忆">
  {#if heading}
    <h2 class="mc-heading">{heading}</h2>
  {/if}

  {#if !api}
    <div class="quiet-empty unavailable" role="status">
      <strong>学习记忆暂不可用</strong>
      <p>
        {unavailableMessage ??
          '当前版本尚未提供本地记忆接口，暂时无法查看或整理记忆与行为数据。已有数据不会被修改。'}
      </p>
    </div>
  {:else if api}
    {#if !enabled && !manageOpen}
      <div class="paused-strip" role="status">
        <span>
          <strong>学习记忆已关闭</strong> — AI 不再读取或记录新的行为与对话摘要，已有记忆仍可查看、导出或删除。
        </span>
        <button type="button" class="quiet-link" onclick={toggleEnabled}>重新开启</button>
      </div>
    {/if}

    <div class="mc-bar">
      <div class="mc-tabs" role="tablist" aria-label="记忆视图">
        {#each TABS as item, index (item.key)}
          {@const count = tabCount(item.key)}
          <button
            type="button"
            role="tab"
            id={`mc-tab-${item.key}`}
            aria-controls="mc-panel"
            aria-selected={tab === item.key}
            tabindex={tab === item.key ? 0 : -1}
            class="mc-tab"
            class:is-active={tab === item.key}
            onclick={() => (tab = item.key)}
            onkeydown={(event) => handleTabKeydown(event, index)}
          >
            <span>{item.label}</span>
            {#if count > 0}
              <small class="tab-count">{count}</small>
            {/if}
            {#if item.key === 'candidate' && conflictCount > 0}
              <span class="conflict-dot" title={`含 ${conflictCount} 处和之前不一致`} aria-hidden="true"></span>
            {/if}
          </button>
        {/each}
      </div>

      <div class="mc-actions">
        {#if canToggleFilterBar}
          <button
            type="button"
            class="icon-action"
            aria-label="筛选与搜索"
            aria-expanded={filtersOpen}
            title="筛选与搜索记忆"
            onclick={() => (filtersOpen = !filtersOpen)}
          >
            <Icon name="search" size={15} />
          </button>
        {/if}

        <div class="organize-wrap" bind:this={organizeWrapEl}>
          <button
            type="button"
            class="btn btn-primary btn-sm organize-btn"
            disabled={organizeWorking || busy !== null || loading || !enabled}
            aria-busy={organizeWorking}
            aria-haspopup="menu"
            aria-expanded={organizeMenuOpen}
            title={!enabled ? '记忆功能已关闭，可在右上角「管理」中开启' : '选择整理或提炼记忆的方式'}
            onclick={() => (organizeMenuOpen = !organizeMenuOpen)}
          >
            <Icon name="sparkles" size={14} />
            <span>{organizeButtonLabel}</span>
            <Icon name={organizeMenuOpen ? 'chevron-up' : 'chevron-down'} size={13} />
          </button>

          {#if organizeMenuOpen}
            <div class="organize-menu" role="menu" aria-label="整理记忆方式">
              <button
                type="button"
                role="menuitem"
                class="menu-item"
                disabled={consolidating || busy !== null || !enabled}
                onclick={() => void runConsolidate()}
              >
                <span class="menu-title">整理最近行为与摘要</span>
                <span class="menu-sub">本地规则归档，不消耗 AI 额度</span>
              </button>

              {#if mode === 'space' && spaceId}
                <button
                  type="button"
                  role="menuitem"
                  class="menu-item"
                  disabled={extracting || busy !== null || !enabled || !hasAi}
                  onclick={() => void extractFromCourse(spaceId)}
                >
                  <span class="menu-title">从本课程对话提炼</span>
                  <span class="menu-sub">从本课程的 Ice 对话里发现值得记住的要点</span>
                </button>
              {:else if mode !== 'space' && api.analyzeSpaceMemories}
                <div class="menu-course-group">
                  <button
                    type="button"
                    role="menuitem"
                    class="menu-item"
                    disabled={extracting || busy !== null || !enabled || !hasAi || !extractSpaceId}
                    onclick={() => void extractFromCourse()}
                  >
                    <span class="menu-title">
                      {extractSpaceId && spaceName.get(extractSpaceId)
                        ? `从「${spaceName.get(extractSpaceId)}」对话提炼`
                        : '从本课程对话提炼'}
                    </span>
                    <span class="menu-sub">
                      {spaces.length === 0
                        ? '还没有课程，建课后可按课程提炼'
                        : '从指定课程对话里提炼学习偏好与易混点'}
                    </span>
                  </button>
                  {#if spaces.length > 1 && (scope === 'all' || scope === 'global')}
                    <div class="menu-course-pick">
                      <select
                        class="v-input menu-select"
                        value={menuCourseId}
                        onchange={(event) => (menuCourseId = selectValue(event))}
                        aria-label="选择要提炼的课程"
                      >
                        {#each spaces as space (space.id)}
                          <option value={space.id}>{space.name}</option>
                        {/each}
                      </select>
                    </div>
                  {/if}
                </div>
              {/if}

              {#if mode !== 'space' && api.analyzeLearnerMemories}
                <button
                  type="button"
                  role="menuitem"
                  class="menu-item"
                  disabled={extractingAll || busy !== null || !enabled || !hasAi}
                  onclick={() => void extractFromAll()}
                >
                  <span class="menu-title">从全部对话提炼</span>
                  <span class="menu-sub">覆盖英语教练、足迹提问与全局对话</span>
                </button>
              {/if}

              {#if api.organizeMemoriesWithAi}
                <button
                  type="button"
                  role="menuitem"
                  class="menu-item"
                  disabled={organizing || busy !== null || !enabled || !hasAi}
                  onclick={() => void runOrganizeWithAi()}
                >
                  <span class="menu-title">AI 归并整理</span>
                  <span class="menu-sub">查找重复与矛盾；只产待确认，不改写已记住</span>
                </button>
              {/if}

              {#if !hasAi}
                <p class="menu-hint">
                  还没配好 AI。可以用账号登录，也可以自己填 API Key；仍可手动录入与冲突检测
                </p>
              {/if}
            </div>
          {/if}
        </div>

        <button
          type="button"
          class="quiet-action"
          disabled={loading}
          aria-expanded={adding}
          onclick={() => (adding = !adding)}
        >
          <Icon name={adding ? 'minus' : 'plus'} size={14} />
          <span>{adding ? '收起' : '手动记一条'}</span>
        </button>

        <button
          type="button"
          class="quiet-action is-manage"
          class:is-open={manageOpen}
          aria-expanded={manageOpen}
          aria-label="管理"
          title="记忆总开关、行为记录与导出清理"
          onclick={() => (manageOpen = !manageOpen)}
        >
          <Icon name="settings" size={14} />
          <span>管理</span>
        </button>
      </div>
    </div>

    {#if manageOpen}
      <section class="manage-drawer" aria-label="记忆管理与数据">
        <div class="drawer-head">
          <div class="drawer-switch-row">
            <div class="switch-copy">
              <strong>{enabled ? 'AI 正在参考你的学习记忆' : '学习记忆已关闭'}</strong>
              <p>
                {#if enabled}
                  Ice 会在本地记下学习行为和对话摘要，整理出待确认记忆；你确认的记忆用于伴学、规划与翻译。
                {:else}
                  AI 不会读取任何记忆，也不记录新的行为与对话摘要；已有数据仍可查看、导出或删除。
                {/if}
              </p>
            </div>
            <MemoryToggle checked={enabled} label="让 AI 使用学习记忆" onchange={toggleEnabled} />
          </div>
          <button
            type="button"
            class="icon-action close-drawer"
            aria-label="关闭管理面板"
            onclick={() => (manageOpen = false)}
          >
            <Icon name="close" size={15} />
          </button>
        </div>

        <MemoryDataPanel
          api={api}
          memoryState={current}
          {spaces}
          {mode}
          fixedSpaceId={mode === 'space' ? spaceId : undefined}
          {download}
          onRefresh={loadState}
          {onChanged}
        />
      </section>
    {/if}

    {#if consolidating || organizing || extracting || extractingAll}
      <p class="status-line">
        <TextShimmer
          text={organizing
            ? '正在让 AI 检查重复、更正与矛盾，结果马上出来…'
            : extracting || extractingAll
              ? '正在从对话中提炼值得记住的内容…'
              : '正在整理行为与对话摘要，结果马上出来…'}
        />
      </p>
    {/if}

    {#if lastBatch && showLastBatchBanner && !consolidating}
      {@const batch = lastBatch}
      <div class="batch-banner" role="status">
        <span>{batchSummaryText(batch)}</span>
        <span class="banner-actions">
          {#if batch.candidateIds.length > 0}
            <button type="button" class="quiet-link" onclick={() => (tab = 'candidate')}>查看待确认</button>
          {/if}
          {#if batch.conflictIds.length > 0}
            <button type="button" class="quiet-link" onclick={() => jumpToConflict()}>查看不一致</button>
          {/if}
          {#if canUndoLast}
            <button
              type="button"
              class="quiet-link"
              disabled={busy !== null}
              onclick={() => undoBatch(batch.id)}
            >
              <Icon name="rotate" size={13} />
              {busy === `undo:${batch.id}` ? '撤销中…' : '撤销此次整理'}
            </button>
          {/if}
        </span>
      </div>
    {/if}

    {#if notice}
      <p class="notice" role="status">
        <span>{notice}</span>
        <button type="button" class="dismiss" aria-label="关闭提示" onclick={() => (notice = '')}>
          <Icon name="close" size={13} />
        </button>
      </p>
    {/if}
    {#if error}
      <p class="alert alert-error" role="alert">
        <span>{error}</span>
        <button type="button" class="dismiss" aria-label="关闭错误" onclick={() => (error = '')}>
          <Icon name="close" size={13} />
        </button>
      </p>
    {/if}
    {#if loadError && rawState}
      <p class="alert alert-error" role="alert">
        <span>刷新记忆数据失败：{loadError}（当前显示的是上一次读取的结果）</span>
      </p>
    {/if}

    {#if adding}
      <form
        class="add-card"
        onsubmit={(event) => {
          event.preventDefault();
          void submitCreate();
        }}
      >
        <textarea
          class="v-input"
          rows="2"
          placeholder="比如：讲证明时先给直觉，再写严格推导"
          bind:value={newContent}
          aria-label="新记忆内容"
        ></textarea>
        <div class="row">
          <select
            class="v-input"
            value={newCategory}
            onchange={(event) => (newCategory = selectValue(event) as MemoryCategory)}
            aria-label="新记忆分类"
          >
            {#each CATEGORIES as item (item)}
              <option value={item}>{CATEGORY_LABELS[item]}</option>
            {/each}
          </select>
          {#if mode === 'space'}
            <span class="scope-pill">{spaceName.get(spaceId ?? '') ?? '当前课程'}</span>
          {:else}
            <select
              class="v-input"
              value={newScope}
              onchange={(event) => (newScope = selectValue(event))}
              aria-label="新记忆适用范围"
            >
              <option value="">全局（所有课程）</option>
              {#each spaces as space (space.id)}
                <option value={space.id}>只用于 {space.name}</option>
              {/each}
            </select>
          {/if}
          <select
            class="v-input"
            value={newStatus}
            onchange={(event) => (newStatus = selectValue(event) as 'confirmed' | 'candidate')}
            aria-label="新记忆初始状态"
          >
            <option value="confirmed">直接确认生效</option>
            <option value="candidate">先放入待确认</option>
          </select>
        </div>
        <div class="row">
          <input
            class="v-input grow"
            type="text"
            placeholder="依据或备注（可选）"
            bind:value={newEvidence}
            aria-label="新记忆依据"
          />
          <input
            class="v-input grow"
            type="text"
            placeholder="标签（逗号或空格分隔）"
            bind:value={newTags}
            aria-label="新记忆标签"
          />
          <label class="checkbox-label">
            <input type="checkbox" bind:checked={newLocked} />
            <span>{LOCKED_MEMORY_LABEL}</span>
          </label>
        </div>
        <div class="row end">
          <button type="submit" class="btn btn-primary btn-sm" disabled={!newContent.trim() || busy !== null}>
            {busy === 'new' ? '保存中…' : '保存'}
          </button>
          <button type="button" class="quiet-action" onclick={() => (adding = false)}>取消</button>
        </div>
      </form>
    {/if}

    {#if showFilterBar}
      <div class="light-filter-bar" role="search" aria-label="筛选记忆">
        <input
          class="v-input search-input"
          type="search"
          placeholder="搜索记忆内容或依据…"
          bind:value={query}
          aria-label="搜索记忆"
        />
        {#if mode !== 'space' && spaces.length > 0}
          <select
            class="v-input filter-select"
            value={scope}
            onchange={(event) => (scope = selectValue(event))}
            aria-label="按课程筛选"
          >
            <option value="all">全部课程</option>
            <option value="global">只看全局</option>
            {#each spaces as space (space.id)}
              <option value={space.id}>{space.name}</option>
            {/each}
          </select>
        {/if}
        <select
          class="v-input filter-select"
          value={category}
          onchange={(event) => (category = selectValue(event) as MemoryCategory | 'all')}
          aria-label="按分类筛选"
        >
          <option value="all">全部分类</option>
          {#each CATEGORIES as item (item)}
            <option value={item}>{CATEGORY_LABELS[item]}</option>
          {/each}
        </select>
        {#if hasActiveFilter}
          <button type="button" class="quiet-link" onclick={clearFilters}>清除筛选</button>
        {/if}
      </div>
    {/if}

    <div id="mc-panel" class="panel" role="tabpanel" aria-labelledby={`mc-tab-${tab}`}>
      {#if loading && !rawState}
        <p class="v-hint">正在读取记忆数据…</p>
      {:else if loadError && !rawState}
        <div class="quiet-empty" role="alert">
          <strong>读取记忆数据失败</strong>
          <p>{loadError}</p>
          <button type="button" class="btn btn-sm" onclick={() => void loadState()}>重试</button>
        </div>
      {:else if tab === 'confirmed'}
        {#if visibleConfirmed.length === 0}
          <div class="quiet-empty">
            <strong>{confirmedCount > 0 ? '没有符合筛选条件的已记住记忆' : '还没有已记住的记忆'}</strong>
            <p>
              {confirmedCount > 0
                ? '换个课程、分类或搜索关键词试试。'
                : '确认待确认记忆，或点右上角「手动记一条」写下你的学习偏好与目标，AI 会在伴学、规划与翻译时安静参考。'}
            </p>
          </div>
        {:else}
          <ul class="archive-list">
            {#each visibleConfirmed as memory (memory.id)}
              <MemoryItemRow
                kind="confirmed"
                {memory}
                {mode}
                {spaces}
                scopeText={scopeLabel(memory)}
                {focusId}
                {busy}
                {editingId}
                {editText}
                {editCategory}
                {editScope}
                {confirmingDeleteId}
                onEditTextChange={(v) => (editText = v)}
                onEditCategoryChange={(v) => (editCategory = v)}
                onEditScopeChange={(v) => (editScope = v)}
                onStartEdit={startEdit}
                onCancelEdit={cancelEdit}
                onSaveEdit={saveEdit}
                onConfirmStore={confirmStoreMemory}
                onArchive={archiveMemory}
                onToggleLock={toggleMemoryLock}
                onStartForget={startForget}
                onCancelForget={cancelForget}
                onForget={forgetMemory}
                onConfirmIceCandidate={confirmIceCandidate}
                onUndoBatch={undoBatch}
                onJumpToConflict={jumpToConflict}
              />
            {/each}
          </ul>
        {/if}

        {#if archivedCount > 0}
          <details class="archived-drawer" bind:open={archivedOpen}>
            <summary>
              <span>不再使用的记忆（{archivedCount}）</span>
              <span class="archived-hint">AI 不再参考，随时可重新启用</span>
            </summary>
            {#if visibleArchived.length === 0}
              <p class="archived-empty">当前筛选条件下没有不再使用的记忆。</p>
            {:else}
              <ul class="archive-list archived-list">
                {#each visibleArchived as memory (memory.id)}
                  <MemoryItemRow
                    kind="archived"
                    {memory}
                    {mode}
                    {spaces}
                    scopeText={scopeLabel(memory)}
                    {focusId}
                    {busy}
                    {editingId}
                    {editText}
                    {editCategory}
                    {editScope}
                    {confirmingDeleteId}
                    onEditTextChange={(v) => (editText = v)}
                    onEditCategoryChange={(v) => (editCategory = v)}
                    onEditScopeChange={(v) => (editScope = v)}
                    onStartEdit={startEdit}
                    onCancelEdit={cancelEdit}
                    onSaveEdit={saveEdit}
                    onConfirmStore={confirmStoreMemory}
                    onArchive={archiveMemory}
                    onToggleLock={toggleMemoryLock}
                    onStartForget={startForget}
                    onCancelForget={cancelForget}
                    onForget={forgetMemory}
                    onConfirmIceCandidate={confirmIceCandidate}
                    onUndoBatch={undoBatch}
                    onJumpToConflict={jumpToConflict}
                  />
                {/each}
              </ul>
            {/if}
          </details>
        {/if}
      {:else if tab === 'candidate'}
        <MemoryConflictSection
          actionableConflicts={visibleConflicts}
          staleConflicts={visibleStaleConflicts}
          detectedConflicts={visibleDetectedConflicts}
          {memoryById}
          {candidateById}
          {busy}
          {mergingConflictId}
          {mergeText}
          onMergeTextChange={(v) => (mergeText = v)}
          onResolveIceConflict={resolveIceConflict}
          onStartMerge={startMerge}
          onCancelMerge={cancelMerge}
          onCleanupStale={cleanupStaleConflict}
          onResolveDetected={resolveDetectedConflict}
        />

        {#if visibleIceCandidates.length === 0 && visibleStoreCandidates.length === 0 && visibleConflicts.length === 0 && visibleStaleConflicts.length === 0 && visibleDetectedConflicts.length === 0}
          <div class="quiet-empty">
            <strong>{pendingTotalCount > 0 ? '没有符合筛选条件的待确认记忆' : '暂无待确认的记忆'}</strong>
            <p>
              {#if pendingTotalCount > 0}
                换个课程、分类或搜索关键词试试。
              {:else if enabled}
                点右上角「整理记忆」可把近期学习行为与对话整理成待确认记忆，也可以直接「手动记一条」。
              {:else}
                学习记忆已关闭，开启后才会继续记录与整理；已有待确认记忆仍可确认或停用。
              {/if}
            </p>
          </div>
        {:else}
          {#if visibleIceCandidates.length > 0}
            <div class="group-block">
              <h3 class="group-title">整理出来的（{visibleIceCandidates.length}）</h3>
              <ul class="archive-list">
                {#each visibleIceCandidates as candidate (candidate.id)}
                  <MemoryItemRow
                    kind="ice-candidate"
                    {candidate}
                    candidateConflict={candidateConflict(candidate.id)}
                    candidateSummary={summaryById.get(candidate.summaryId)}
                    candidateEvents={summaryEvents(candidate)}
                    {mode}
                    {spaces}
                    scopeText={scopeLabel(candidate)}
                    {focusId}
                    {busy}
                    {editingId}
                    {editText}
                    {editCategory}
                    {editScope}
                    {confirmingDeleteId}
                    onEditTextChange={(v) => (editText = v)}
                    onEditCategoryChange={(v) => (editCategory = v)}
                    onEditScopeChange={(v) => (editScope = v)}
                    onStartEdit={startEdit}
                    onCancelEdit={cancelEdit}
                    onSaveEdit={saveEdit}
                    onConfirmStore={confirmStoreMemory}
                    onArchive={archiveMemory}
                    onToggleLock={toggleMemoryLock}
                    onStartForget={startForget}
                    onCancelForget={cancelForget}
                    onForget={forgetMemory}
                    onConfirmIceCandidate={confirmIceCandidate}
                    onUndoBatch={undoBatch}
                    onJumpToConflict={jumpToConflict}
                  />
                {/each}
              </ul>
            </div>
          {/if}

          {#if visibleStoreCandidates.length > 0}
            <div class="group-block">
              <h3 class="group-title">其他待确认（{visibleStoreCandidates.length}）</h3>
              <ul class="archive-list">
                {#each visibleStoreCandidates as memory (memory.id)}
                  <MemoryItemRow
                    kind="candidate"
                    {memory}
                    {mode}
                    {spaces}
                    scopeText={scopeLabel(memory)}
                    {focusId}
                    {busy}
                    {editingId}
                    {editText}
                    {editCategory}
                    {editScope}
                    {confirmingDeleteId}
                    onEditTextChange={(v) => (editText = v)}
                    onEditCategoryChange={(v) => (editCategory = v)}
                    onEditScopeChange={(v) => (editScope = v)}
                    onStartEdit={startEdit}
                    onCancelEdit={cancelEdit}
                    onSaveEdit={saveEdit}
                    onConfirmStore={confirmStoreMemory}
                    onArchive={archiveMemory}
                    onToggleLock={toggleMemoryLock}
                    onStartForget={startForget}
                    onCancelForget={cancelForget}
                    onForget={forgetMemory}
                    onConfirmIceCandidate={confirmIceCandidate}
                    onUndoBatch={undoBatch}
                    onJumpToConflict={jumpToConflict}
                  />
                {/each}
              </ul>
            </div>
          {/if}
        {/if}
      {:else}
        <MemoryProfileSection
          supported={Boolean(api.buildLearnerProfile)}
          loading={profileLoading}
          {profile}
          {spaces}
          {mode}
          {scope}
          onScopeChange={(next) => (scope = next)}
          onRefresh={() => void loadProfile()}
        />
      {/if}
    </div>
  {/if}
</section>

<style>
  .memory-center {
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-width: 0;
  }
  .mc-heading {
    margin: 0;
    font-size: 14.5px;
    font-weight: 600;
    color: var(--ink-2);
  }

  .paused-strip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    padding: 10px 14px;
    border-radius: 10px;
    background: color-mix(in srgb, var(--glass-fill, rgba(255, 255, 255, 0.72)) 75%, transparent);
    border: 1px dashed var(--rule-strong, #c2d1e2);
    font-size: 13px;
    color: var(--ink-2);
  }
  .paused-strip strong { color: var(--ink); font-weight: 600; }

  .mc-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
    padding-bottom: 10px;
    border-bottom: 1px solid color-mix(in srgb, var(--rule) 75%, transparent);
  }
  .mc-tabs {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-wrap: wrap;
  }
  .mc-tab {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 7px 12px;
    border: none;
    border-radius: 9px;
    background: transparent;
    color: var(--ink-2);
    font-size: 14px;
    font-weight: 500;
    cursor: pointer;
    transition: background-color 150ms ease, color 150ms ease;
  }
  .mc-tab:hover {
    background: color-mix(in srgb, var(--ink) 5%, transparent);
    color: var(--ink);
  }
  .mc-tab.is-active {
    background: var(--glass-fill-hover, rgba(255, 255, 255, 0.86));
    color: var(--ink);
    font-weight: 600;
  }
  .tab-count {
    font-size: 11.5px;
    font-weight: 500;
    color: var(--ink-3);
  }
  .mc-tab.is-active .tab-count { color: var(--green-700); }
  .conflict-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--phase-sunset-accent, #d9705a);
  }

  .mc-actions {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }
  .icon-action {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 30px;
    height: 30px;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: var(--ink-2);
    cursor: pointer;
    transition: background-color 140ms ease, color 140ms ease;
  }
  .icon-action:hover {
    background: color-mix(in srgb, var(--ink) 6%, transparent);
    color: var(--ink);
  }

  .quiet-action {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 30px;
    padding: 0 10px;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: var(--ink-2);
    font-size: 12.5px;
    font-weight: 500;
    cursor: pointer;
    transition: background-color 140ms ease, color 140ms ease;
  }
  .quiet-action:hover:not(:disabled) {
    background: color-mix(in srgb, var(--ink) 6%, transparent);
    color: var(--ink);
  }
  .quiet-action.is-open {
    background: var(--glass-fill-hover, rgba(255, 255, 255, 0.86));
    color: var(--ink);
  }
  .quiet-action:disabled { opacity: 0.45; cursor: not-allowed; }

  .organize-wrap { position: relative; }
  .organize-btn { gap: 5px; }
  .organize-menu {
    position: absolute;
    top: calc(100% + 6px);
    right: 0;
    z-index: 30;
    width: 288px;
    max-width: calc(100vw - 32px);
    padding: 6px;
    border-radius: 12px;
    background: var(--paper-2, #ffffff);
    border: 1px solid var(--rule);
    box-shadow: var(--shadow-float);
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .menu-item {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    width: 100%;
    padding: 8px 10px;
    border: none;
    border-radius: 8px;
    background: transparent;
    text-align: left;
    cursor: pointer;
    transition: background-color 140ms ease;
  }
  .menu-item:hover:not(:disabled) {
    background: var(--primary-wash, #e6f0fe);
  }
  .menu-item:disabled {
    opacity: 0.48;
    cursor: not-allowed;
  }
  .menu-title {
    font-size: 13px;
    font-weight: 600;
    color: var(--ink);
  }
  .menu-sub {
    font-size: 11.5px;
    line-height: 1.45;
    color: var(--ink-3);
  }
  .menu-course-group {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .menu-course-pick {
    padding: 0 10px 6px;
  }
  .menu-select {
    width: 100%;
    font-size: 12px;
    padding: 4px 8px;
  }
  .menu-hint {
    margin: 4px 0 0;
    padding: 6px 10px 4px;
    border-top: 1px solid var(--rule);
    font-size: 11.5px;
    line-height: 1.5;
    color: var(--ink-3);
  }

  .manage-drawer {
    padding: 16px 18px;
    border-radius: 14px;
    background: var(--glass-fill, rgba(255, 255, 255, 0.74));
    border: 1px solid var(--glass-edge, rgba(255, 255, 255, 0.88));
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  .drawer-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    padding-bottom: 14px;
    border-bottom: 1px solid color-mix(in srgb, var(--rule) 70%, transparent);
  }
  .drawer-switch-row {
    flex: 1 1 auto;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    flex-wrap: wrap;
  }
  .switch-copy strong { font-size: 14px; color: var(--ink); }
  .switch-copy p { margin: 3px 0 0; font-size: 12.5px; color: var(--ink-3); line-height: 1.55; }
  .close-drawer { flex-shrink: 0; }

  .status-line { margin: 0; font-size: 12.5px; color: var(--ink-2); }
  .batch-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    padding: 10px 14px;
    border-radius: 10px;
    background: color-mix(in srgb, var(--primary-wash) 75%, var(--glass-fill));
    font-size: 13px;
    color: var(--ink);
  }
  .banner-actions { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 10px; }
  .quiet-link {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    background: transparent;
    border: none;
    padding: 3px 6px;
    border-radius: 6px;
    font-size: 12.5px;
    font-weight: 600;
    color: var(--green-700);
    cursor: pointer;
  }
  .quiet-link:hover:not(:disabled) { background: color-mix(in srgb, var(--green-700) 10%, transparent); }
  .quiet-link:disabled { opacity: 0.45; cursor: not-allowed; }

  .notice, .alert {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin: 0;
    font-size: 13px;
  }
  .notice { color: var(--success, #1d6b48); }
  .dismiss {
    display: inline-flex;
    padding: 4px;
    border-radius: 6px;
    color: var(--ink-3);
    background: transparent;
    border: none;
    cursor: pointer;
    flex-shrink: 0;
  }

  .add-card {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px 16px;
    border-radius: 12px;
    background: var(--glass-fill-hover, rgba(255, 255, 255, 0.85));
    border: 1px solid var(--glass-edge, rgba(255, 255, 255, 0.88));
  }
  .row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .row.end { justify-content: flex-end; }
  .row select { width: auto; max-width: 220px; }
  .row .grow { flex: 1 1 180px; min-width: 0; }
  .scope-pill {
    font-size: 12px;
    color: var(--ink-2);
    padding: 4px 10px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--paper) 75%, transparent);
  }
  .checkbox-label {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12.5px;
    color: var(--ink-2);
    cursor: pointer;
  }

  .light-filter-bar {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .search-input {
    flex: 1 1 180px;
    min-width: 0;
    max-width: 280px;
    font-size: 13px;
    padding: 6px 10px;
  }
  .filter-select {
    width: auto;
    max-width: 180px;
    font-size: 12.5px;
    padding: 6px 10px;
  }

  .panel {
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-width: 0;
  }
  .group-block {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .group-title {
    margin: 4px 0 0;
    font-size: 13px;
    font-weight: 600;
    color: var(--ink-2);
  }
  .archive-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .quiet-empty {
    padding: 32px 20px;
    border-radius: 14px;
    background: color-mix(in srgb, var(--glass-fill, rgba(255, 255, 255, 0.72)) 65%, transparent);
    border: 1px solid var(--glass-edge, rgba(255, 255, 255, 0.85));
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
  }
  .quiet-empty strong {
    font-size: 14.5px;
    font-weight: 600;
    color: var(--ink);
  }
  .quiet-empty p {
    margin: 0;
    font-size: 13.5px;
    line-height: 1.7;
    color: var(--ink-3);
    max-width: 56ch;
  }

  .archived-drawer {
    margin-top: 6px;
    padding-top: 12px;
    border-top: 1px solid color-mix(in srgb, var(--rule) 70%, transparent);
  }
  .archived-drawer summary {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    cursor: pointer;
    font-size: 13px;
    font-weight: 500;
    color: var(--ink-2);
    padding: 4px 2px;
    user-select: none;
  }
  .archived-drawer summary:hover { color: var(--ink); }
  .archived-hint { font-size: 12px; font-weight: 400; color: var(--ink-3); }
  .archived-list { margin-top: 10px; }
  .archived-empty { margin: 10px 0 0; font-size: 13px; color: var(--ink-3); }

  .memory-center :is(button, select, input, textarea, summary):focus-visible {
    outline: 2px solid var(--color-cyan, #2b7fff);
    outline-offset: 2px;
  }

  @media (max-width: 640px) {
    .mc-bar { align-items: flex-start; }
    .organize-menu { right: auto; left: 0; }
    .search-input, .filter-select { width: 100%; max-width: 100%; flex: 1 1 100%; }
  }
  @media (prefers-reduced-motion: reduce) {
    .memory-center :is(button, select, input, textarea, summary) { transition: none; }
  }
</style>
