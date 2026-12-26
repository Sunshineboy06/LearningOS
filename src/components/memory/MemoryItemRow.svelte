<script lang="ts">
  import Icon from '../Icon.svelte';
  import { formatRelativeTime } from '../format';
  import {
    CATEGORIES,
    CATEGORY_LABELS,
    EVENT_KIND_LABELS,
    LOCKED_MEMORY_LABEL,
    SOURCE_LABELS,
    formatPercent,
    isMemoryLockedLocal
  } from './memoryView';
  import type {
    IceMemoryCandidate,
    IceMemoryConflict,
    IceMemoryEvent,
    IceMemorySummary,
    LongTermMemory,
    MemoryCategory,
    StudySpace
  } from '../../lib';

  interface Props {
    kind: 'confirmed' | 'candidate' | 'archived' | 'ice-candidate';
    memory?: LongTermMemory;
    candidate?: IceMemoryCandidate;
    candidateConflict?: IceMemoryConflict;
    candidateSummary?: IceMemorySummary;
    candidateEvents?: IceMemoryEvent[];
    mode: 'footprints' | 'space';
    spaces: StudySpace[];
    scopeText: string;
    focusId?: string;
    busy: string | null;
    editingId: string | null;
    editText: string;
    editCategory: MemoryCategory;
    editScope: string;
    confirmingDeleteId: string | null;
    onEditTextChange: (value: string) => void;
    onEditCategoryChange: (value: MemoryCategory) => void;
    onEditScopeChange: (value: string) => void;
    onStartEdit: (memory: LongTermMemory) => void;
    onCancelEdit: (id: string) => void;
    onSaveEdit: (memory: LongTermMemory) => void;
    onConfirmStore: (memory: LongTermMemory) => void;
    onArchive: (memory: LongTermMemory) => void;
    onToggleLock: (memory: LongTermMemory, locked: boolean) => void;
    onStartForget: (memory: LongTermMemory) => void;
    onCancelForget: (id: string) => void;
    onForget: (memory: LongTermMemory) => void;
    onConfirmIceCandidate: (candidate: IceMemoryCandidate) => void;
    onUndoBatch: (batchId: string) => void;
    onJumpToConflict: (conflictId: string) => void;
  }

  let {
    kind,
    memory,
    candidate,
    candidateConflict,
    candidateSummary,
    candidateEvents = [],
    mode,
    spaces,
    scopeText,
    focusId,
    busy,
    editingId,
    editText,
    editCategory,
    editScope,
    confirmingDeleteId,
    onEditTextChange,
    onEditCategoryChange,
    onEditScopeChange,
    onStartEdit,
    onCancelEdit,
    onSaveEdit,
    onConfirmStore,
    onArchive,
    onToggleLock,
    onStartForget,
    onCancelForget,
    onForget,
    onConfirmIceCandidate,
    onUndoBatch,
    onJumpToConflict
  }: Props = $props();

  let actionsExpanded = $state(false);

  function selectValue(event: Event): string {
    return (event.currentTarget as HTMLSelectElement).value;
  }

  function displayedTags(item: LongTermMemory): string[] {
    return (item.tags ?? []).filter((tag) => tag !== 'locked');
  }

  let isEditing = $derived(Boolean(memory && editingId === memory.id));
  let isConfirmingForget = $derived(Boolean(memory && confirmingDeleteId === memory.id));
</script>

