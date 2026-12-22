<script lang="ts">
  import { tick } from 'svelte';
  import Icon from '../Icon.svelte';
  import { formatRelativeTime } from '../format';
  import MemoryToggle from './MemoryToggle.svelte';
  import {
    CATEGORY_LABELS,
    EVENT_KIND_LABELS,
    buildFilteredExport,
    buildJournalClearFilter,
    cleanupConflictsForDeletedMemories,
    downloadText as defaultDownload,
    filterMemoryEvents,
    filterMemorySummaries,
    isMemoryLockedLocal,
    journalClearTargets,
    localDate,
    matchesSpace,
    type ConflictCleanupResult,
    type DownloadText,
    type EventKindFilter,
    type MemoryCenterApi,
    type MemoryClearFilter,
    type MemoryClearScope,
    type MemoryDataFilter
  } from './memoryView';
  import type { IceMemoryState, StudySpace } from '../../lib';

  interface Props {
    api: MemoryCenterApi;
    memoryState: IceMemoryState;
    spaces: StudySpace[];
    enabled: boolean;
    mode: 'footprints' | 'space';
    fixedSpaceId?: string;
    download?: DownloadText;
    onToggleEnabled: () => void;
    onRefresh: () => Promise<void>;
    onChanged?: () => void;
  }

  let {
    api,
    memoryState,
    spaces,
    enabled,
    mode,
    fixedSpaceId,
    download = defaultDownload,
    onToggleEnabled,
    onRefresh,
    onChanged
  }: Props = $props();

  let kind = $state<EventKindFilter>('all');
  let date = $state('');
  let dataScope = $state('all');
  let query = $state('');
  let clearScope = $state<MemoryClearScope>('journal');
  let confirmingClear = $state(false);
  let busy = $state<string | null>(null);
  let notice = $state('');
  let error = $state('');
  let clearTriggerEl = $state<HTMLButtonElement | null>(null);
  let confirmClearEl = $state<HTMLButtonElement | null>(null);
  const MAX_ROWS = 60;

  let spaceName = $derived(new Map(spaces.map((space) => [space.id, space.name])));
  let effectiveSpace = $derived(mode === 'space' && fixedSpaceId ? fixedSpaceId : dataScope);
  let filter = $derived<MemoryDataFilter>({ kind, date, space: effectiveSpace, query });
  let filteredEvents = $derived(
    filterMemoryEvents(memoryState.events, filter).sort((a, b) => b.createdAt - a.createdAt)
  );
  let filteredSummaries = $derived(
    filterMemorySummaries(memoryState.summaries, memoryState.events, filter).sort((a, b) => b.createdAt - a.createdAt)
  );
  let shownEvents = $derived(filteredEvents.slice(0, MAX_ROWS));
  let shownSummaries = $derived(filteredSummaries.slice(0, MAX_ROWS));
  let batches = $derived([...memoryState.batches].sort((a, b) => b.createdAt - a.createdAt));
  let targetMemories = $derived(
    memoryState.memories.filter((memory) => matchesSpace(memory.spaceId, effectiveSpace))
  );
  let missingSpace = $derived(mode === 'space' && !fixedSpaceId);
  let memoryClearBlocked = $derived(missingSpace);
  let unlockedTargets = $derived(
    memoryClearBlocked ? [] : targetMemories.filter((memory) => !isMemoryLockedLocal(memory))
  );
  let lockedCount = $derived(targetMemories.length - unlockedTargets.length);

  // Journal clearing must never fall back to "all courses" while in space mode. Core's filter
  // cannot express "global only" (spaceId undefined means no space restriction), so that one
  // footprints view scope is disabled with an explicit hint instead of clearing the wrong rows.
  let journalUnsupported = $derived(missingSpace || (mode === 'footprints' && dataScope === 'global'));
  let journalNarrowed = $derived(kind !== 'all' || Boolean(date));
  let journalFilter = $derived<MemoryClearFilter | undefined>(
    journalUnsupported
      ? undefined
      : buildJournalClearFilter({
          spaceId: mode === 'space' ? fixedSpaceId ?? '' : dataScope === 'all' ? undefined : dataScope,
          kind,
          date
        })
  );
  let journalTargets = $derived(journalClearTargets(memoryState, journalFilter));
  let journalHasTarget = $derived(
    journalTargets.events.length > 0 ||
      journalTargets.summaries.length > 0 ||
      journalTargets.candidates.length > 0 ||
      journalTargets.conflicts.length > 0 ||
      journalTargets.batches.length > 0
  );
  let clearBlockedByScope = $derived(
    (journalUnsupported && (clearScope === 'journal' || clearScope === 'all')) ||
      (memoryClearBlocked && (clearScope === 'memories' || clearScope === 'all'))
  );
  let hasClearTarget = $derived(
    !clearBlockedByScope &&
      ((clearScope === 'journal' && journalHasTarget) ||
        (clearScope === 'memories' && unlockedTargets.length > 0) ||
        (clearScope === 'all' && (journalHasTarget || unlockedTargets.length > 0)))
  );

  let journalScopeLabel = $derived.by(() => {
    if (mode === 'space') {
      const name = fixedSpaceId ? spaceName.get(fixedSpaceId) : undefined;
      return fixedSpaceId ? `本课程${name ? `「${name}」` : ''}` : '当前课程';
    }
    if (dataScope === 'all') return '全部课程（含无课程范围条目）';
    if (dataScope === 'global') return '全局（无课程范围条目）';
    return `课程「${spaceName.get(dataScope) ?? '已删除的课程'}」`;
  });
  let memoryScopeLabel = $derived.by(() => {
    if (mode === 'space') {
      const name = fixedSpaceId ? spaceName.get(fixedSpaceId) : undefined;
      return fixedSpaceId ? `本课程${name ? `「${name}」` : ''}` : '当前课程';
    }
    if (dataScope === 'all') return '全部课程（含无课程范围条目）';
    if (dataScope === 'global') return '全局（无课程范围条目）';
    return `课程「${spaceName.get(dataScope) ?? '已删除的课程'}」`;
  });
  let journalOptionLabel = $derived(
    mode === 'space'
      ? '本课程的行为事件、对话摘要与整理记录（保留长期记忆）'
      : dataScope === 'all'
        ? '全部课程的行为事件、对话摘要与整理记录（保留长期记忆）'
        : dataScope === 'global'
          ? '行为事件、对话摘要与整理记录（保留长期记忆）'
          : `「${spaceName.get(dataScope) ?? '所选课程'}」的行为事件、对话摘要与整理记录（保留长期记忆）`
  );
  let memoryOptionLabel = $derived(
    mode === 'space'
      ? '本课程范围内的长期记忆（未锁定）'
      : dataScope === 'all'
        ? '全部课程范围内的长期记忆（未锁定）'
        : dataScope === 'global'
          ? '全局长期记忆（未锁定）'
          : `「${spaceName.get(dataScope) ?? '所选课程'}」范围内的长期记忆（未锁定）`
  );

  let clearScopeText = $derived.by(() => {
    const bits: string[] = [];
    if (clearScope === 'journal' || clearScope === 'all') {
      bits.push(
        `行为与摘要作用范围：${journalScopeLabel}${journalNarrowed ? '（按当前类型/日期筛选）' : ''}`
      );
    }
    if (clearScope === 'memories' || clearScope === 'all') {
      bits.push(`长期记忆作用范围：${memoryScopeLabel}`);
    }
    return `${bits.join('；')}。`;
  });

  let clearSummaryText = $derived.by(() => {
    const parts: string[] = [];
    if (clearScope === 'journal' || clearScope === 'all') {
      const targets = journalTargets;
      const prefix =
        !journalNarrowed && mode === 'footprints' && dataScope === 'all'
          ? '清除全部'
          : journalNarrowed
            ? `清除${journalScopeLabel}符合当前类型/日期筛选的`
            : `清除${journalScopeLabel}的`;
      parts.push(
        `${prefix} ${targets.events.length} 条行为/对话事件、${targets.summaries.length} 条摘要、${targets.candidates.length} 条候选、${targets.conflicts.length} 条冲突与 ${targets.batches.length} 个整理批次（长期记忆保留）`
      );
    }
    if (clearScope === 'memories' || clearScope === 'all') {
      parts.push(
        `把 ${unlockedTargets.length} 条未锁定长期记忆移入回收站（30 天内可恢复）${lockedCount > 0 ? `，并跳过 ${lockedCount} 条已锁定记忆` : ''}`
      );
    }
    return `${parts.join('；')}。`;
  });

  function selectValue(event: Event): string {
    return (event.currentTarget as HTMLSelectElement).value;
  }

  function timeLabel(timestamp: number): string {
    return `${localDate(timestamp)} · ${formatRelativeTime(timestamp)}`;
  }

  function eventScopeLabel(spaceId?: string): string {
    return spaceId ? (spaceName.get(spaceId) ?? '已删除的课程') : '全局';
  }

  async function exportAllData() {
    if (busy) return;
    busy = 'export-all';
    error = '';
    notice = '';
    try {
      const json = await api.exportAll();
      download(`learningos-memory-${localDate(Date.now())}.json`, json, 'application/json');
      notice = '已导出全部记忆与行为数据（JSON）。';
    } catch (err) {
      error = err instanceof Error ? err.message : '导出失败';
    } finally {
      busy = null;
    }
  }

  function exportFilteredData() {
    if (busy) return;
    error = '';
    notice = '';
    const content = buildFilteredExport(memoryState, filter);
    download(`learningos-memory-filter-${localDate(Date.now())}.json`, content, 'application/json');
    notice = `已导出当前筛选结果：${filteredEvents.length} 条事件、${filteredSummaries.length} 条摘要（JSON）。`;
  }

  async function openClearConfirm() {
    if (busy) return;
    confirmingClear = true;
    await tick();
    confirmClearEl?.focus();
  }

  async function cancelClear() {
    confirmingClear = false;
    await tick();
    clearTriggerEl?.focus();
  }

  async function restoreClearFocus() {
    await tick();
    if (clearTriggerEl && !clearTriggerEl.disabled) {
      clearTriggerEl.focus();
      return;
    }
    document.querySelector<HTMLSelectElement>('.data-panel select[aria-label="清除范围"]')?.focus();
  }

  $effect(() => {
    if (!confirmingClear) return;
    const handleKeydown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      void cancelClear();
    };
    window.addEventListener('keydown', handleKeydown);
    return () => window.removeEventListener('keydown', handleKeydown);
  });

  async function confirmClear() {
    if (busy || clearBlockedByScope) return;
    const scope = clearScope;
    const currentFilter = journalFilter;
    const targets = [...unlockedTargets];
    const skipped = lockedCount;
    const journalSelected = scope === 'journal' || scope === 'all';
    const memoriesSelected = scope === 'memories' || scope === 'all';
    busy = 'clear';
    error = '';
    notice = '';
    let journalCleared = false;
    let journalError = '';
    let deleted = 0;
    let failed = 0;
    const deletedIds: string[] = [];
    let cleanup: ConflictCleanupResult | null = null;
    try {
      if (journalSelected) {
        try {
          if (currentFilter) await api.clearJournal(currentFilter);
          else await api.clearJournal();
          journalCleared = true;
        } catch (err) {
          journalError = err instanceof Error ? err.message : '清除失败';
        }
      }
      if (memoriesSelected) {
        for (const memory of targets) {
          try {
            const ok = await api.deleteMemory(memory.id);
            if (ok === true) {
              deleted += 1;
              deletedIds.push(memory.id);
            } else {
              failed += 1;
            }
          } catch {
            failed += 1;
          }
        }
        if (deletedIds.length > 0) {
          cleanup = await cleanupConflictsForDeletedMemories(api, deletedIds);
        }
      }
      confirmingClear = false;
      try {
        await onRefresh();
      } catch (err) {
        error = err instanceof Error ? err.message : '刷新记忆数据失败';
      }
      if (journalCleared || deleted > 0) onChanged?.();
      const parts: string[] = [];
      const errors: string[] = [];
      if (journalSelected) {
        if (journalCleared) {
          parts.push('已清除行为事件、对话摘要与整理记录');
        } else {
          errors.push(`清除行为事件、对话摘要与整理记录失败：${journalError || '未知错误'}`);
        }
      }
      if (memoriesSelected) {
        if (deleted > 0) {
          parts.push(
            `已清除 ${deleted} 条长期记忆（移入回收站）${skipped > 0 ? `，跳过 ${skipped} 条锁定记忆` : ''}`
          );
        } else if (failed === 0 && skipped > 0) {
          parts.push(`跳过 ${skipped} 条锁定记忆`);
        }
        if (failed > 0) {
          if (deleted === 0 && skipped > 0) {
            errors.push(`有 ${failed} 条长期记忆未能清除（另跳过 ${skipped} 条锁定记忆）。`);
          } else {
            errors.push(`有 ${failed} 条长期记忆未能清除。`);
          }
        }
        if (cleanup && (cleanup.failed > 0 || cleanup.errors.length > 0)) {
          errors.push(
            `${deleted > 0 ? `已清除 ${deleted} 条长期记忆，但` : ''}有 ${Math.max(cleanup.failed, 1)} 条关联的整理冲突未能清理（${cleanup.errors[0] ?? '未知错误'}），请在「冲突」页处理失效冲突。`
          );
        } else if (cleanup && cleanup.rejected > 0) {
          parts.push(`已清理 ${cleanup.rejected} 条关联的整理候选与冲突`);
        }
      }
      notice = parts.length > 0 ? `${parts.join('；')}。` : '';
      error = errors.join(' ');
    } catch (err) {
      error = err instanceof Error ? err.message : '清除失败';
      notice = '';
    } finally {
      busy = null;
      confirmingClear = false;
      void restoreClearFocus();
    }
  }

  async function undoBatch(batchId: string) {
    if (busy) return;
    busy = `undo:${batchId}`;
    error = '';
    notice = '';
    try {
      const ok = await api.undoBatch(batchId);
      await onRefresh();
      if (ok) {
        notice = '已撤销该次整理：生成的候选与摘要已撤回。';
        onChanged?.();
      } else {
        error = '该批次无法撤销（可能已确认候选或已处理冲突）。';
      }
    } catch (err) {
      error = err instanceof Error ? err.message : '撤销批次失败';
      try {
        await onRefresh();
      } catch {
        /* loadState reports its own error */
      }
    } finally {
      busy = null;
    }
  }
