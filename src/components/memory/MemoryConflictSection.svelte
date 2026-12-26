<script lang="ts">
  import Icon from '../Icon.svelte';
  import { formatRelativeTime } from '../format';
  import {
    LOCKED_MEMORY_LABEL,
    conflictStaleReason,
    formatPercent,
    isMemoryLockedLocal,
    localDate,
    type MemoryConflictResolution
  } from './memoryView';
  import type {
    IceMemoryCandidate,
    IceMemoryConflict,
    LongTermMemory,
    MemoryConflictDetail
  } from '../../lib';

  interface Props {
    actionableConflicts: IceMemoryConflict[];
    staleConflicts: IceMemoryConflict[];
    detectedConflicts: MemoryConflictDetail[];
    memoryById: ReadonlyMap<string, LongTermMemory>;
    candidateById: ReadonlyMap<string, IceMemoryCandidate>;
    busy: string | null;
    mergingConflictId: string | null;
    mergeText: string;
    onMergeTextChange: (value: string) => void;
    onResolveIceConflict: (
      conflict: IceMemoryConflict,
      resolution: MemoryConflictResolution,
      content?: string
    ) => void;
    onStartMerge: (conflict: IceMemoryConflict) => void;
    onCancelMerge: (conflictId: string) => void;
    onCleanupStale: (conflict: IceMemoryConflict) => void;
    onResolveDetected: (
      conflict: MemoryConflictDetail,
      choice: 'existing' | 'candidate' | 'both'
    ) => void;
  }

  let {
    actionableConflicts,
    staleConflicts,
    detectedConflicts,
    memoryById,
    candidateById,
    busy,
    mergingConflictId,
    mergeText,
    onMergeTextChange,
    onResolveIceConflict,
    onStartMerge,
    onCancelMerge,
    onCleanupStale,
    onResolveDetected
  }: Props = $props();

  let totalVisible = $derived(
    actionableConflicts.length + staleConflicts.length + detectedConflicts.length
  );
</script>

