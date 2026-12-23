<script lang="ts">
  import Icon from '../../Icon.svelte';
  import { AnimatedList } from '../../motion';
  import type { IceToolStep } from '../../../lib';
  import {
    formatIceDuration,
    iceDetailText,
    iceStepArgsText,
    iceStepCounts,
    iceStepResultText,
    iceStepStatusLabel,
    iceStepSummary
  } from './iceSteps';

  interface Props {
    steps: IceToolStep[];
    /** Thinking/reasoning text captured from reasoning models for this turn. */
    reasoning?: string;
    /** True while the surrounding turn is still running. */
    running?: boolean;
    defaultOpen?: boolean;
    class?: string;
  }

  let { steps, reasoning = '', running = false, defaultOpen = false, class: className = '' }: Props = $props();

  let userOpen = $state<boolean | null>(null);
  let counts = $derived(iceStepCounts(steps));
  let hasProblem = $derived(counts.error > 0 || counts.cancelled > 0);
  let autoOpen = $derived(defaultOpen || running || hasProblem);
  let open = $derived(userOpen ?? autoOpen);
  let reasoningText = $derived.by(() => {
    const raw = reasoning ?? '';
    return raw.trim() ? iceDetailText(raw, 24000) : '';
  });
  let hasContent = $derived(steps.length > 0 || reasoningText.length > 0);

  // Reset manual overrides whenever the automatic (running/problem) state changes, so a turn
  // that opened the trail while running also collapses again once it finishes.
  $effect(() => {
    void autoOpen;
    userOpen = null;
  });

  function onToggle(event: Event) {
    const target = event.currentTarget as HTMLDetailsElement;
    userOpen = target.open;
  }
</script>

