<script lang="ts">
  import type { AgentTurnMetricsSummary } from '../../../lib';
  import {
    deriveIceUsage,
    formatTokenCount,
    formatUsageSeconds,
    type IceUsageContext
  } from './iceUsage';

  interface Props {
    metrics?: AgentTurnMetricsSummary | null;
    context?: IceUsageContext | null;
    live?: boolean;
    startedAt?: number;
    /** Per-answer line: show only first-token latency and total duration. */
    timingOnly?: boolean;
    /** Omit model/tool breakdown when an adjacent step trail already surfaces tool timing. */
    hideBreakdown?: boolean;
    class?: string;
  }

  let { metrics, context, live = false, startedAt, timingOnly = false, hideBreakdown = false, class: className = '' }: Props = $props();

  let now = $state(Date.now());
  $effect(() => {
    if (!live) return;
    now = Date.now();
    const timer = setInterval(() => {
      now = Date.now();
    }, 500);
    return () => clearInterval(timer);
  });

  let view = $derived(deriveIceUsage(metrics, context));
  let meterWidth = $derived(view.percent === undefined ? 0 : Math.max(2, Math.min(100, view.percent)));
  let liveElapsed = $derived(live && startedAt ? Math.max(0, now - startedAt) : undefined);
  let showTokens = $derived(!timingOnly && Boolean(metrics));
  let showContext = $derived(!timingOnly && view.contextTokens !== undefined && Boolean(view.contextWindow));
  let timingTitle = $derived([view.latencyText, view.totalText, view.breakdownText].filter(Boolean).join('；'));
</script>

{#if showContext || showTokens || live || (timingOnly && metrics)}
  <div
    class="ice-usage {className}"
    data-ice-usage
    data-usage-mode={timingOnly ? 'timing' : 'full'}
    title={timingOnly ? timingTitle : view.title}
    role="status"
    aria-label={(timingOnly ? timingTitle : view.title) || '生成状态'}
  >
    {#if timingOnly}
      <div class="usage-row">
        {#if metrics}
          {#if view.latencyText}
            <span class="usage-item" data-usage-latency>{view.latencyText}</span>
          {/if}
          {#if view.totalText}
            <span class="usage-item usage-muted" data-usage-total>{view.totalText}</span>
          {/if}
          {#if !hideBreakdown && view.breakdownText}
            <span class="usage-breakdown" data-usage-breakdown>
              <span class="usage-item" data-usage-model>{view.modelText}</span>
              <span class="usage-sep" aria-hidden="true">·</span>
              <span class="usage-item" data-usage-tool>{view.toolText}</span>
            </span>
          {/if}
        {:else if live}
          <span class="usage-item usage-live" data-usage-live>
            <span class="usage-dot" aria-hidden="true"></span>
            生成中{#if liveElapsed !== undefined} · 已用时 {formatUsageSeconds(liveElapsed)}{/if}
          </span>
        {/if}
      </div>
    {:else}
      <details class="usage-details" data-usage-details>
        <summary class="usage-summary">
          <span class="usage-summary-label">用量</span>
          {#if live && liveElapsed !== undefined}
            <span class="usage-item usage-live" data-usage-live>
              <span class="usage-dot" aria-hidden="true"></span>
              生成中 · 已用时 {formatUsageSeconds(liveElapsed)}
            </span>
          {/if}
        </summary>
        <div class="usage-row usage-details-body">
          {#if showContext}
            <span class="usage-context" data-usage-context>
              <span class="usage-label">上下文</span>
              <span class="usage-meter" aria-hidden="true"><i style={`width:${meterWidth}%`}></i></span>
              <span class="usage-value" class:is-high={(view.percent ?? 0) >= 70}>
                约 {formatTokenCount(view.contextTokens)} / {formatTokenCount(view.contextWindow)} · {view.percent ?? 0}%
              </span>
            </span>
          {/if}
          {#if showTokens}
            <span class="usage-item" data-usage-tokens>{view.tokenText}</span>
            {#if view.speedText}
              <span class="usage-item usage-speed" data-usage-speed>输出速率 {view.speedText}</span>
            {/if}
            {#if view.latencyText}
              <span class="usage-item">{view.latencyText}</span>
            {/if}
            {#if view.totalText}
              <span class="usage-item usage-muted">{view.totalText}</span>
            {/if}
            {#if view.breakdownText}
              <span class="usage-breakdown" data-usage-breakdown>
                <span class="usage-item" data-usage-model>{view.modelText}</span>
                <span class="usage-sep" aria-hidden="true">·</span>
                <span class="usage-item" data-usage-tool>{view.toolText}</span>
              </span>
            {/if}
          {:else if live}
            <span class="usage-item usage-live" data-usage-live>
              <span class="usage-dot" aria-hidden="true"></span>
              生成中{#if liveElapsed !== undefined} · 已用时 {formatUsageSeconds(liveElapsed)}{/if}
            </span>
          {/if}
        </div>
      </details>
    {/if}
  </div>
{/if}

<style>
  .ice-usage {
    padding: 4px 2px 0;
    font-size: 10.5px;
    line-height: 1.5;
    color: var(--ink-3);
    min-width: 0;
  }

  .usage-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 3px 9px;
    min-width: 0;
  }

  .usage-details {
    min-width: 0;
  }

  .usage-summary {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    padding: 1px 6px;
    border-radius: 99px;
    color: var(--ink-3);
    cursor: pointer;
    list-style: none;
    user-select: none;
  }

  .usage-summary::-webkit-details-marker { display: none; }
  .usage-summary:hover { background: var(--paper-2); color: var(--ink-2); }
  .usage-summary:focus-visible { outline: 2px solid var(--green-700); outline-offset: 1px; }
  .usage-details[open] .usage-summary { color: var(--ink-2); }
  .usage-summary-label { font-weight: 600; }
  .usage-details-body { padding-top: 3px; }

  .usage-context {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-wrap: wrap;
    min-width: 0;
  }

  .usage-label {
    color: var(--ink-2);
    font-weight: 600;
  }

  .usage-meter {
    display: inline-block;
    width: 46px;
    height: 4px;
    border-radius: 99px;
    background: color-mix(in srgb, var(--rule) 72%, transparent);
    overflow: hidden;
    flex: none;
  }

  .usage-meter i {
    display: block;
    height: 100%;
    border-radius: inherit;
    background: var(--green-700);
  }

  .usage-value.is-high {
    color: var(--warn, #b45309);
  }

  .usage-item {
    white-space: nowrap;
  }

  .usage-speed {
    color: var(--green-800);
    font-weight: 600;
  }

  .usage-muted {
    color: var(--ink-3);
  }

  .usage-breakdown {
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 2px 4px;
    min-width: 0;
    color: var(--ink-3);
    font-variant-numeric: tabular-nums;
  }

  .usage-sep {
    color: var(--ink-3);
  }

  .usage-live {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }

  .usage-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--green-700);
    animation: usage-pulse 1.1s ease-in-out infinite;
  }

  @keyframes usage-pulse {
    0%, 100% { opacity: 0.35; transform: scale(0.85); }
    50% { opacity: 1; transform: scale(1); }
  }

  @media (prefers-reduced-motion: reduce) {
    .usage-dot { animation: none; }
  }
</style>