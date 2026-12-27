<script lang="ts">
  import { getDataBackendStatus, onDataBackendChanged } from '../lib/light';

  // Shown while a fresh browser/port fills IndexedDB from LearningOS-Data (core-V2), then a short
  // confirmation. Nothing renders when the local service is unused.
  let hydration = $state<{ done: number; total: number } | null>(null);
  let finished = $state(0);
  let hideTimer: ReturnType<typeof setTimeout> | undefined;

  async function refresh() {
    let next: { done: number; total: number } | null = null;
    try {
      next = (await getDataBackendStatus()).hydration ?? null;
    } catch {
      return;
    }
    if (next) {
      clearTimeout(hideTimer);
      finished = 0;
    } else if (hydration) {
      finished = hydration.total;
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => (finished = 0), 4000);
    }
    hydration = next;
  }

  $effect(() => {
    void refresh();
    const off = onDataBackendChanged(() => void refresh());
    return () => {
      off();
      clearTimeout(hideTimer);
    };
  });

  let percent = $derived(hydration && hydration.total > 0 ? Math.min(100, Math.round((hydration.done / hydration.total) * 100)) : 0);
</script>

{#if hydration}
  <div class="hydration" role="status" aria-live="polite">
    <span class="spinner" aria-hidden="true"></span>
    <span class="text">
      正在从本地数据目录恢复资料
      {#if hydration.total > 0}<span class="count">{hydration.done} / {hydration.total} 条</span>{/if}
      <span class="hint">恢复完成前，列表和统计可能还不全。</span>
    </span>
    <progress max={Math.max(1, hydration.total)} value={hydration.done} aria-label="恢复进度 {percent}%"></progress>
  </div>
{:else if finished > 0}
  <div class="hydration is-done" role="status" aria-live="polite">
    <span class="text">已从本地数据目录恢复 {finished} 条资料。</span>
  </div>
{/if}

<style>
  .hydration {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px 12px;
    margin: 0 0 14px;
    padding: 10px 14px;
    border: 1px solid var(--accent-soft);
    border-radius: var(--radius-card);
    background: var(--accent-wash);
    color: var(--ink);
    font-size: 13.5px;
  }
  .hydration.is-done { border-color: var(--success); background: var(--success-wash); color: var(--success); }
  .text { flex: 1 1 260px; min-width: 0; }
  .count { margin-left: 6px; font-variant-numeric: tabular-nums; color: var(--ink-2); }
  .hint { display: block; font-size: 12.5px; color: var(--ink-3); margin-top: 2px; }
  progress { flex: 0 1 220px; height: 6px; accent-color: var(--accent); }
  .spinner {
    width: 14px;
    height: 14px;
    flex: none;
    border-radius: 50%;
    border: 2px solid var(--accent-soft);
    border-top-color: var(--accent);
    animation: spin 0.9s linear infinite;
  }
  @keyframes spin { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) { .spinner { animation: none; } }
</style>