{#if hasContent}
  <details
    class="ice-step-trail {className}"
    data-ice-step-trail
    data-running={running ? 'true' : 'false'}
    open={open}
    ontoggle={onToggle}
  >
    <summary class="ice-step-summary">
      <span class="step-summary-icon" aria-hidden="true">
        {#if counts.running > 0 || (running && reasoningText && !counts.total)}
          <span class="step-spin"></span>
        {:else if hasProblem}
          <Icon name="question" size={12} />
        {:else}
          <Icon name="check" size={12} />
        {/if}
      </span>
      <span class="step-summary-text">
        {#if counts.total > 0}
          {#if counts.running > 0}
            正在调用能力 · 已完成 {counts.done}/{counts.total} 步
          {:else if hasProblem}
            执行步骤 · {counts.done}/{counts.total} 完成{#if counts.error > 0} · {counts.error} 步未完成{/if}{#if counts.cancelled > 0} · {counts.cancelled} 步已取消{/if}
          {:else}
            已完成 {counts.done} 步
          {/if}
        {:else}
          {running ? '正在思考…' : '思考过程'}
        {/if}
      </span>
      <span class="step-summary-action">{open ? '收起详情' : '查看思考与工具详情'}</span>
      <span class="step-summary-toggle" aria-hidden="true">
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={12} />
      </span>
    </summary>

    <div class="ice-process-body">
      {#if reasoningText}
        <section class="ice-process-section" data-process-section="reasoning" aria-label="思考过程">
          <h4 class="process-heading">思考过程</h4>
          <pre class="process-reasoning">{reasoningText}</pre>
        </section>
      {/if}

      {#if steps.length > 0}
        <section class="ice-process-section" data-process-section="tools" aria-label="工具调用过程">
          <h4 class="process-heading">工具调用过程 · {steps.length} 次</h4>
          <AnimatedList
            items={steps}
            key={(step) => step.id || step.name}
            class="ice-step-list"
            label="执行步骤"
          >
            {#snippet children(step, _index)}
              <div class="ice-step-row is-{step.status}" data-step-status={step.status}>
                <div class="ice-step-head">
                  <span class="step-icon" aria-hidden="true">
                    {#if step.status === 'running'}
                      <span class="step-spin"></span>
                    {:else if step.status === 'done'}
                      <Icon name="check" size={12} />
                    {:else if step.status === 'cancelled'}
                      <Icon name="stop" size={11} />
                    {:else}
                      <Icon name="close" size={12} />
                    {/if}
                  </span>
                  <span class="step-title">{step.title || step.name || 'Ice 步骤'}</span>
                  {#if step.name}<span class="step-name">{step.name}</span>{/if}
                  {#if step.durationMs !== undefined}
                    <span class="step-duration">{formatIceDuration(step.durationMs)}</span>
                  {/if}
                  {#if step.status === 'error' || step.status === 'cancelled'}
                    <span class="step-status">{iceStepStatusLabel(step.status)}</span>
                  {/if}
                </div>
                {#if iceStepSummary(step)}
                  <span class="step-detail">{iceStepSummary(step)}</span>
                {/if}
                {#if iceStepArgsText(step)}
                  <div class="step-block">
                    <span class="step-block-label">调用参数</span>
                    <pre class="step-pre">{iceStepArgsText(step)}</pre>
                  </div>
                {/if}
                {#if iceStepResultText(step)}
                  <div class="step-block">
                    <span class="step-block-label">返回结果</span>
                    <pre class="step-pre">{iceStepResultText(step)}</pre>
                  </div>
                {/if}
              </div>
            {/snippet}
          </AnimatedList>
        </section>
      {/if}
    </div>
  </details>
{/if}

<style>
  .ice-step-trail {
    border: 1px solid var(--rule);
    border-radius: 10px;
    background: var(--paper-2);
    min-width: 0;
  }

  .ice-step-summary {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 9px;
    cursor: pointer;
    list-style: none;
    font-size: 11.5px;
    line-height: 1.5;
    color: var(--ink-2);
    user-select: none;
  }

  .ice-step-summary::-webkit-details-marker {
    display: none;
  }

  .ice-step-summary:focus-visible {
    outline: 2px solid var(--green-700);
    outline-offset: 1px;
    border-radius: 8px;
  }

  .step-summary-icon {
    flex: none;
    display: inline-grid;
    place-items: center;
    color: var(--green-700);
  }

  .step-summary-text {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .step-summary-action {
    flex: none;
    padding: 1px 7px;
    border-radius: 99px;
    border: 1px solid color-mix(in srgb, var(--green-700) 26%, var(--rule));
    background: color-mix(in srgb, var(--green-700) 7%, var(--paper));
    color: var(--green-800, var(--green-700));
    font-size: 10.5px;
    font-weight: 650;
    line-height: 1.55;
    white-space: nowrap;
  }

  .step-summary-toggle {
    flex: none;
    display: inline-grid;
    place-items: center;
    color: var(--ink-3);
  }

  .ice-process-body {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 0 9px 9px;
    max-height: min(440px, 55vh);
    overflow-y: auto;
  }

  .ice-process-section {
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
  }

  .process-heading {
    margin: 0;
    padding-top: 6px;
    border-top: 1px dashed var(--rule);
    font-size: 10.5px;
    font-weight: 700;
    letter-spacing: 0.04em;
    color: var(--ink-3);
  }

  .process-reasoning {
    margin: 0;
    padding: 7px 9px;
    max-height: 220px;
    overflow: auto;
    border-radius: 8px;
    border: 1px solid var(--rule);
    background: var(--paper);
    color: var(--ink-2);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 11px;
    line-height: 1.55;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .ice-step-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .ice-step-list :global(.motion-list-item) {
    min-width: 0;
  }

  .ice-step-row {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
    padding: 6px 8px;
    border-radius: 8px;
    border: 1px solid var(--rule);
    background: var(--paper);
    font-size: 11.5px;
    line-height: 1.5;
    color: var(--ink-2);
  }

  .ice-step-head {
    display: flex;
    align-items: center;
    gap: 5px 6px;
    flex-wrap: wrap;
    min-width: 0;
  }

  .step-icon {
    flex: none;
    width: 15px;
    height: 15px;
    display: inline-grid;
    place-items: center;
    color: var(--green-700);
  }

  .ice-step-row.is-error .step-icon,
  .ice-step-row.is-cancelled .step-icon {
    color: var(--ink-3);
  }

  .step-title {
    font-weight: 600;
    color: var(--ink);
    overflow-wrap: anywhere;
  }

  .step-name {
    flex: none;
    padding: 0 5px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink-3);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 10px;
    line-height: 1.6;
  }

  .step-duration {
    flex: none;
    color: var(--ink-3);
    font-variant-numeric: tabular-nums;
  }

  .step-status {
    flex: none;
    font-size: 10.5px;
    font-weight: 600;
    color: var(--danger, #b42318);
  }

  .ice-step-row.is-cancelled .step-status {
    color: var(--ink-3);
  }

  .step-detail {
    min-width: 0;
    overflow-wrap: anywhere;
    color: var(--ink-2);
  }

  .ice-step-row.is-error .step-detail {
    color: var(--ink-2);
  }

  .step-block {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .step-block-label {
    font-size: 10px;
    font-weight: 650;
    color: var(--ink-3);
  }

  .step-pre {
    margin: 0;
    padding: 5px 7px;
    max-height: 170px;
    overflow: auto;
    border-radius: 6px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink-2);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 10.5px;
    line-height: 1.5;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .step-spin {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    border: 1.6px solid color-mix(in srgb, var(--green-700) 24%, transparent);
    border-top-color: var(--green-700);
    animation: ice-step-spin 0.9s linear infinite;
  }

  @keyframes ice-step-spin {
    to {
      transform: rotate(360deg);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .step-spin {
      animation: none;
    }
  }
</style>
