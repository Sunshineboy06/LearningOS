<script lang="ts">
  import type { IceConversationUsage } from '../../../lib';
  import {
    formatTokenCount,
    formatUsageSeconds,
    formatUsageSpeed,
    type IceUsageContext
  } from './iceUsage';

  interface Props {
    usage?: IceConversationUsage | null;
    liveContext?: IceUsageContext | null;
    live?: boolean;
    startedAt?: number;
    class?: string;
  }

  let { usage, liveContext, live = false, startedAt, class: className = '' }: Props = $props();

  let now = $state(Date.now());
  $effect(() => {
    if (!live) return;
    now = Date.now();
    const timer = setInterval(() => {
      now = Date.now();
    }, 500);
    return () => clearInterval(timer);
  });

  let contextTokens = $derived(liveContext?.promptTokens ?? liveContext?.contextTokens ?? usage?.contextTokens);
  let contextWindow = $derived(liveContext?.contextWindow ?? usage?.contextWindow);
  let percent = $derived(
    contextTokens !== undefined && contextWindow && contextWindow > 0
      ? Math.min(999, Math.round((contextTokens / contextWindow) * 1000) / 10)
      : undefined
  );
  let meterWidth = $derived(percent === undefined ? 0 : Math.max(2, Math.min(100, percent)));

  let totalTokensText = $derived.by(() => {
    if (!usage) return '0';
    const { totalPromptTokens, totalCompletionTokens, totalTokens } = usage;
    if (totalPromptTokens !== undefined || totalCompletionTokens !== undefined) {
      const total = totalTokens ?? (totalPromptTokens ?? 0) + (totalCompletionTokens ?? 0);
      return `入 ${formatTokenCount(totalPromptTokens)} / 出 ${formatTokenCount(totalCompletionTokens)} / 共 ${formatTokenCount(total)}`;
    }
    if (totalTokens !== undefined) return `共 ${formatTokenCount(totalTokens)}`;
    return '—';
  });
  let speedText = $derived(formatUsageSpeed(usage?.outputTokensPerSec) || '—');
  let liveElapsed = $derived(live && startedAt ? Math.max(0, now - startedAt) : undefined);
</script>

<div class="ice-session-usage {className}" data-ice-session-usage role="status" aria-label="对话用量统计">
  <span class="session-item session-context" data-session-context>
    <span class="session-label">总上下文</span>
    {#if contextTokens !== undefined && contextWindow}
      <span class="session-meter" aria-hidden="true"><i style={`width:${meterWidth}%`}></i></span>
      <span class:is-high={(percent ?? 0) >= 70}>约 {formatTokenCount(contextTokens)} / {formatTokenCount(contextWindow)} · {percent ?? 0}%</span>
    {:else}
      <span class="session-muted">—</span>
    {/if}
  </span>
  <span class="session-sep" aria-hidden="true">·</span>
  <span class="session-item" data-session-tokens>总消耗 Token {totalTokensText}</span>
  <span class="session-sep" aria-hidden="true">·</span>
  <span class="session-item session-speed" data-session-speed>速率 {speedText}</span>
  {#if live}
    <span class="session-live" data-session-live>
      <span class="session-dot" aria-hidden="true"></span>生成中{#if liveElapsed !== undefined} · 已用时 {formatUsageSeconds(liveElapsed)}{/if}
    </span>
  {/if}
</div>

<style>
  .ice-session-usage {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 6px;
    min-width: 0;
    font-size: 10.5px;
    line-height: 1.5;
    color: var(--ink-3);
  }

  .session-item {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    white-space: nowrap;
  }

  .session-context {
    flex-wrap: wrap;
    white-space: normal;
  }

  .session-label {
    color: var(--ink-2);
    font-weight: 600;
  }

  .session-meter {
    display: inline-block;
    width: 42px;
    height: 4px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--rule) 72%, transparent);
    overflow: hidden;
    flex: none;
  }

  .session-meter i {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--green-700);
  }

  .is-high {
    color: var(--warn, #b45309);
  }

  .session-speed {
    color: var(--green-800);
    font-weight: 600;
  }

  .session-sep {
    color: var(--rule);
  }

  .session-muted {
    color: var(--ink-3);
  }

  .session-live {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--green-700);
    font-weight: 600;
  }

  .session-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--green-700);
    animation: session-pulse 1.1s ease-in-out infinite;
  }

  @keyframes session-pulse {
    0%, 100% { opacity: 0.35; transform: scale(0.85); }
    50% { opacity: 1; transform: scale(1); }
  }

  @media (prefers-reduced-motion: reduce) {
    .session-dot { animation: none; }
  }
</style>