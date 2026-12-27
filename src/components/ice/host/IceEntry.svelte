<script lang="ts">
  import type IceHost from './IceHost.svelte';
  import Icon from '../../Icon.svelte';

  let { host, compact = false }: { host?: ReturnType<typeof IceHost>; compact?: boolean } = $props();
  let state = $derived(host?.entryState());
  let action = $derived(state?.open ? '收起 Ice' : '呼出 Ice');
  let status = $derived(state?.phase === 'running' ? `第 ${state.stepIndex} 步 · ${state.stepLabel}`
    : state?.phase === 'done' ? `已完成 ${state.stepCount} 步`
    : state?.phase === 'error' ? `未完成 · ${state.stepLabel}` : '');
</script>

<button type="button" class="ice-entry" class:compact data-ice-entry
  aria-label={status ? `${action}，${status}` : action} title={status || action}
  aria-expanded={state?.open ?? false} aria-busy={state?.phase === 'running'}
  data-step-phase={state?.phase} onclick={() => host?.togglePanel()}>
  <Icon name="question" size={compact ? 17 : 18} />
  {#if !compact}
    <span>{action}{#if status}<small data-ice-step>{status}</small>{/if}</span>
  {/if}
</button>

<style>
  .ice-entry {
    display: flex;
    align-items: center;
    gap: 13px;
    width: 100%;
    min-height: 42px;
    padding: 8px 13px;
    margin-block: 2px;
    border-radius: 9px;
    color: var(--ink-2);
    text-align: left;
    font-size: 14px;
  }
  .ice-entry:hover {
    color: var(--ink);
    background: var(--nav-hover);
  }
  .ice-entry[aria-expanded='true'] {
    background: var(--primary-wash);
    color: var(--green-700);
    font-weight: 600;
  }
  span { min-width: 0; }
  small {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    font-weight: 400;
    color: var(--ink-3);
  }
  .ice-entry.compact {
    width: 36px;
    height: 36px;
    min-height: 36px;
    margin-block: 0;
    justify-content: center;
    padding: 0;
    border-radius: 50%;
  }
  .ice-entry.compact:hover {
    background: color-mix(in srgb, var(--paper-2) 70%, transparent);
  }
  @media (max-width: 900px) {
    .ice-entry:not(.compact) {
      width: auto;
      height: 36px;
      min-height: 36px;
      padding: 10px;
      margin-block: 0;
    }
    span { display: none; }
  }
</style>