{#if kind === 'ice-candidate' && candidate}
  {@const itemBusy = busy === `cand:${candidate.id}`}
  <li
    id={`mem-cand-${candidate.id}`}
    class="archive-row is-candidate"
    class:is-conflict={Boolean(candidateConflict)}
  >
    <div class="row-top">
      <div class="meta-line">
        <span class="meta-cat">{CATEGORY_LABELS[candidate.category]}</span>
        <span class="meta-scope">{scopeText}</span>
        <span class="meta-source">{SOURCE_LABELS[candidate.sourceType] ?? candidate.sourceType}</span>
        {#if candidateConflict}
          <span class="meta-warn">和之前不一致</span>
        {/if}
      </div>
      <span class="when">整理于 {formatRelativeTime(candidate.createdAt)}</span>
    </div>

    <p class="content">{candidate.content}</p>
    {#if candidate.evidence}
      <p class="evidence">来源证据：{candidate.evidence}</p>
    {/if}

    {#if candidateSummary || candidateEvents.length > 0 || candidate.confidence !== undefined}
      <details class="source-detail">
        <summary>查看来源与细节</summary>
        {#if candidate.confidence !== undefined}
          <p class="source-line">置信度：{formatPercent(candidate.confidence)}</p>
        {/if}
        {#if candidateSummary}
          <p class="source-line">摘要：{candidateSummary.text}</p>
        {/if}
        {#each candidateEvents as event (event.id)}
          <p class="source-line">
            {EVENT_KIND_LABELS[event.kind]} / {CATEGORY_LABELS[event.category]}：{event.text}
            <span class="muted">（{formatRelativeTime(event.createdAt)}）</span>
          </p>
        {/each}
      </details>
    {/if}

    <div class="row-foot">
      <span class="candidate-prompt">要不要记住这条？</span>
      <span class="row-actions">
        {#if candidateConflict}
          <button
            type="button"
            class="quiet-btn is-accent"
            onclick={() => onJumpToConflict(candidateConflict.id)}
          >
            去处理不一致
          </button>
        {:else}
          <button
            type="button"
            class="btn btn-primary btn-sm"
            disabled={busy !== null}
            onclick={() => onConfirmIceCandidate(candidate)}
          >
            {itemBusy ? '处理中…' : '记住'}
          </button>
        {/if}
        <button
          type="button"
          class="quiet-btn"
          disabled={busy !== null}
          onclick={() => onUndoBatch(candidate.batchId)}
        >
          {busy === `undo:${candidate.batchId}` ? '撤销中…' : '撤销这次整理'}
        </button>
      </span>
    </div>
  </li>
{:else if memory}
  {@const locked = isMemoryLockedLocal(memory)}
  {@const itemBusy = busy === `mem:${memory.id}`}
  {@const tags = displayedTags(memory)}
  <li
    id={`mem-${memory.id}`}
    class="archive-row"
    class:is-locked={locked}
    class:is-focus={memory.id === focusId}
    class:is-archived={kind === 'archived'}
    class:is-candidate={kind === 'candidate'}
  >
    <div class="row-top">
      <div class="meta-line">
        <span class="meta-cat">{CATEGORY_LABELS[memory.category]}</span>
        <span class="meta-scope">{scopeText}</span>
        <span class="meta-source">{SOURCE_LABELS[memory.sourceType] ?? memory.sourceType}</span>
        {#if locked}
          <span class="meta-lock" title={LOCKED_MEMORY_LABEL}>
            <Icon name="pin" size={11} />{LOCKED_MEMORY_LABEL}
          </span>
        {/if}
        {#if kind === 'archived'}
          <span class="meta-muted">不再使用</span>
        {/if}
      </div>

      {#if kind === 'confirmed' && !isEditing && !isConfirmingForget}
        <button
          type="button"
          class="more-trigger"
          data-memory-action="more"
          aria-expanded={actionsExpanded}
          aria-label="更多操作"
          title="编辑、锁定或移入不再使用"
          onclick={() => (actionsExpanded = !actionsExpanded)}
        >
          {actionsExpanded ? '收起' : '操作'}
        </button>
      {/if}
    </div>

    {#if isEditing}
      <div class="edit-form">
        <textarea
          class="v-input"
          rows="3"
          value={editText}
          oninput={(event) => onEditTextChange((event.currentTarget as HTMLTextAreaElement).value)}
          aria-label="记忆内容"
        ></textarea>
        <div class="edit-row">
          <select
            class="v-input"
            value={editCategory}
            onchange={(event) => onEditCategoryChange(selectValue(event) as MemoryCategory)}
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
              onchange={(event) => onEditScopeChange(selectValue(event))}
              aria-label="适用范围"
            >
              <option value="">全局（所有课程）</option>
              {#each spaces as space (space.id)}
                <option value={space.id}>只用于 {space.name}</option>
              {/each}
            </select>
          {/if}
          <span class="edit-btns">
            <button
              type="button"
              class="btn btn-primary btn-sm"
              disabled={!editText.trim() || busy !== null}
              onclick={() => onSaveEdit(memory)}
            >
              {itemBusy ? '保存中…' : '保存'}
            </button>
            <button
              type="button"
              class="quiet-btn"
              onclick={() => onCancelEdit(memory.id)}
            >
              取消
            </button>
          </span>
        </div>
      </div>
    {:else}
      <p class="content">{memory.content}</p>
    {/if}

    {#if memory.evidence}
      <p class="evidence">依据：{memory.evidence}</p>
    {/if}

    {#if tags.length > 0}
      <div class="tag-row">
        {#each tags as tag (tag)}
          <span class="tag-text">#{tag}</span>
        {/each}
      </div>
    {/if}

    <div class="row-foot">
      <div class="foot-left">
        <span class="when">
          {#if memory.lastUsedAt}
            最近一次被 AI 用到：{formatRelativeTime(memory.lastUsedAt)} · 更新于 {formatRelativeTime(memory.updatedAt)}
          {:else if kind === 'confirmed'}
            还没被 AI 用到过 · 更新于 {formatRelativeTime(memory.updatedAt)}
          {:else}
            更新于 {formatRelativeTime(memory.updatedAt)}
          {/if}
        </span>
        {#if memory.sourceId || memory.confidence !== undefined}
          <details class="source-detail inline-detail">
            <summary>技术细节</summary>
            {#if memory.confidence !== undefined}
              <p class="source-line">置信度：{formatPercent(memory.confidence)}</p>
            {/if}
            {#if memory.sourceId}
              <p class="source-line">来源记录：{memory.sourceId}</p>
            {/if}
          </details>
        {/if}
      </div>

      {#if isConfirmingForget && !locked}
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
            onclick={() => onForget(memory)}
          >
            <Icon name="trash" size={14} />{itemBusy ? '删除中…' : '确认忘记'}
          </button>
          <button
            type="button"
            class="quiet-btn"
            data-memory-action="cancel-forget"
            onclick={() => onCancelForget(memory.id)}
          >
            取消
          </button>
        </span>
      {:else if kind === 'confirmed'}
        {#if actionsExpanded}
          <span class="row-actions is-drawer">
            {#if !isEditing}
              <button
                type="button"
                class="quiet-btn"
                data-memory-action="edit"
                disabled={busy !== null}
                onclick={() => onStartEdit(memory)}
              >
                编辑
              </button>
            {/if}
            <button
              type="button"
              class="quiet-btn"
              disabled={busy !== null}
              title={locked ? `已${LOCKED_MEMORY_LABEL}，点此解锁` : LOCKED_MEMORY_LABEL}
              onclick={() => onToggleLock(memory, locked)}
            >
              <Icon name="pin" size={12} />{locked ? '解锁' : '锁定'}
            </button>
            <button
              type="button"
              class="quiet-btn"
              disabled={busy !== null || locked}
              title={locked ? '先解锁才能移入「不再使用」' : '不再让 AI 参考这条，移入「不再使用」'}
              onclick={() => onArchive(memory)}
            >
              不再使用
            </button>
            <button
              type="button"
              class="quiet-btn is-danger"
              data-memory-action="forget"
              aria-label="忘记这条记忆"
              title={locked ? '先解锁才能忘记' : '移入回收站，30 天内可恢复'}
              disabled={busy !== null || locked}
              onclick={() => onStartForget(memory)}
            >
              <Icon name="trash" size={13} />忘记
            </button>
          </span>
        {/if}
      {:else if kind === 'candidate'}
        <span class="row-actions">
          <button
            type="button"
            class="btn btn-primary btn-sm"
            disabled={busy !== null}
            onclick={() => onConfirmStore(memory)}
          >
            {itemBusy ? '处理中…' : '记住'}
          </button>
          {#if !isEditing}
            <button
              type="button"
              class="quiet-btn"
              data-memory-action="edit"
              disabled={busy !== null}
              onclick={() => onStartEdit(memory)}
            >
              编辑
            </button>
          {/if}
          <button
            type="button"
            class="quiet-btn"
            disabled={busy !== null || locked}
            title={locked ? '先解锁才能移入「不再使用」' : '不再让 AI 参考这条'}
            onclick={() => onArchive(memory)}
          >
            不再使用
          </button>
          <button
            type="button"
            class="quiet-btn is-danger"
            data-memory-action="forget"
            aria-label="忘记这条记忆"
            title={locked ? '先解锁才能忘记' : '移入回收站，30 天内可恢复'}
            disabled={busy !== null || locked}
            onclick={() => onStartForget(memory)}
          >
            忘记
          </button>
        </span>
      {:else if kind === 'archived'}
        <span class="row-actions">
          <button
            type="button"
            class="quiet-btn is-accent"
            disabled={busy !== null}
            onclick={() => onConfirmStore(memory)}
          >
            {itemBusy ? '处理中…' : '重新启用'}
          </button>
          {#if !isEditing}
            <button
              type="button"
              class="quiet-btn"
              data-memory-action="edit"
              disabled={busy !== null}
              onclick={() => onStartEdit(memory)}
            >
              编辑
            </button>
          {/if}
          <button
            type="button"
            class="quiet-btn is-danger"
            data-memory-action="forget"
            aria-label="忘记这条记忆"
            title={locked ? '先解锁才能忘记' : '移入回收站，30 天内可恢复'}
            disabled={busy !== null || locked}
            onclick={() => onStartForget(memory)}
          >
            忘记
          </button>
        </span>
      {/if}
    </div>
  </li>
{/if}

<style>
  .archive-row {
    padding: 15px 18px;
    border-radius: 12px;
    background: var(--glass-fill, rgba(255, 255, 255, 0.72));
    border: 1px solid var(--glass-edge, rgba(255, 255, 255, 0.85));
    display: flex;
    flex-direction: column;
    gap: 8px;
    scroll-margin: 80px;
    min-width: 0;
    transition: background-color 180ms ease, border-color 180ms ease;
  }
  .archive-row:hover {
    background: var(--glass-fill-hover, rgba(255, 255, 255, 0.86));
  }
  .archive-row.is-focus {
    border-color: var(--color-cyan, #2b7fff);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--color-cyan, #2b7fff) 22%, transparent);
  }
  .archive-row.is-locked {
    border-left: 3px solid var(--green-700, #1e57a8);
  }
  .archive-row.is-archived {
    background: color-mix(in srgb, var(--glass-fill, rgba(255, 255, 255, 0.72)) 68%, transparent);
    opacity: 0.9;
  }
  .archive-row.is-conflict {
    border-color: color-mix(in srgb, var(--phase-sunset-accent, #d9705a) 40%, var(--glass-edge));
  }

  .row-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }
  .meta-line {
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    font-size: 12px;
    color: var(--ink-3);
  }
  .meta-cat {
    font-weight: 600;
    color: var(--green-700);
    background: color-mix(in srgb, var(--primary-wash) 78%, transparent);
    padding: 1px 8px;
    border-radius: 999px;
  }
  .meta-scope { color: var(--ink-2); }
  .meta-source { color: var(--ink-3); }
  .meta-lock {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    color: var(--green-700);
    font-weight: 500;
  }
  .meta-warn {
    color: var(--phase-sunset-accent, #b5543e);
    background: color-mix(in srgb, var(--phase-sunset-accent, #d9705a) 12%, transparent);
    padding: 1px 8px;
    border-radius: 999px;
    font-weight: 500;
  }
  .meta-muted { color: var(--ink-3); }

  .more-trigger {
    background: transparent;
    border: none;
    padding: 3px 8px;
    border-radius: 6px;
    font-size: 12px;
    color: var(--ink-3);
    cursor: pointer;
    transition: background-color 140ms ease, color 140ms ease;
  }
  .more-trigger:hover {
    background: color-mix(in srgb, var(--ink) 6%, transparent);
    color: var(--ink);
  }

  .content {
    margin: 0;
    font-size: 15px;
    line-height: 1.65;
    color: var(--ink);
    overflow-wrap: anywhere;
  }
  .evidence {
    margin: 0;
    padding: 5px 10px;
    border-left: 2px solid color-mix(in srgb, var(--accent, #2b7fff) 55%, transparent);
    background: color-mix(in srgb, var(--paper, #edf3f9) 55%, transparent);
    border-radius: 0 6px 6px 0;
    font-size: 12.5px;
    line-height: 1.6;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }
  .tag-row {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .tag-text {
    font-size: 11.5px;
    color: var(--ink-3);
  }

  .row-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    padding-top: 2px;
  }
  .foot-left {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 10px;
    min-width: 0;
  }
  .when { font-size: 12px; color: var(--ink-3); }
  .candidate-prompt { font-size: 12.5px; font-weight: 500; color: var(--ink-2); }

  .source-detail {
    font-size: 12px;
    color: var(--ink-3);
    min-width: 0;
  }
  .source-detail summary {
    cursor: pointer;
    color: var(--ink-3);
    user-select: none;
  }
  .source-detail summary:hover { color: var(--ink-2); }
  .source-line { margin: 4px 0 0; font-size: 12px; color: var(--ink-3); overflow-wrap: anywhere; }
  .muted { color: var(--ink-3); }

  .row-actions {
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px;
  }
  .row-actions.is-drawer {
    padding: 2px 4px;
    border-radius: 8px;
    background: color-mix(in srgb, var(--paper, #edf3f9) 65%, transparent);
  }

  .quiet-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    background: transparent;
    border: none;
    padding: 4px 9px;
    border-radius: 7px;
    font-size: 12.5px;
    font-weight: 500;
    color: var(--ink-2);
    cursor: pointer;
    transition: background-color 140ms ease, color 140ms ease;
  }
  .quiet-btn:hover:not(:disabled) {
    background: color-mix(in srgb, var(--ink) 6%, transparent);
    color: var(--ink);
  }
  .quiet-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
  .quiet-btn.is-accent {
    color: var(--green-700);
    font-weight: 600;
  }
  .quiet-btn.is-accent:hover:not(:disabled) {
    background: var(--primary-wash);
  }
  .quiet-btn.is-danger:hover:not(:disabled) {
    color: var(--danger);
    background: var(--danger-wash);
  }

  .edit-form { display: flex; flex-direction: column; gap: 8px; }
  .edit-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .edit-row select { width: auto; max-width: 220px; }
  .edit-btns { display: inline-flex; align-items: center; gap: 6px; margin-left: auto; }

  .confirm-inline {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: center;
  }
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

  @media (max-width: 480px) {
    .archive-row { padding: 12px 14px; }
    .row-actions { width: 100%; justify-content: flex-end; }
  }
  @media (prefers-reduced-motion: reduce) {
    .archive-row, .more-trigger, .quiet-btn { transition: none; }
  }
</style>
