<script lang="ts">
  import { tick } from 'svelte';
  import { formatRelativeTime } from '../format';
  import Icon from '../Icon.svelte';
  import TextShimmer from '../motion/TextShimmer.svelte';
  import MemoryDataPanel from './MemoryDataPanel.svelte';
  import MemoryToggle from './MemoryToggle.svelte';
  import {
    CATEGORIES,
    CATEGORY_LABELS,
    EMPTY_MEMORY_STATE,
    EVENT_KIND_LABELS,
    LOCKED_MEMORY_LABEL,
    PROFILE_SECTION_LABELS,
    PROFILE_SECTION_ORDER,
    SOURCE_LABELS,
    batchSummaryText,
    cleanupConflictsForDeletedMemories,
    conflictStaleReason,
    downloadText as defaultDownload,
    findSensitiveMemoryField,
    formatPercent,
    isMemoryLockedLocal,
    localDate,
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
    { key: 'archived', label: '不再使用' },
    { key: 'conflicts', label: '和之前不一致' },
    { key: 'profile', label: '画像' },
    { key: 'data', label: '高级' }
  ];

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

  // Manual create form (keeps the original 「写一条」 flow and the richer space form).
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

  let focused = '';
  let loadSeq = 0;

  // Keep the old MemoriesPane behavior: when opened with a course id, default the scope to it.
  $effect(() => {
    if (mode === 'space' && spaceId) {
      scope = spaceId;
      newScope = spaceId;
    } else {
      scope = spaceId || 'all';
      newScope = spaceId || '';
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
    return scope !== 'all' && scope !== 'global' ? scope : null;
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

  function unknownHint(section: keyof LearnerMemoryProfile['sections']): string {
    const known = profile?.unknown.find((note) => {
      if (section === 'identity') return note.includes('身份背景');
      if (section === 'goal') return note.includes('学习目标');
      if (section === 'preference') return note.includes('学习偏好');
      if (section === 'habit') return note.includes('学习习惯');
      if (section === 'confusion') return note.includes('易混');
      if (section === 'english') return note.includes('英语学习证据');
      return false;
    });
    return known ?? '暂无证据，保持留白';
  }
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
  let dataCount = $derived.by(() => {
    const events = current.events.filter((event) => matchesSpace(event.spaceId, effectiveScope)).length;
    const summaries = current.summaries.filter((summary) => matchesSpace(summary.spaceId, effectiveScope)).length;
    return events + summaries;
  });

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

  function tabCount(key: MemoryTabKey): number {
    if (key === 'confirmed') return confirmedCount;
    if (key === 'candidate') return candidateCount;
    if (key === 'archived') return archivedCount;
    if (key === 'conflicts') return conflictCount;
    if (key === 'profile') return profileItemCount;
    return dataCount;
  }

  function scopeLabel(memory: LongTermMemory): string {
    return memory.spaceId ? (spaceName.get(memory.spaceId) ?? '已删除的课程') : '全局';
  }

  function displayedTags(memory: LongTermMemory): string[] {
    return (memory.tags ?? []).filter((tag) => tag !== 'locked');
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

  async function focusMemoryEditInput(id: string) {
    await tick();
    document
      .getElementById(`mem-${id}`)
      ?.querySelector<HTMLTextAreaElement>('textarea[aria-label="记忆内容"]')
      ?.focus();
  }

  async function focusMemoryEditButton(id: string) {
    await tick();
    document
      .getElementById(`mem-${id}`)
      ?.querySelector<HTMLButtonElement>('[data-memory-action="edit"]')
      ?.focus();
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
    document
      .getElementById(`mem-${id}`)
      ?.querySelector<HTMLButtonElement>('[data-memory-action="forget"]')
      ?.focus();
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

  async function extractFromCourse() {
    const currentApi = api;
    const targetSpace = extractSpaceId;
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
        error = `已移入回收站，但有 ${Math.max(cleanup.failed, 1)} 条关联的不一致未能清理（${cleanup.errors[0] ?? '未知错误'}），请在「和之前不一致」页处理。`;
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
    if (candidateConflict(candidate.id)) {
      error = '这条待确认记忆和之前的记录不一致，请先在「和之前不一致」中处理。';
      notice = '';
      tab = 'conflicts';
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
    tab = memory.status === 'confirmed' ? 'confirmed' : memory.status === 'candidate' ? 'candidate' : 'archived';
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
</script>

<section class="memory-center" aria-label="学习记忆">
  {#if heading}
    <h2 class="mc-heading">{heading}</h2>
  {/if}

  {#if !api}
    <div class="v-empty tile-card unavailable" role="status">
      <strong>学习记忆暂不可用</strong>
      <p>
        {unavailableMessage ??
          '当前版本尚未提供本地记忆接口，暂时无法查看或整理记忆与行为数据。已有数据不会被修改。'}
      </p>
    </div>
  {:else if api}
    <section class="switch-card" class:is-off={!enabled} aria-label="学习记忆总开关">
      <div class="switch-text">
        <strong>{enabled ? 'AI 正在参考你的学习记忆' : '学习记忆已关闭'}</strong>
        <p>
          {#if enabled}
            Ice 会在本地记下学习行为和对话摘要，整理出待确认的记忆；你确认的记忆会用于伴学、规划和翻译。每次被用到都会记下时间。
          {:else}
            AI 现在不会读取任何一条记忆，也不会记录新的行为/对话摘要或自动整理。已有记忆和数据都还在，可随时查看、导出或删除。
          {/if}
        </p>
      </div>
      <MemoryToggle checked={enabled} label="让 AI 使用学习记忆" onchange={toggleEnabled} />
    </section>

    <div class="mc-hero">
      <div class="hero-actions">
        <button
          type="button"
          class="btn btn-primary btn-sm"
          disabled={consolidating || busy !== null || loading || !enabled}
          aria-busy={consolidating}
          title={!enabled ? '记忆功能已关闭，先开启自动记忆与整理' : '整理最近的学习行为与对话摘要'}
          onclick={runConsolidate}
        >
          <Icon name="sparkles" size={15} />
          {consolidating ? '整理中…' : '记忆整理'}
        </button>
        <button
          type="button"
          class="btn btn-sm"
          disabled={loading}
          aria-expanded={adding}
          onclick={() => (adding = !adding)}
        >
          <Icon name={adding ? 'minus' : 'plus'} size={14} />{adding ? '收起' : '写一条'}
        </button>
        {#if extractSpaceId}
          <button
            type="button"
            class="btn btn-sm"
            disabled={extracting || busy !== null || loading || !enabled || !hasAi}
            aria-busy={extracting}
            title={!hasAi
              ? '还没配好 AI，配置后才能从课程对话提炼记忆'
              : !enabled
                ? '记忆功能已关闭，先开启自动记忆与整理'
                : '从本课程的 Ice 对话里提炼值得记住的内容'}
            onclick={extractFromCourse}
          >
            <Icon name="sparkles" size={15} />
            {extracting ? '提炼中…' : '从本课程对话提炼记忆'}
          </button>
        {:else}
          <span class="v-hint extract-hint">先选一门课程后可提炼</span>
        {/if}
        {#if mode !== 'space' && api.analyzeLearnerMemories}
          <button
            type="button"
            class="btn btn-sm"
            disabled={extractingAll || busy !== null || loading || !enabled || !hasAi}
            aria-busy={extractingAll}
            title={!hasAi
              ? '还没配好 AI，配置后才能从全部对话提炼记忆'
              : !enabled
                ? '记忆功能已关闭，先开启自动记忆与整理'
                : '从英语教练、足迹提问与全局对话中提炼跨课程记忆'}
            onclick={extractFromAll}
          >
            <Icon name="sparkles" size={15} />
            {extractingAll ? '提炼中…' : '从全部对话提炼记忆'}
          </button>
        {/if}
        {#if api.organizeMemoriesWithAi}
          <button
            type="button"
            class="btn btn-sm"
            disabled={organizing || busy !== null || loading || !enabled || !hasAi}
            aria-busy={organizing}
            title={!hasAi
              ? '还没配好 AI，配置后才能使用 AI 整理记忆'
              : !enabled
                ? '记忆功能已关闭，先开启自动记忆与整理'
                : '让 AI 找出重复、更正与矛盾；只生成待确认记忆和不一致，不会直接改写已记住的记忆'}
            onclick={runOrganizeWithAi}
          >
            <Icon name="sparkles" size={15} />
            {organizing ? 'AI 整理中…' : 'AI 整理记忆'}
          </button>
        {/if}
      </div>
    </div>
    {#if !hasAi}
      <p class="v-hint extract-hint">
        还没配好 AI。可以用账号登录，也可以自己填 API Key；仍可手动录入与冲突检测
      </p>
    {/if}

    {#if consolidating || organizing}
      <p class="status-line">
        <TextShimmer text={organizing ? '正在让 AI 检查重复、更正与矛盾，结果马上出来…' : '正在整理行为与对话摘要，结果马上出来…'} />
      </p>
    {/if}

    {#if lastBatch && showLastBatchBanner && !consolidating}
      {@const batch = lastBatch}
      <div class="batch-banner" role="status">
        <span>{batchSummaryText(batch)}</span>
        <span class="banner-actions">
          {#if batch.candidateIds.length > 0}
            <button type="button" class="btn btn-sm btn-ghost" onclick={() => (tab = 'candidate')}>查看待确认</button>
          {/if}
          {#if batch.conflictIds.length > 0}
            <button type="button" class="btn btn-sm btn-ghost" onclick={() => (tab = 'conflicts')}>查看不一致</button>
          {/if}
          {#if canUndoLast}
            <button
              type="button"
              class="btn btn-sm"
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
            <span class="chip">{spaceName.get(spaceId ?? '') ?? '当前课程'}</span>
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
          <button type="button" class="btn btn-ghost btn-sm" onclick={() => (adding = false)}>取消</button>
        </div>
      </form>
    {/if}

    <div class="toolbar">
      <div class="v-tabs" role="tablist" aria-label="记忆分类">
        {#each TABS as item, index (item.key)}
          <button
            type="button"
            role="tab"
            id={`mc-tab-${item.key}`}
            aria-controls="mc-panel"
            aria-selected={tab === item.key}
            tabindex={tab === item.key ? 0 : -1}
            class="v-tab"
            onclick={() => (tab = item.key)}
            onkeydown={(event) => handleTabKeydown(event, index)}
          >
            {item.label}<small>{tabCount(item.key)}</small>
          </button>
        {/each}
      </div>
      {#if tab !== 'data'}
        {#if mode !== 'space'}
          <select
            class="v-input scope"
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
        {#if tab === 'confirmed' || tab === 'candidate' || tab === 'archived'}
          <select
            class="v-input cat-filter"
            value={category}
            onchange={(event) => (category = selectValue(event) as MemoryCategory | 'all')}
            aria-label="按分类筛选"
          >
            <option value="all">全部分类</option>
            {#each CATEGORIES as item (item)}
              <option value={item}>{CATEGORY_LABELS[item]}</option>
            {/each}
          </select>
        {/if}
        <input
          class="v-input search"
          type="search"
          placeholder="搜索记忆…"
          bind:value={query}
          aria-label="搜索记忆"
        />
      {/if}
    </div>

    <div id="mc-panel" class="panel" role="tabpanel" aria-labelledby={`mc-tab-${tab}`}>
      {#if loading && !rawState}
        <p class="v-hint">正在读取记忆数据…</p>
      {:else if loadError && !rawState}
        <div class="v-empty tile-card" role="alert">
          <strong>读取记忆数据失败</strong>
          <p>{loadError}</p>
          <button type="button" class="btn btn-sm" onclick={() => void loadState()}>重试</button>
        </div>
      {:else if tab === 'confirmed'}
        {#if visibleConfirmed.length === 0}
          <div class="v-empty">
            <strong>{confirmedCount > 0 ? '没有符合筛选条件的已记住记忆' : '还没有已记住的记忆'}</strong>
            {confirmedCount > 0
              ? '换个课程、分类或搜索关键词试试。'
              : '确认待确认的记忆或点「写一条」添加后，AI 会在伴学、规划和翻译时参考这些记忆。'}
          </div>
        {:else}
          <ul class="list">
            {#each visibleConfirmed as memory (memory.id)}
              {@render memoryCard(memory, 'confirmed')}
            {/each}
          </ul>
        {/if}
      {:else if tab === 'candidate'}
        {#if visibleIceCandidates.length === 0 && visibleStoreCandidates.length === 0}
          <div class="v-empty">
            <strong>{candidateCount > 0 ? '没有符合筛选条件的待确认记忆' : '暂无待确认的记忆'}</strong>
            {#if candidateCount > 0}
              换个课程、分类或搜索关键词试试。
            {:else if enabled}
              点击上方「记忆整理」把最近的学习行为与对话摘要整理成待确认的记忆，也可以点「写一条」自己添加，或在选中课程后点「从本课程对话提炼记忆」。
            {:else}
              记忆功能已关闭，开启后才可记录与整理待确认的记忆；已有待确认记忆仍可确认或不再使用。
            {/if}
          </div>
        {:else}
          {#if visibleIceCandidates.length > 0}
            <h3 class="group-title">整理出来的（{visibleIceCandidates.length}）</h3>
            <ul class="list">
              {#each visibleIceCandidates as candidate (candidate.id)}
                {@const conflict = candidateConflict(candidate.id)}
                {@const summary = summaryById.get(candidate.summaryId)}
                {@const events = summaryEvents(candidate)}
                {@const itemBusy = busy === `cand:${candidate.id}`}
                <li
                  id={`mem-cand-${candidate.id}`}
                  class="item tile-card"
                  class:is-conflict={Boolean(conflict)}
                >
                  <div class="meta">
                    <span class="chip cat">{CATEGORY_LABELS[candidate.category]}</span>
                    <span class="chip">{scopeLabel(candidate)}</span>
                    <span class="chip">{SOURCE_LABELS[candidate.sourceType] ?? candidate.sourceType}</span>
                    {#if conflict}<span class="chip warn">和之前不一致</span>{/if}
                  </div>
                  <p class="content">{candidate.content}</p>
                  {#if candidate.evidence}<p class="evidence">来源证据：{candidate.evidence}</p>{/if}
                  {#if summary || events.length > 0 || candidate.confidence !== undefined}
                    <details class="source-detail">
                      <summary>查看来源与细节</summary>
                      {#if candidate.confidence !== undefined}
                        <p class="source-line">置信度：{formatPercent(candidate.confidence)}</p>
                      {/if}
                      {#if summary}<p class="source-line">摘要：{summary.text}</p>{/if}
                      {#each events as event (event.id)}
                        <p class="source-line">
                          {EVENT_KIND_LABELS[event.kind]} · {CATEGORY_LABELS[event.category]} · {event.text}
                          <span class="muted">（{formatRelativeTime(event.createdAt)}）</span>
                        </p>
                      {/each}
                    </details>
                  {/if}
                  <p class="candidate-question">要不要记住这条？</p>
                  <div class="foot">
                    <span class="when">整理于 {formatRelativeTime(candidate.createdAt)}</span>
                    <span class="actions">
                      {#if conflict}
                        <button type="button" class="btn btn-sm" onclick={() => (tab = 'conflicts')}>
                          去处理不一致
                        </button>
                      {:else}
                        <button
                          type="button"
                          class="btn btn-primary btn-sm"
                          disabled={busy !== null}
                          onclick={() => confirmIceCandidate(candidate)}
                        >
                          {itemBusy ? '处理中…' : '记住'}
                        </button>
                      {/if}
                      <button
                        type="button"
                        class="btn btn-ghost btn-sm"
                        disabled={busy !== null}
                        onclick={() => undoBatch(candidate.batchId)}
                      >
                        {busy === `undo:${candidate.batchId}` ? '撤销中…' : '撤销这次整理'}
                      </button>
                    </span>
                  </div>
                </li>
              {/each}
            </ul>
          {/if}
          {#if visibleStoreCandidates.length > 0}
            <h3 class="group-title">其他待确认（{visibleStoreCandidates.length}）</h3>
            <ul class="list">
              {#each visibleStoreCandidates as memory (memory.id)}
                {@render memoryCard(memory, 'candidate')}
              {/each}
            </ul>
          {/if}
        {/if}
      {:else if tab === 'archived'}
        {#if visibleArchived.length === 0}
          <div class="v-empty">
            <strong>{archivedCount > 0 ? '没有符合筛选条件的不再使用的记忆' : '暂无不再使用的记忆'}</strong>
            {archivedCount > 0
              ? '换个课程、分类或搜索关键词试试。'
              : '不再让 AI 参考的记忆会放在这里，必要时可以重新启用。'}
          </div>
        {:else}
          <ul class="list">
            {#each visibleArchived as memory (memory.id)}
              {@render memoryCard(memory, 'archived')}
            {/each}
          </ul>
        {/if}
      {:else if tab === 'conflicts'}
        {#if visibleConflicts.length === 0 && visibleDetectedConflicts.length === 0 && visibleStaleConflicts.length === 0}
          <div class="v-empty">
            <strong>{conflictCount > 0 ? '没有符合筛选条件的不一致' : '没有待处理的不一致'}</strong>
            {conflictCount > 0
              ? '换个搜索关键词试试。'
              : '整理时如果新的说法和已有记忆对不上，会出现在这里，由你决定保留旧的、换成新的，还是都保留。'}
          </div>
        {:else}
          {#if visibleConflicts.length > 0}
            <h3 class="group-title">整理时发现的不一致（{visibleConflicts.length}）</h3>
            <div class="conflict-list">
              {#each visibleConflicts as conflict (conflict.id)}
                {@const existing = memoryById.get(conflict.existingMemoryId)}
                {@const candidate =
                  (conflict.candidateMemoryId ? candidateById.get(conflict.candidateMemoryId) : undefined) ??
                  (conflict.candidateMemoryId ? memoryById.get(conflict.candidateMemoryId) : undefined)}
                {@const existingLocked = existing ? isMemoryLockedLocal(existing) : false}
                {@const existingEvidenceText = conflict.existingEvidence ?? existing?.evidence}
                {@const candidateEvidenceText = conflict.candidateEvidence ?? candidate?.evidence}
                {@const existingTime = conflict.existingUpdatedAt ?? existing?.updatedAt}
                {@const candidateTime = conflict.candidateUpdatedAt ?? candidate?.updatedAt ?? conflict.detectedAt}
                <article class="conflict-card tile-card" data-conflict-id={conflict.id}>
                  <div class="conflict-top">
                    <span class="chip warn">和之前不一致</span>
                    <span class="conflict-reason">{conflict.reason}</span>
                    <span class="when">{formatRelativeTime(conflict.detectedAt)}</span>
                  </div>
                  <p class="conflict-question">和之前的记录不一致：保留旧的、换成新的，还是都保留？</p>
                  <div class="conflict-compare">
                    <div class="compare-side">
                      <div class="compare-label">
                        <span>
                          之前的记录（{existing?.status === 'confirmed'
                            ? '已记住'
                            : existing?.status === 'candidate'
                              ? '待确认'
                              : '状态未知'}）
                        </span>
                        {#if existingLocked}
                          <span class="chip lock" title={LOCKED_MEMORY_LABEL}>
                            <Icon name="pin" size={11} />{LOCKED_MEMORY_LABEL}
                          </span>
                        {/if}
                      </div>
                      <p>{conflict.existingContent}</p>
                      {#if existingTime}<p class="compare-meta">记录于 {localDate(existingTime)}</p>{/if}
                      {#if existingEvidenceText}<p class="evidence">依据：{existingEvidenceText}</p>{/if}
                    </div>
                    <div class="compare-side">
                      <div class="compare-label">
                        <span>新的说法</span>
                      </div>
                      <p>{conflict.candidateContent}</p>
                      {#if candidateTime}<p class="compare-meta">记录于 {localDate(candidateTime)}</p>{/if}
                      {#if candidateEvidenceText}<p class="evidence">依据：{candidateEvidenceText}</p>{/if}
                    </div>
                  </div>
                  {#if candidate?.confidence !== undefined}
                    <details class="source-detail">
                      <summary>技术细节</summary>
                      <p class="source-line">置信度：{formatPercent(candidate.confidence)}</p>
                    </details>
                  {/if}
                  {#if mergingConflictId === conflict.id}
                    <div class="merge-editor">
                      <textarea
                        class="v-input"
                        rows="3"
                        bind:value={mergeText}
                        aria-label="合并后的记忆内容"
                      ></textarea>
                      <div class="row end">
                        <button
                          type="button"
                          class="btn btn-primary btn-sm"
                          disabled={!mergeText.trim() || busy !== null || existingLocked}
                          onclick={() => resolveIceConflict(conflict, 'merge', mergeText.trim())}
                        >
                          确认合并
                        </button>
                        <button
                          type="button"
                          class="btn btn-ghost btn-sm"
                          onclick={() => cancelMerge(conflict.id)}
                        >
                          取消
                        </button>
                      </div>
                    </div>
                  {:else}
                    <div class="conflict-actions">
                      <button
                        type="button"
                        class="btn btn-sm"
                        disabled={busy !== null}
                        onclick={() => resolveIceConflict(conflict, 'keep_existing')}
                      >
                        保留旧的
                      </button>
                      <button
                        type="button"
                        class="btn btn-sm"
                        disabled={busy !== null || existingLocked}
                        title={existingLocked ? '旧的记录已锁定，请先解锁后再替换' : '换成新的说法'}
                        onclick={() => resolveIceConflict(conflict, 'replace')}
                      >
                        换成新的
                      </button>
                      <button
                        type="button"
                        class="btn btn-sm"
                        data-conflict-action="merge"
                        disabled={busy !== null || existingLocked}
                        title={existingLocked ? '旧的记录已锁定，请先解锁后再合并' : '编辑合并后的内容'}
                        onclick={() => startMerge(conflict)}
                      >
                        合并…
                      </button>
                      <button
                        type="button"
                        class="btn btn-ghost btn-sm"
                        disabled={busy !== null}
                        onclick={() => resolveIceConflict(conflict, 'keep_both')}
                      >
                        两条都保留
                      </button>
                    </div>
                  {/if}
                </article>
              {/each}
            </div>
          {/if}
          {#if visibleStaleConflicts.length > 0}
            <h3 class="group-title">已过时的不一致（{visibleStaleConflicts.length}）</h3>
            <p class="v-hint">
              这些不一致涉及的记忆已删除或变化，无法再选择保留旧的、换成新的或合并；可以清理还留有新说法的不一致。
            </p>
            <div class="conflict-list">
              {#each visibleStaleConflicts as conflict (conflict.id)}
                {@const staleReason = conflictStaleReason(conflict, memoryById, candidateById)}
                {@const candidateExists = Boolean(
                  conflict.candidateMemoryId &&
                    (candidateById.get(conflict.candidateMemoryId) ??
                      memoryById.get(conflict.candidateMemoryId))
                )}
                <article class="conflict-card tile-card is-stale" data-conflict-id={conflict.id}>
                  <div class="conflict-top">
                    <span class="chip warn">已过时</span>
                    <span class="conflict-reason">{conflict.reason}</span>
                    <span class="when">{formatRelativeTime(conflict.detectedAt)}</span>
                  </div>
                  <p class="stale-note">原因：{staleReason ?? '关联记忆已变化'}。这条不一致不再提供保留、替换或合并操作。</p>
                  <div class="conflict-compare">
                    <div class="compare-side">
                      <div class="compare-label"><span>之前的记录（已过时）</span></div>
                      <p>{conflict.existingContent}</p>
                    </div>
                    <div class="compare-side">
                      <div class="compare-label"><span>新的说法（已过时）</span></div>
                      <p>{conflict.candidateContent}</p>
                    </div>
                  </div>
                  {#if candidateExists}
                    <div class="conflict-actions">
                      <button
                        type="button"
                        class="btn btn-ghost btn-sm"
                        disabled={busy !== null}
                        onclick={() => cleanupStaleConflict(conflict)}
                      >
                        {busy === `stale:${conflict.id}` ? '清理中…' : '忽略并移除这条不一致'}
                      </button>
                    </div>
                  {:else}
                    <p class="stale-note">新的说法已不存在，无法通过界面清理这条不一致。</p>
                  {/if}
                </article>
              {/each}
            </div>
          {/if}
          {#if visibleDetectedConflicts.length > 0}
            <h3 class="group-title">重复或矛盾检查（{visibleDetectedConflicts.length}）</h3>
            <div class="conflict-list">
              {#each visibleDetectedConflicts as conflict (conflict.id)}
                {@const existingMemory = memoryById.get(conflict.existingMemoryId)}
                {@const candidateMemory = conflict.candidateMemoryId
                  ? memoryById.get(conflict.candidateMemoryId)
                  : undefined}
                {@const existingLocked = existingMemory ? isMemoryLockedLocal(existingMemory) : false}
                {@const candidateLocked = candidateMemory ? isMemoryLockedLocal(candidateMemory) : false}
                {@const existingEvidenceText = conflict.existingEvidence ?? existingMemory?.evidence}
                {@const candidateEvidenceText = conflict.candidateEvidence ?? candidateMemory?.evidence}
                {@const existingTime = conflict.existingUpdatedAt ?? existingMemory?.updatedAt}
                {@const candidateTime = conflict.candidateUpdatedAt ?? candidateMemory?.updatedAt}
                <article class="conflict-card tile-card">
                  <div class="conflict-top">
                    <span class="chip warn">
                      {conflict.conflictKind === 'contradiction' ? '说法矛盾' : '很像重复'}
                    </span>
                    <span class="conflict-reason">{conflict.reason}</span>
                    <span class="when">{formatRelativeTime(conflict.detectedAt)}</span>
                  </div>
                  <p class="conflict-question">这两条记忆意思有些重合：保留哪一条？</p>
                  <div class="conflict-compare">
                    <div class="compare-side">
                      <div class="compare-label">
                        <span>之前的记录（{existingMemory?.status === 'confirmed' ? '已记住' : '待确认'}）</span>
                        {#if existingLocked}
                          <span class="chip lock" title={LOCKED_MEMORY_LABEL}>
                            <Icon name="pin" size={11} />{LOCKED_MEMORY_LABEL}
                          </span>
                        {/if}
                      </div>
                      <p>{conflict.existingContent}</p>
                      {#if existingTime}<p class="compare-meta">记录于 {localDate(existingTime)}</p>{/if}
                      {#if existingEvidenceText}<p class="evidence">依据：{existingEvidenceText}</p>{/if}
                    </div>
                    <div class="compare-side">
                      <div class="compare-label">
                        <span>新的说法（{candidateMemory?.status === 'confirmed' ? '已记住' : '待确认'}）</span>
                        {#if candidateLocked}
                          <span class="chip lock" title={LOCKED_MEMORY_LABEL}>
                            <Icon name="pin" size={11} />{LOCKED_MEMORY_LABEL}
                          </span>
                        {/if}
                      </div>
                      <p>{conflict.candidateContent}</p>
                      {#if candidateTime}<p class="compare-meta">记录于 {localDate(candidateTime)}</p>{/if}
                      {#if candidateEvidenceText}<p class="evidence">依据：{candidateEvidenceText}</p>{/if}
                    </div>
                  </div>
                  <details class="source-detail">
                    <summary>技术细节</summary>
                    <p class="source-line">相似度：{formatPercent(conflict.similarity)}</p>
                  </details>
                  <div class="conflict-actions">
                    <button
                      type="button"
                      class="btn btn-sm"
                      disabled={busy !== null || candidateLocked || !conflict.candidateMemoryId}
                      title={candidateLocked ? '新的说法已锁定，请先解锁后再停用' : '保留旧的记录，新的说法移入「不再使用」'}
                      onclick={() => resolveDetectedConflict(conflict, 'existing')}
                    >
                      保留旧的
                    </button>
                    <button
                      type="button"
                      class="btn btn-sm"
                      disabled={busy !== null || existingLocked}
                      title={existingLocked ? '旧的记录已锁定，请先解锁后再停用' : '保留新的说法，旧的记录移入「不再使用」'}
                      onclick={() => resolveDetectedConflict(conflict, 'candidate')}
                    >
                      换成新的
                    </button>
                    <button
                      type="button"
                      class="btn btn-ghost btn-sm"
                      disabled={busy !== null}
                      onclick={() => resolveDetectedConflict(conflict, 'both')}
                    >
                      两条都保留
                    </button>
                  </div>
                </article>
              {/each}
            </div>
          {/if}
        {/if}
      {:else if tab === 'profile'}
        {#if !api.buildLearnerProfile}
          <div class="v-empty">
            <strong>暂无学习者画像</strong>
            <p>当前接口暂不支持生成画像；已确认的记忆与学习证据仍可正常查看。</p>
          </div>
        {:else if profileLoading && !profile}
          <p class="v-hint">正在根据已确认记忆与学习证据生成画像…</p>
        {:else if profile}
          <div class="profile-head">
            <p class="v-hint">
              画像由已确认的记忆与真实学习证据在本地生成，不调用 AI、不编造；没有证据的维度保持留白。
            </p>
            <button type="button" class="btn btn-sm" disabled={profileLoading} onclick={() => void loadProfile()}>
              {profileLoading ? '刷新中…' : '刷新画像'}
            </button>
          </div>
          {#if profile.insufficientEvidence}
            <p class="notice" role="status">证据还不足：先确认几条记忆，或完成一些英语练习，画像会更完整。</p>
          {/if}
          <div class="profile-grid">
            {#each PROFILE_SECTION_ORDER as section (section)}
              {@const items = profile.sections[section] ?? []}
              <section class="profile-card tile-card" data-profile-section={section}>
                <h3>{PROFILE_SECTION_LABELS[section]}</h3>
                {#if items.length > 0}
                  <ul>
                    {#each items as item, index (`${section}-${index}`)}
                      <li>
                        <p>{item.text}</p>
                        {#if item.evidence}<p class="evidence">依据：{item.evidence}</p>{/if}
                        <p class="compare-meta">
                          {item.scope === 'global' ? '全局' : (spaceName.get(item.spaceId ?? '') ?? '课程')} · {localDate(item.updatedAt)}
                        </p>
                      </li>
                    {/each}
                  </ul>
                {:else}
                  <p class="muted profile-blank">{unknownHint(section)}</p>
                {/if}
              </section>
            {/each}
          </div>
          {#if profile.unknown.length > 0}
            <details class="profile-unknown">
              <summary>尚未了解的维度（{profile.unknown.length}）</summary>
              <ul>
                {#each profile.unknown as note (note)}<li>{note}</li>{/each}
              </ul>
            </details>
          {/if}
        {:else}
          <div class="v-empty">
            <strong>暂时无法生成画像</strong>
            <p>可以稍后点「刷新画像」重试。</p>
          </div>
        {/if}
      {:else}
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
      {/if}
    </div>
  {/if}
</section>

{#snippet memoryCard(memory: LongTermMemory, kind: 'confirmed' | 'candidate' | 'archived')}
  {@const locked = isMemoryLockedLocal(memory)}
  {@const itemBusy = busy === `mem:${memory.id}`}
  {@const tags = displayedTags(memory)}
  <li
    id={`mem-${memory.id}`}
    class="item tile-card"
    class:is-locked={locked}
    class:is-focus={memory.id === focusId}
    class:is-archived={kind === 'archived'}
  >
    <div class="meta">
      <span class="chip cat">{CATEGORY_LABELS[memory.category]}</span>
      <span class="chip">{scopeLabel(memory)}</span>
      <span class="chip">{SOURCE_LABELS[memory.sourceType] ?? memory.sourceType}</span>
      {#if locked}<span class="chip lock" title={LOCKED_MEMORY_LABEL}><Icon name="pin" size={11} />{LOCKED_MEMORY_LABEL}</span>{/if}
      {#if kind === 'archived'}<span class="chip">不再使用</span>{/if}
    </div>

    {#if editingId === memory.id}
      <div class="edit">
        <textarea class="v-input" rows="3" bind:value={editText} aria-label="记忆内容"></textarea>
        <div class="row">
          <select
            class="v-input"
            value={editCategory}
            onchange={(event) => (editCategory = selectValue(event) as MemoryCategory)}
            aria-label="记忆分类"
          >
            {#each CATEGORIES as item (item)}
              <option value={item}>{CATEGORY_LABELS[item]}</option>
            {/each}
          </select>
          {#if mode !== 'space'}
            <select
              class="v-input"
              value={editScope}
              onchange={(event) => (editScope = selectValue(event))}
              aria-label="适用范围"
            >
              <option value="">全局（所有课程）</option>
              {#each spaces as space (space.id)}
                <option value={space.id}>只用于 {space.name}</option>
              {/each}
            </select>
          {/if}
          <button
            type="button"
            class="btn btn-primary btn-sm"
            disabled={!editText.trim() || busy !== null}
            onclick={() => saveEdit(memory)}
          >
            {itemBusy ? '保存中…' : '保存'}
          </button>
          <button type="button" class="btn btn-ghost btn-sm" onclick={() => cancelEdit(memory.id)}>
            取消
          </button>
        </div>
      </div>
    {:else}
      <p class="content">{memory.content}</p>
    {/if}

    {#if memory.evidence}<p class="evidence">依据：{memory.evidence}</p>{/if}
    {#if memory.sourceId || memory.confidence !== undefined}
      <details class="source-detail">
        <summary>技术细节</summary>
        {#if memory.confidence !== undefined}
          <p class="source-line">置信度：{formatPercent(memory.confidence)}</p>
        {/if}
        {#if memory.sourceId}<p class="source-line">来源记录：{memory.sourceId}</p>{/if}
      </details>
    {/if}
    {#if tags.length > 0}
      <div class="tag-row">
        {#each tags as tag (tag)}<span class="tag-chip">#{tag}</span>{/each}
      </div>
    {/if}

    <div class="foot">
      <span class="when">
        {#if memory.lastUsedAt}
          最近一次被 AI 用到：{formatRelativeTime(memory.lastUsedAt)} · 更新于 {formatRelativeTime(memory.updatedAt)}
        {:else if kind === 'confirmed'}
          还没被 AI 用到过 · 更新于 {formatRelativeTime(memory.updatedAt)}
        {:else}
          更新于 {formatRelativeTime(memory.updatedAt)}
        {/if}
      </span>
      <span class="actions">
        {#if editingId !== memory.id}
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            data-memory-action="edit"
            disabled={busy !== null}
            onclick={() => startEdit(memory)}
          >
            编辑
          </button>
        {/if}
        {#if kind !== 'confirmed'}
          <button
            type="button"
            class="btn btn-primary btn-sm"
            disabled={busy !== null}
            onclick={() => confirmStoreMemory(memory)}
          >
            {itemBusy ? '处理中…' : kind === 'archived' ? '重新启用' : '记住'}
          </button>
        {/if}
        {#if kind !== 'archived'}
          <button
            type="button"
            class="btn btn-sm"
            disabled={busy !== null}
            title={locked ? `已${LOCKED_MEMORY_LABEL}，点此解锁` : LOCKED_MEMORY_LABEL}
            onclick={() => toggleMemoryLock(memory, locked)}
          >
            <Icon name="pin" size={13} />{locked ? '解锁' : '锁定'}
          </button>
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            disabled={busy !== null || locked}
            title={locked ? '先解锁才能移入「不再使用」' : '不再让 AI 参考这条，移入「不再使用」'}
            onclick={() => archiveMemory(memory)}
          >
            不再使用
          </button>
        {/if}
        {#if confirmingDeleteId === memory.id && !locked}
          <span
            class="confirm-inline"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby={`forget-title-${memory.id}`}
            aria-describedby={`forget-desc-${memory.id}`}
          >
            <span id={`forget-title-${memory.id}`} class="visually-hidden">确认忘记这条记忆</span>
            <span id={`forget-desc-${memory.id}`} class="visually-hidden">忘记后将移入回收站，30 天内可以恢复。</span>
            <button
              type="button"
              class="btn btn-sm btn-danger"
              data-memory-action="confirm-forget"
              disabled={busy !== null}
              onclick={() => void forgetMemory(memory)}
            >
              <Icon name="trash" size={14} />{itemBusy ? '删除中…' : '确认忘记'}
            </button>
            <button
              type="button"
              class="btn btn-sm btn-ghost"
              data-memory-action="cancel-forget"
              onclick={() => cancelForget(memory.id)}
            >
              取消
            </button>
          </span>
        {:else}
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            data-memory-action="forget"
            aria-label="忘记这条记忆"
            title={locked ? '先解锁才能忘记' : '移入回收站，30 天内可恢复'}
            disabled={busy !== null || locked}
            onclick={() => startForget(memory)}
          >
            <Icon name="trash" size={14} />忘记
          </button>
        {/if}
      </span>
    </div>
  </li>
{/snippet}

<style>
  .memory-center { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
  .mc-heading { margin: 0; font-size: 14.5px; font-weight: 600; color: var(--ink-2); letter-spacing: 0.01em; }

  .unavailable { text-align: left; padding: 18px 20px; }
  .unavailable p { margin: 6px 0 0; font-size: 13px; line-height: 1.6; color: var(--ink-2); }

  .switch-card {
    display: flex;
    align-items: center;
    gap: 16px;
    flex-wrap: wrap;
    padding: 16px 18px;
    border-radius: 12px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
  }
  .switch-card.is-off { background: var(--paper); border-style: dashed; }
  .switch-text { flex: 1 1 240px; min-width: 0; }
  .switch-text strong { font-size: 15px; color: var(--ink); }
  .switch-text p { margin: 4px 0 0; font-size: 13px; color: var(--ink-2); line-height: 1.6; }

  .mc-hero {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 10px;
    flex-wrap: wrap;
  }
  .hero-actions { display: inline-flex; flex-wrap: wrap; gap: 6px; align-items: center; }
  .extract-hint { font-size: 12px; color: var(--ink-3); }
  .candidate-question, .conflict-question {
    margin: 0;
    font-size: 13px;
    font-weight: 600;
    color: var(--ink);
  }

  .chip {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 1px 8px;
    border-radius: 999px;
    font-size: 11.5px;
    color: var(--ink-2);
    background: var(--paper);
    border: 1px solid var(--rule);
    white-space: nowrap;
  }
  .chip.cat { color: var(--green-700); border-color: transparent; background: var(--primary-wash); }
  .chip.lock { color: var(--brass-ink, #1a56b8); border-color: transparent; background: var(--brass-wash, #eaf2ff); }
  .chip.warn { color: var(--danger); border-color: transparent; background: var(--danger-wash); }

  .status-line { margin: 0; font-size: 12.5px; color: var(--ink-2); }
  .batch-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    padding: 10px 14px;
    border-radius: 10px;
    border: 1px solid color-mix(in srgb, var(--color-cyan, #2b7fff) 35%, var(--rule));
    background: var(--primary-wash);
    font-size: 13px;
    color: var(--ink);
  }
  .banner-actions { display: inline-flex; flex-wrap: wrap; gap: 6px; }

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
    flex-shrink: 0;
  }

  .add-card {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px 14px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
  }
  .row { display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }
  .row.end { justify-content: flex-end; }
  .row select { width: auto; max-width: 220px; }
  .row .grow { flex: 1 1 180px; min-width: 0; }
  .checkbox-label { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--ink-2); cursor: pointer; }

  .toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .toolbar .v-tabs { flex: 1 1 auto; margin: 0; }
  .v-tab small { margin-left: 4px; font-size: 11px; color: var(--ink-3); }
  .scope { width: auto; max-width: 200px; }
  .cat-filter { width: auto; max-width: 160px; }
  .search { width: 180px; min-width: 0; flex: 1 1 140px; max-width: 240px; }

  .panel { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
  .group-title { margin: 8px 0 0; font-size: 13.5px; font-weight: 600; color: var(--ink); }

  .list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
  .item {
    padding: 12px 14px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    display: flex;
    flex-direction: column;
    gap: 6px;
    scroll-margin: 80px;
    min-width: 0;
  }
  .item.is-focus {
    border-color: var(--color-cyan, #4aa3c7);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-cyan, #4aa3c7) 25%, transparent);
  }
  .item.is-locked { border-left: 3px solid var(--brass, #b08a3e); }
  .item.is-archived { opacity: 0.92; }
  .item.is-conflict { border-color: color-mix(in srgb, var(--brass) 55%, var(--rule)); }

  .meta { display: flex; flex-wrap: wrap; gap: 6px; }
  .content { margin: 0; font-size: 14.5px; line-height: 1.6; color: var(--ink); overflow-wrap: anywhere; }
  .evidence {
    margin: 0;
    padding: 6px 10px;
    border-left: 2.5px solid var(--accent);
    background: var(--paper-2);
    border-radius: 0 7px 7px 0;
    font-size: 12.5px;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }
  .source-line { margin: 0; font-size: 12px; color: var(--ink-3); overflow-wrap: anywhere; }
  .muted { color: var(--ink-3); }
  .source-detail { font-size: 12.5px; color: var(--ink-2); min-width: 0; }
  .source-detail summary { cursor: pointer; font-weight: 600; color: var(--ink-2); padding: 2px 0; }
  .source-detail summary:focus-visible { outline: 2px solid var(--color-cyan, #2b7fff); outline-offset: 2px; border-radius: 4px; }
  .source-detail .source-line { margin-top: 4px; }

  .edit { display: flex; flex-direction: column; gap: 8px; }
  .foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
  .when { font-size: 12px; color: var(--ink-3); }
  .actions { display: inline-flex; flex-wrap: wrap; gap: 4px; align-items: center; }
  .confirm-inline { display: inline-flex; flex-wrap: wrap; gap: 4px; align-items: center; }
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }
  .tag-row { display: inline-flex; flex-wrap: wrap; gap: 5px; }
  .tag-chip {
    padding: 1px 7px;
    border-radius: 6px;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    font-size: 11px;
    color: var(--ink-2);
  }

  .conflict-list { display: flex; flex-direction: column; gap: 10px; }
  .conflict-card {
    border-color: color-mix(in srgb, var(--brass) 55%, var(--rule));
    background: color-mix(in srgb, var(--brass-wash) 45%, var(--card));
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
  }
  .conflict-card.is-stale { opacity: 0.88; border-style: dashed; }
  .stale-note { margin: 0; font-size: 12.5px; line-height: 1.55; color: var(--ink-2); overflow-wrap: anywhere; }
  .conflict-top { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 12.5px; }
  .conflict-reason { color: var(--ink-2); overflow-wrap: anywhere; }
  .conflict-compare { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .compare-side {
    padding: 10px 12px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--card);
    min-width: 0;
  }
  .compare-label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    flex-wrap: wrap;
    font-size: 11.5px;
    font-weight: 600;
    color: var(--ink-3);
    margin-bottom: 4px;
  }
  .compare-side p { margin: 0; font-size: 13px; color: var(--ink); line-height: 1.5; overflow-wrap: anywhere; }
  .conflict-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .merge-editor { display: flex; flex-direction: column; gap: 8px; }
  .compare-meta { margin: 4px 0 0; font-size: 11.5px; color: var(--ink-3); }
  .compare-side .compare-meta { margin: 4px 0 0; font-size: 11.5px; color: var(--ink-3); }
  .compare-side .evidence { margin-top: 6px; }

  .profile-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
  .profile-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .profile-card { display: flex; flex-direction: column; gap: 8px; padding: 12px 14px; min-width: 0; }
  .profile-card h3 { margin: 0; font-size: 13.5px; font-weight: 600; color: var(--ink); }
  .profile-card ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
  .profile-card li { display: flex; flex-direction: column; gap: 4px; padding-top: 8px; border-top: 1px solid var(--rule); }
  .profile-card li:first-child { padding-top: 0; border-top: 0; }
  .profile-card li p { margin: 0; font-size: 13.5px; line-height: 1.55; color: var(--ink); overflow-wrap: anywhere; }
  .profile-blank { margin: 0; font-size: 12.5px; line-height: 1.55; }
  .profile-unknown { font-size: 12.5px; color: var(--ink-2); }
  .profile-unknown summary { cursor: pointer; font-weight: 600; }
  .profile-unknown ul { margin: 6px 0 0; padding-left: 18px; display: flex; flex-direction: column; gap: 4px; }

  .memory-center :is(button, select, input, textarea):focus-visible {
    outline: 2px solid var(--color-cyan, #2b7fff);
    outline-offset: 2px;
  }

  @media (max-width: 720px) {
    .conflict-compare { grid-template-columns: 1fr; }
    .profile-grid { grid-template-columns: 1fr; }
  }
  @media (max-width: 480px) {
    .switch-card { padding: 12px; }
    .toolbar .v-tabs { flex: 1 1 100%; }
    .scope, .cat-filter, .search { width: 100%; max-width: 100%; flex: 1 1 100%; }
    .item { padding: 10px 12px; }
    .actions { width: 100%; }
  }

  @media (prefers-reduced-motion: reduce) {
    .memory-center :is(button, select, input, textarea, summary) { transition: none; }
  }
</style>