{#if totalVisible > 0}
  <section class="conflict-section" aria-label="和之前不一致">
    <div class="section-head">
      <h3 class="section-title">和之前不一致（{totalVisible}）</h3>
      <p class="section-note">新的说法与已有记录对不上，由你决定保留旧的、换成新的，或两者都留。</p>
    </div>

    {#if actionableConflicts.length > 0}
      <div class="conflict-list">
        {#each actionableConflicts as conflict (conflict.id)}
          {@const existing = memoryById.get(conflict.existingMemoryId)}
          {@const candidate =
            (conflict.candidateMemoryId ? candidateById.get(conflict.candidateMemoryId) : undefined) ??
            (conflict.candidateMemoryId ? memoryById.get(conflict.candidateMemoryId) : undefined)}
          {@const existingLocked = existing ? isMemoryLockedLocal(existing) : false}
          {@const existingEvidenceText = conflict.existingEvidence ?? existing?.evidence}
          {@const candidateEvidenceText = conflict.candidateEvidence ?? candidate?.evidence}
          {@const existingTime = conflict.existingUpdatedAt ?? existing?.updatedAt}
          {@const candidateTime = conflict.candidateUpdatedAt ?? candidate?.updatedAt ?? conflict.detectedAt}
          <article class="conflict-card" data-conflict-id={conflict.id}>
            <div class="conflict-top">
              <span class="conflict-tag">和之前不一致</span>
              <span class="conflict-reason">{conflict.reason}</span>
              <span class="when">{formatRelativeTime(conflict.detectedAt)}</span>
            </div>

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
                    <span class="lock-mark" title={LOCKED_MEMORY_LABEL}>
                      <Icon name="pin" size={11} />{LOCKED_MEMORY_LABEL}
                    </span>
                  {/if}
                </div>
                <p class="side-text">{conflict.existingContent}</p>
                {#if existingTime}<p class="compare-meta">记录于 {localDate(existingTime)}</p>{/if}
                {#if existingEvidenceText}<p class="evidence">依据：{existingEvidenceText}</p>{/if}
              </div>

              <div class="compare-side is-new">
                <div class="compare-label">
                  <span>新的说法</span>
                </div>
                <p class="side-text">{conflict.candidateContent}</p>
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
                  value={mergeText}
                  oninput={(event) => onMergeTextChange((event.currentTarget as HTMLTextAreaElement).value)}
                  aria-label="合并后的记忆内容"
                ></textarea>
                <div class="merge-actions">
                  <button
                    type="button"
                    class="btn btn-primary btn-sm"
                    disabled={!mergeText.trim() || busy !== null || existingLocked}
                    onclick={() => onResolveIceConflict(conflict, 'merge', mergeText.trim())}
                  >
                    确认合并
                  </button>
                  <button
                    type="button"
                    class="quiet-btn"
                    onclick={() => onCancelMerge(conflict.id)}
                  >
                    取消
                  </button>
                </div>
              </div>
            {:else}
              <div class="conflict-actions">
                <button
                  type="button"
                  class="quiet-btn is-strong"
                  disabled={busy !== null}
                  onclick={() => onResolveIceConflict(conflict, 'keep_existing')}
                >
                  保留旧的
                </button>
                <button
                  type="button"
                  class="quiet-btn is-strong"
                  disabled={busy !== null || existingLocked}
                  title={existingLocked ? '旧的记录已锁定，请先解锁后再替换' : '换成新的说法'}
                  onclick={() => onResolveIceConflict(conflict, 'replace')}
                >
                  换成新的
                </button>
                <button
                  type="button"
                  class="quiet-btn"
                  data-conflict-action="merge"
                  disabled={busy !== null || existingLocked}
                  title={existingLocked ? '旧的记录已锁定，请先解锁后再合并' : '编辑合并后的内容'}
                  onclick={() => onStartMerge(conflict)}
                >
                  合并…
                </button>
                <button
                  type="button"
                  class="quiet-btn"
                  disabled={busy !== null}
                  onclick={() => onResolveIceConflict(conflict, 'keep_both')}
                >
                  两条都保留
                </button>
              </div>
            {/if}
          </article>
        {/each}
      </div>
    {/if}

    {#if detectedConflicts.length > 0}
      <div class="sub-group">
        <h4 class="sub-title">重复或矛盾检查（{detectedConflicts.length}）</h4>
        <div class="conflict-list">
          {#each detectedConflicts as conflict (conflict.id)}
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
            <article class="conflict-card" data-conflict-id={conflict.id}>
              <div class="conflict-top">
                <span class="conflict-tag">
                  {conflict.conflictKind === 'contradiction' ? '说法矛盾' : '很像重复'}
                </span>
                <span class="conflict-reason">{conflict.reason}</span>
                <span class="when">{formatRelativeTime(conflict.detectedAt)}</span>
              </div>
              <div class="conflict-compare">
                <div class="compare-side">
                  <div class="compare-label">
                    <span>之前的记录（{existingMemory?.status === 'confirmed' ? '已记住' : '待确认'}）</span>
                    {#if existingLocked}
                      <span class="lock-mark" title={LOCKED_MEMORY_LABEL}>
                        <Icon name="pin" size={11} />{LOCKED_MEMORY_LABEL}
                      </span>
                    {/if}
                  </div>
                  <p class="side-text">{conflict.existingContent}</p>
                  {#if existingTime}<p class="compare-meta">记录于 {localDate(existingTime)}</p>{/if}
                  {#if existingEvidenceText}<p class="evidence">依据：{existingEvidenceText}</p>{/if}
                </div>
                <div class="compare-side is-new">
                  <div class="compare-label">
                    <span>新的说法（{candidateMemory?.status === 'confirmed' ? '已记住' : '待确认'}）</span>
                    {#if candidateLocked}
                      <span class="lock-mark" title={LOCKED_MEMORY_LABEL}>
                        <Icon name="pin" size={11} />{LOCKED_MEMORY_LABEL}
                      </span>
                    {/if}
                  </div>
                  <p class="side-text">{conflict.candidateContent}</p>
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
                  class="quiet-btn is-strong"
                  disabled={busy !== null || candidateLocked || !conflict.candidateMemoryId}
                  title={candidateLocked ? '新的说法已锁定，请先解锁后再停用' : '保留旧的记录，新的说法移入「不再使用」'}
                  onclick={() => onResolveDetected(conflict, 'existing')}
                >
                  保留旧的
                </button>
                <button
                  type="button"
                  class="quiet-btn is-strong"
                  disabled={busy !== null || existingLocked}
                  title={existingLocked ? '旧的记录已锁定，请先解锁后再停用' : '保留新的说法，旧的记录移入「不再使用」'}
                  onclick={() => onResolveDetected(conflict, 'candidate')}
                >
                  换成新的
                </button>
                <button
                  type="button"
                  class="quiet-btn"
                  disabled={busy !== null}
                  onclick={() => onResolveDetected(conflict, 'both')}
                >
                  两条都保留
                </button>
              </div>
            </article>
          {/each}
        </div>
      </div>
    {/if}

    {#if staleConflicts.length > 0}
      <div class="sub-group">
        <h4 class="sub-title">已过时的不一致（{staleConflicts.length}）</h4>
        <p class="section-note">
          这些不一致涉及的记忆已删除或变化，不再提供保留、替换或合并操作。
        </p>
        <div class="conflict-list">
          {#each staleConflicts as conflict (conflict.id)}
            {@const staleReason = conflictStaleReason(conflict, memoryById, candidateById)}
            {@const candidateExists = Boolean(
              conflict.candidateMemoryId &&
                (candidateById.get(conflict.candidateMemoryId) ??
                  memoryById.get(conflict.candidateMemoryId))
            )}
            <article class="conflict-card is-stale" data-conflict-id={conflict.id}>
              <div class="conflict-top">
                <span class="conflict-tag">已过时</span>
                <span class="conflict-reason">{conflict.reason}</span>
                <span class="when">{formatRelativeTime(conflict.detectedAt)}</span>
              </div>
              <p class="stale-note">原因：{staleReason ?? '关联记忆已变化'}。</p>
              <div class="conflict-compare">
                <div class="compare-side">
                  <div class="compare-label"><span>之前的记录（已过时）</span></div>
                  <p class="side-text">{conflict.existingContent}</p>
                </div>
                <div class="compare-side">
                  <div class="compare-label"><span>新的说法（已过时）</span></div>
                  <p class="side-text">{conflict.candidateContent}</p>
                </div>
              </div>
              {#if candidateExists}
                <div class="conflict-actions">
                  <button
                    type="button"
                    class="quiet-btn"
                    disabled={busy !== null}
                    onclick={() => onCleanupStale(conflict)}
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
      </div>
    {/if}
  </section>
{/if}

<style>
  .conflict-section {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 16px 18px;
    border-radius: 14px;
    background: color-mix(in srgb, var(--phase-dawn-base, #f8f1ee) 52%, var(--glass-fill, rgba(255, 255, 255, 0.72)));
    border: 1px solid color-mix(in srgb, var(--phase-sunset-accent, #d9705a) 22%, var(--glass-edge));
  }
  .section-head {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }
  .section-title {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--ink);
  }
  .section-note {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--ink-2);
  }

  .sub-group { display: flex; flex-direction: column; gap: 8px; }
  .sub-title { margin: 4px 0 0; font-size: 13px; font-weight: 600; color: var(--ink-2); }

  .conflict-list { display: flex; flex-direction: column; gap: 10px; }
  .conflict-card {
    padding: 14px 16px;
    border-radius: 11px;
    background: var(--glass-fill, rgba(255, 255, 255, 0.76));
    border: 1px solid var(--glass-edge, rgba(255, 255, 255, 0.88));
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 0;
    scroll-margin: 80px;
  }
  .conflict-card.is-stale {
    opacity: 0.86;
    border-style: dashed;
  }

  .conflict-top {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    font-size: 12px;
  }
  .conflict-tag {
    color: var(--phase-sunset-accent, #b5543e);
    background: color-mix(in srgb, var(--phase-sunset-accent, #d9705a) 12%, transparent);
    padding: 1px 8px;
    border-radius: 999px;
    font-weight: 600;
  }
  .conflict-reason { color: var(--ink-2); overflow-wrap: anywhere; }
  .when { color: var(--ink-3); margin-left: auto; }

  .conflict-compare {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }
  .compare-side {
    padding: 10px 12px;
    border-radius: 9px;
    background: color-mix(in srgb, var(--paper, #edf3f9) 55%, transparent);
    min-width: 0;
  }
  .compare-side.is-new {
    background: color-mix(in srgb, var(--primary-wash, #e6f0fe) 48%, transparent);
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
  .lock-mark {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    color: var(--green-700);
    font-weight: 500;
  }
  .side-text {
    margin: 0;
    font-size: 13.5px;
    line-height: 1.55;
    color: var(--ink);
    overflow-wrap: anywhere;
  }
  .compare-meta {
    margin: 5px 0 0;
    font-size: 11.5px;
    color: var(--ink-3);
  }
  .evidence {
    margin: 6px 0 0;
    padding: 4px 8px;
    border-left: 2px solid color-mix(in srgb, var(--accent, #2b7fff) 50%, transparent);
    font-size: 12px;
    line-height: 1.5;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  .stale-note {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }
  .source-detail { font-size: 12px; color: var(--ink-3); }
  .source-detail summary { cursor: pointer; user-select: none; }
  .source-line { margin: 4px 0 0; font-size: 12px; color: var(--ink-3); }

  .conflict-actions {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-wrap: wrap;
  }
  .merge-editor { display: flex; flex-direction: column; gap: 8px; }
  .merge-actions { display: flex; justify-content: flex-end; align-items: center; gap: 6px; }

  .quiet-btn {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    background: transparent;
    border: none;
    padding: 5px 10px;
    border-radius: 7px;
    font-size: 12.5px;
    font-weight: 500;
    color: var(--ink-2);
    cursor: pointer;
    transition: background-color 140ms ease, color 140ms ease;
  }
  .quiet-btn.is-strong {
    color: var(--ink);
    background: color-mix(in srgb, var(--ink) 5%, transparent);
  }
  .quiet-btn:hover:not(:disabled) {
    background: color-mix(in srgb, var(--ink) 9%, transparent);
    color: var(--ink);
  }
  .quiet-btn:disabled {
    opacity: 0.42;
    cursor: not-allowed;
  }

  @media (max-width: 720px) {
    .conflict-compare { grid-template-columns: 1fr; }
  }
  @media (prefers-reduced-motion: reduce) {
    .quiet-btn { transition: none; }
  }
</style>