</script>

<div class="data-panel">
  <section class="auto-card tile-card" aria-label="自动记忆与整理">
    <div class="auto-text">
      <strong>自动记忆与整理</strong>
      <p>
        与顶部总开关联动：开启时记录学习行为与对话事件并自动整理候选；关闭后不再记录、不自动也不手动整理。
        已有数据仍可查看、导出和清除。
      </p>
    </div>
    <MemoryToggle checked={enabled} label="自动记忆与整理" onchange={onToggleEnabled} />
  </section>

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

  <section class="filters-card tile-card" aria-label="行为与摘要筛选">
    <h3 class="group-title">行为与对话摘要</h3>
    <p class="v-hint">
      这些记录只保存在本机，用于整理候选记忆，不会上传。按类型、日期或课程筛选后可导出当前结果或全部数据。
    </p>
    <div class="filters" role="group" aria-label="行为与摘要筛选条件">
      <label class="filter-field">
        <span>类型</span>
        <select
          class="v-input"
          value={kind}
          onchange={(event) => (kind = selectValue(event) as EventKindFilter)}
          aria-label="按数据类型筛选"
        >
          <option value="all">全部类型</option>
          <option value="behavior">学习行为</option>
          <option value="conversation">对话事件</option>
        </select>
      </label>
      <label class="filter-field">
        <span>日期</span>
        <input class="v-input" type="date" bind:value={date} aria-label="按日期筛选" />
      </label>
      {#if mode !== 'space'}
        <label class="filter-field">
          <span>课程</span>
          <select
            class="v-input"
            value={dataScope}
            onchange={(event) => (dataScope = selectValue(event))}
            aria-label="按课程筛选行为数据"
          >
            <option value="all">全部课程</option>
            <option value="global">只看全局</option>
            {#each spaces as space (space.id)}
              <option value={space.id}>{space.name}</option>
            {/each}
          </select>
        </label>
      {/if}
      <label class="filter-field grow">
        <span>搜索</span>
        <input
          class="v-input"
          type="search"
          placeholder="搜索事件或摘要…"
          bind:value={query}
          aria-label="搜索行为与摘要"
        />
      </label>
    </div>
    <div class="counts-row">
      <span class="counts" role="status">
        当前筛选：{filteredEvents.length} 条事件 · {filteredSummaries.length} 条摘要
      </span>
      <span class="actions">
        <button type="button" class="btn btn-sm" disabled={busy !== null} onclick={exportAllData}>
          <Icon name="archive" size={14} />导出全部（JSON）
        </button>
        <button type="button" class="btn btn-sm" disabled={busy !== null} onclick={exportFilteredData}>
          <Icon name="archive" size={14} />导出当前筛选（JSON）
        </button>
      </span>
    </div>
  </section>

  <section class="records" aria-label="行为与对话事件">
    <h3 class="group-title">行为与对话事件（{filteredEvents.length}）</h3>
    {#if filteredEvents.length === 0}
      <p class="v-empty compact">
        <strong>没有符合条件的事件</strong>
        {memoryState.events.length === 0
          ? '开启自动记忆后，Ice 会把学习行为与对话事件记录在这里。'
          : '换个类型、日期、课程或关键词试试。'}
      </p>
    {:else}
      {#if filteredEvents.length > shownEvents.length}
        <p class="v-hint">仅显示最新 {shownEvents.length} 条，共 {filteredEvents.length} 条。</p>
      {/if}
      <ul class="event-list">
        {#each shownEvents as event (event.id)}
          <li class="event-item">
            <div class="meta">
              <span class="chip" class:kind-conversation={event.kind === 'conversation'}>
                {EVENT_KIND_LABELS[event.kind]}
              </span>
              <span class="chip cat">{CATEGORY_LABELS[event.category]}</span>
              <span class="chip">{eventScopeLabel(event.spaceId)}</span>
            </div>
            <p class="event-text">{event.text}</p>
            <p class="source-line">来源：{event.sourceId} · {timeLabel(event.createdAt)}</p>
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  <section class="records" aria-label="对话与行为摘要">
    <h3 class="group-title">对话与行为摘要（{filteredSummaries.length}）</h3>
    {#if filteredSummaries.length === 0}
      <p class="v-empty compact">
        <strong>没有符合条件的摘要</strong>
        {memoryState.summaries.length === 0
          ? '整理或记录达到阈值后，会把一段行为或对话压缩成结构化摘要。'
          : '换个类型、日期、课程或关键词试试。'}
      </p>
    {:else}
      {#if filteredSummaries.length > shownSummaries.length}
        <p class="v-hint">仅显示最新 {shownSummaries.length} 条，共 {filteredSummaries.length} 条。</p>
      {/if}
      <ul class="event-list">
        {#each shownSummaries as summary (summary.id)}
          <li class="event-item">
            <div class="meta">
              <span class="chip cat">摘要</span>
              <span class="chip">{eventScopeLabel(summary.spaceId)}</span>
              <span class="chip">引用 {summary.eventIds.length} 条事件</span>
            </div>
            <p class="event-text">{summary.text}</p>
            <p class="source-line">{timeLabel(summary.createdAt)}</p>
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  <section class="records" aria-label="整理批次">
    <h3 class="group-title">整理批次（{batches.length}）</h3>
    {#if batches.length === 0}
      <p class="v-hint">还没有整理记录。点击「记忆整理」后会在此显示生成条数，并可按批次撤销。</p>
    {:else}
      <ul class="batch-list">
        {#each batches as batch (batch.id)}
          <li class="batch-row">
            <span class="batch-time">{timeLabel(batch.createdAt)}</span>
            <span class="batch-counts">
              生成 {batch.candidateIds.length} 条候选 · 冲突 {batch.conflictIds.length} 处 · 摘要 {batch.summaryIds.length} 条
            </span>
            <button
              type="button"
              class="btn btn-sm"
              disabled={busy !== null}
              onclick={() => undoBatch(batch.id)}
            >
              {busy === `undo:${batch.id}` ? '撤销中…' : '撤销批次'}
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  </section>

  <section class="clear-section" aria-label="清除记忆数据">
    <h3 class="group-title">清除范围</h3>
    <p class="v-hint">
      清除前会再次确认。行为与对话摘要按当前课程范围及上方类型/日期筛选（若设置）清除；长期记忆按当前课程范围清除未锁定条目（移入回收站，30 天内可恢复）。
    </p>
    <div class="clear-row">
      <select
        class="v-input clear-select"
        value={clearScope}
        onchange={(event) => (clearScope = selectValue(event) as MemoryClearScope)}
        aria-label="清除范围"
      >
        <option value="journal">{journalOptionLabel}</option>
        <option value="memories">{memoryOptionLabel}</option>
        <option value="all">以上全部</option>
      </select>
      {#if !confirmingClear}
        <button
          bind:this={clearTriggerEl}
          type="button"
          class="btn btn-danger btn-sm"
          disabled={busy !== null || !hasClearTarget}
          title={!hasClearTarget
            ? clearBlockedByScope
              ? '当前筛选范围暂不支持清除行为记录'
              : '当前范围没有可清除的数据'
            : '选择范围后清除'}
          onclick={() => void openClearConfirm()}
        >
          <Icon name="trash" size={14} />清除…
        </button>
      {/if}
    </div>
    {#if clearBlockedByScope}
      <p class="v-hint warn-hint" role="status">
        {mode === 'space'
          ? '未确定当前课程，暂时无法清除行为事件、摘要或长期记忆。'
          : '当前课程筛选为“只看全局”：行为事件与摘要暂不支持只清除全局记录，请把课程筛选改为“全部课程”或具体课程后再清除。'}
      </p>
    {/if}
    {#if confirmingClear}
      <div
        class="confirm-box"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="memory-clear-title"
        aria-describedby="memory-clear-desc"
        tabindex="-1"
      >
        <h4 id="memory-clear-title" class="confirm-title">确认清除记忆数据</h4>
        <p id="memory-clear-desc">{clearScopeText} {clearSummaryText} 此操作不可撤销。</p>
        <div class="row end">
          <button
            bind:this={confirmClearEl}
            type="button"
            class="btn btn-sm btn-danger"
            disabled={busy !== null}
            onclick={confirmClear}
          >
            {busy === 'clear' ? '清除中…' : '确认清除'}
          </button>
          <button type="button" class="btn btn-sm btn-ghost" onclick={() => void cancelClear()}>
            取消
          </button>
        </div>
      </div>
    {/if}
  </section>
</div>

<style>
  .data-panel { display: flex; flex-direction: column; gap: 14px; min-width: 0; }

  .auto-card {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    flex-wrap: wrap;
    padding: 14px 16px;
  }
  .auto-text { flex: 1 1 240px; min-width: 0; }
  .auto-text strong { font-size: 14px; color: var(--ink); }
  .auto-text p { margin: 4px 0 0; font-size: 12.5px; line-height: 1.6; color: var(--ink-2); }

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
  .dismiss:focus-visible { outline: 2px solid var(--color-cyan, #2b7fff); outline-offset: 2px; }

  .filters-card { padding: 14px 16px; display: flex; flex-direction: column; gap: 10px; }
  .group-title { margin: 0; font-size: 13.5px; font-weight: 600; color: var(--ink); }
  .filters { display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-end; }
  .filter-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
  .filter-field > span { font-size: 11.5px; font-weight: 600; color: var(--ink-3); }
  .filter-field.grow { flex: 1 1 180px; }
  .filter-field :global(.v-input), .filter-field .v-input { min-width: 0; width: 100%; }
  .filter-field :global(select.v-input), .filter-field select.v-input { width: auto; max-width: 100%; }
  .counts-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
  }
  .counts { font-size: 12.5px; color: var(--ink-2); }
  .actions { display: inline-flex; flex-wrap: wrap; gap: 6px; }

  .records { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
  .event-list, .batch-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
  .event-item, .batch-row {
    padding: 10px 12px;
    border-radius: 10px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    min-width: 0;
  }
  .meta { display: flex; flex-wrap: wrap; gap: 5px; margin-bottom: 5px; }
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
  .chip.kind-conversation { color: var(--brass-ink, #1a56b8); background: var(--brass-wash, #eaf2ff); }
  .event-text { margin: 0; font-size: 13.5px; line-height: 1.55; color: var(--ink); overflow-wrap: anywhere; }
  .source-line { margin: 4px 0 0; font-size: 11.5px; color: var(--ink-3); overflow-wrap: anywhere; }
  .compact { padding: 14px 4px; }
  .v-hint { margin: 0; }

  .batch-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-wrap: wrap;
    font-size: 12.5px;
  }
  .batch-time { color: var(--ink-2); }
  .batch-counts { color: var(--ink-3); flex: 1 1 200px; min-width: 0; }

  .clear-section { display: flex; flex-direction: column; gap: 8px; }
  .clear-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .clear-select { flex: 1 1 220px; min-width: 0; max-width: 100%; }
  .warn-hint { color: var(--danger); }
  .confirm-box {
    padding: 12px 14px;
    border-radius: 10px;
    border: 1px solid color-mix(in srgb, var(--danger) 40%, var(--rule));
    background: var(--danger-wash);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .confirm-title { margin: 0; font-size: 13px; font-weight: 600; color: var(--ink); }
  .confirm-box p { margin: 0; font-size: 12.5px; line-height: 1.6; color: var(--ink); overflow-wrap: anywhere; }
  .row.end { display: flex; justify-content: flex-end; gap: 8px; flex-wrap: wrap; }

  .data-panel :is(button, select, input):focus-visible {
    outline: 2px solid var(--color-cyan, #2b7fff);
    outline-offset: 2px;
  }

  @media (max-width: 480px) {
    .filters-card, .auto-card { padding: 12px; }
    .filter-field, .filter-field.grow { flex: 1 1 100%; }
    .filter-field :global(select.v-input), .filter-field select.v-input { width: 100%; }
    .actions { width: 100%; }
    .actions :global(.btn), .actions .btn { flex: 1 1 auto; }
  }

  @media (prefers-reduced-motion: reduce) {
    .data-panel :is(button, select, input) { transition: none; }
  }
</style>
