<script lang="ts">
  import Icon from '../../Icon.svelte';
  import { AnimatedList } from '../../motion';
  import StudyToolTrail from '../../agent/StudyToolTrail.svelte';
  import { mergeToolEvents, runningLabel } from '../../agent/toolEvents';
  import type { IceToolStep, StudyToolEvent } from '../../../lib';
  import {
    formatIceDuration,
    iceDetailText,
    iceStepAction,
    iceStepActivity,
    iceStepArgsText,
    iceStepCounts,
    iceStepDoneLabel,
    iceStepProgressText,
    iceStepResultText,
    iceStepStatusLabel,
    iceStepSummary
  } from './iceSteps';

  interface Props {
    steps: IceToolStep[];
    /** Optional legacy study-agent tool events unified into the same collapsible trail. */
    toolEvents?: StudyToolEvent[];
    /** Thinking/reasoning text captured from reasoning models for this turn. */
    reasoning?: string;
    /** True while the surrounding turn is still running. */
    running?: boolean;
    defaultOpen?: boolean;
    class?: string;
    onPreviewFile?: (path: string) => void;
  }

  let {
    steps,
    toolEvents = [],
    reasoning = '',
    running = false,
    defaultOpen = false,
    class: className = '',
    onPreviewFile
  }: Props = $props();

  let userOpen = $state<boolean | null>(null);
  let counts = $derived(iceStepCounts(steps));
  let mergedToolEvents = $derived(mergeToolEvents(toolEvents));
  let toolRunningItem = $derived(mergedToolEvents.find((item) => item.state === 'running'));
  let toolDoneCount = $derived(mergedToolEvents.filter((item) => item.state === 'done').length);
  let toolFailedCount = $derived(
    mergedToolEvents.filter((item) => item.state === 'failed' || item.state === 'cancelled').length
  );
  let hasProblem = $derived(counts.error > 0 || counts.cancelled > 0 || toolFailedCount > 0);
  let autoOpen = $derived(defaultOpen || running || hasProblem);
  let open = $derived(userOpen ?? autoOpen);
  let reasoningText = $derived.by(() => {
    const raw = reasoning ?? '';
    return raw.trim() ? iceDetailText(raw, 24000) : '';
  });
  let hasContent = $derived(
    steps.length > 0 || mergedToolEvents.length > 0 || reasoningText.length > 0 || running
  );
  let currentStep = $derived(steps.find((s) => s.status === 'running') ?? [...steps].reverse().find((s) => s.status === 'running' || s.status === 'error'));
  let reasoningEl = $state<HTMLElement | null>(null);
  let now = $state(Date.now());
  let startedAt = $state(0);
  let activeStepId = $state('');
  let activeSince = $state(0);
  let elapsedMs = $derived(running ? Math.max(0, now - (startedAt || now)) : steps.reduce((sum, s) => sum + (s.durationMs ?? 0), 0));
  // Sub-second tools finish between ticks; only surface the live activity for steps that actually last.
  let activeVisible = $derived(Boolean(activeStepId) && now - activeSince >= 200);

  // Reset manual overrides whenever the automatic (running/problem) state changes, so a turn
  // that opened the trail while running also collapses again once it finishes.
  $effect(() => {
    void autoOpen;
    userOpen = null;
  });

  $effect(() => {
    if (!running) { startedAt = 0; return; }
    if (!startedAt) startedAt = Date.now();
    now = Date.now();
    const timer = setInterval(() => { now = Date.now(); }, 250);
    return () => clearInterval(timer);
  });

  $effect(() => {
    const step = currentStep?.status === 'running' ? currentStep : null;
    if (!step) {
      activeStepId = '';
      activeSince = 0;
      return;
    }
    if (activeStepId !== step.id) {
      activeStepId = step.id;
      activeSince = Date.now();
    }
  });

  $effect(() => {
    if (running && reasoningEl) reasoningEl.scrollTop = reasoningEl.scrollHeight;
  });

  function onToggle(event: Event) {
    const target = event.currentTarget as HTMLDetailsElement;
    userOpen = target.open;
  }

  function filePathOf(step: IceToolStep): string {
    const result = step.result;
    const data = result && result.ok ? result.data as Record<string, unknown> | undefined : undefined;
    const fromData = typeof data?.path === 'string' ? data.path : '';
    const args = (step.args ?? {}) as Record<string, unknown>;
    const fromArgs = typeof args.path === 'string' ? args.path : '';
    if (!step.name.startsWith('files.')) return '';
    if (step.name === 'files.write' || step.name === 'files.patch' || step.name === 'files.export_pdf' || step.name === 'files.move' || step.name === 'files.create' || step.name === 'files.edit') {
      return fromData || (step.status === 'done' ? fromArgs : '');
    }
    return '';
  }

  let summaryLine = $derived.by(() => {
    if (running) {
      if (counts.total > 0) {
        const activity = activeVisible && currentStep?.status === 'running' ? iceStepActivity(currentStep) : '';
        return `正在调用能力 · 已完成 ${counts.done}/${counts.total} 步${activity ? ' · ' + activity : ''}`;
      }
      if (toolRunningItem) {
        return `${runningLabel(toolRunningItem)}${mergedToolEvents.length > 1 ? ` · 共 ${mergedToolEvents.length} 步` : ''}`;
      }
      if (mergedToolEvents.length > 0) {
        return `正在处理 · 已完成 ${toolDoneCount}/${mergedToolEvents.length} 步`;
      }
      return '正在思考…';
    }
    if (counts.total > 0) {
      if (hasProblem) {
        return `执行步骤 · ${counts.done}/${counts.total} 完成${counts.error > 0 ? ` · ${counts.error} 步未完成` : ''}${counts.cancelled > 0 ? ` · ${counts.cancelled} 步已取消` : ''}`;
      }
      return `已完成 ${counts.done} 步${elapsedMs > 0 ? ' · 工具耗时 ' + formatIceDuration(elapsedMs) : ''}`;
    }
    if (mergedToolEvents.length > 0) {
      if (toolFailedCount > 0) {
        return `执行步骤 · ${toolDoneCount}/${mergedToolEvents.length} 完成 · ${toolFailedCount} 项未完成`;
      }
      return `已完成 ${toolDoneCount} 步`;
    }
    return reasoningText ? '思考过程' : '正在思考…';
  });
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
        {#if running || counts.running > 0 || Boolean(toolRunningItem)}
          <span class="step-spin"></span>
        {:else if hasProblem}
          <Icon name="question" size={12} />
        {:else}
          <Icon name="check" size={12} />
        {/if}
      </span>
      <span class="step-summary-text" title={summaryLine}>{summaryLine}</span>
      {#if running}
        <span class="step-elapsed" aria-label="已用时">{Math.floor(elapsedMs / 1000)}s</span>
      {/if}
      <span class="step-summary-action">{open ? '收起详情' : '查看思考与工具详情'}</span>
      <span class="step-summary-toggle" aria-hidden="true">
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={12} />
      </span>
    </summary>

    {#if running}
      <div class="process-track" aria-hidden="true"><span></span></div>
    {/if}

    <div class="ice-process-body">
      {#if running && activeVisible && currentStep?.status === 'running'}
        <div class="process-now" role="status" aria-live="polite">
          <span class="process-now-dot" aria-hidden="true"></span>
          <span class="process-now-text">{iceStepActivity(currentStep)}</span>
          <span class="process-now-time">{formatIceDuration(elapsedMs)}</span>
        </div>
      {/if}

      {#if reasoningText}
        <section class="ice-process-section" data-process-section="reasoning" aria-label="思考过程">
          <h4 class="process-heading">{running && !steps.length ? '正在思考' : '思考过程'}</h4>
          <pre class="process-reasoning" bind:this={reasoningEl}>{reasoningText}</pre>
        </section>
      {/if}

      {#if steps.length > 0}
        <section class="ice-process-section" data-process-section="tools" aria-label="工具调用过程">
          <h4 class="process-heading">工具与操作 · {steps.length} 次</h4>
          <AnimatedList
            items={steps}
            key={(step) => step.id || step.name}
            class="ice-step-list"
            label="执行步骤"
          >
            {#snippet children(step, _index)}
              {@const progressText = iceStepProgressText(step)}
              {@const filePath = filePathOf(step)}
              {@const primaryLabel = step.status === 'running' ? iceStepAction(step) : step.status === 'done' ? iceStepDoneLabel(step) : step.title || step.name || 'Ice 步骤'}
              {@const showSecondaryTitle = Boolean(step.title && step.title !== primaryLabel && step.title.length <= 32)}
              {@const argsText = iceStepArgsText(step)}
              {@const resultText = iceStepResultText(step)}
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
                  <span class="step-title">{primaryLabel}</span>
                  {#if showSecondaryTitle}
                    <span class="step-name">{step.title}</span>
                  {/if}
                  {#if step.status === 'error' || step.status === 'cancelled'}
                    <span class="step-status">{iceStepStatusLabel(step.status)}</span>
                  {/if}
                  {#if step.durationMs !== undefined}
                    <span class="step-duration">{formatIceDuration(step.durationMs)}</span>
                  {/if}
                  {#if filePath && onPreviewFile && step.status === 'done'}
                    <button type="button" class="step-preview-btn" onclick={() => onPreviewFile(filePath)}>
                      <Icon name="eye" size={11} />预览文件
                    </button>
                  {/if}
                </div>
                {#if progressText && step.status === 'running'}
                  <div class="step-progress">
                    {#if step.progress?.current !== undefined && step.progress?.total}
                      <div class="step-progress-bar" aria-hidden="true"><span style={`width:${Math.max(4, Math.min(100, Math.round((step.progress.current / Math.max(1, step.progress.total)) * 100)))}%`}></span></div>
                    {/if}
                    <span class="step-progress-text">{progressText}</span>
                  </div>
                {/if}
                {#if iceStepSummary(step) && step.status !== 'running'}
                  <span class="step-detail">{iceStepSummary(step)}</span>
                {/if}
                {#if argsText || resultText}
                  <details class="step-raw">
                    <summary>查看调用详情</summary>
                    <div class="step-block">
                      {#if argsText}
                        <span class="step-block-label">调用参数</span>
                        <pre class="step-pre">{argsText}</pre>
                      {/if}
                      {#if resultText}
                        <span class="step-block-label">返回结果</span>
                        <pre class="step-pre">{resultText}</pre>
                      {/if}
                    </div>
                  </details>
                {/if}
              </div>
            {/snippet}
          </AnimatedList>
        </section>
      {/if}

      {#if mergedToolEvents.length > 0}
        <section class="ice-process-section ice-study-tools" data-process-section="study-tools" aria-label="学习动作过程">
          <StudyToolTrail events={toolEvents} />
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
    overflow: hidden;
  }

  .ice-step-summary {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 7px 9px;
    cursor: pointer;
    list-style: none;
    font-size: 11.5px;
    line-height: 1.5;
    color: var(--ink-2);
    user-select: none;
  }

  .ice-step-summary::-webkit-details-marker { display: none; }
  .ice-step-summary:focus-visible { outline: 2px solid var(--green-700); outline-offset: 1px; border-radius: 8px; }

  .step-summary-icon { flex: none; display: inline-grid; place-items: center; color: var(--green-700); }
  .step-summary-text { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .step-elapsed { flex: none; color: var(--ink-3); font-variant-numeric: tabular-nums; font-size: 10.5px; }
  .step-summary-action {
    flex: none; padding: 1px 7px; border-radius: 99px;
    border: 1px solid color-mix(in srgb, var(--green-700) 26%, var(--rule));
    background: color-mix(in srgb, var(--green-700) 7%, var(--paper));
    color: var(--green-800, var(--green-700)); font-size: 10.5px; font-weight: 650; line-height: 1.55; white-space: nowrap;
  }
  .step-summary-toggle { flex: none; display: inline-grid; place-items: center; color: var(--ink-3); }

  .process-track {
    height: 2px; margin: 0 9px 5px; border-radius: 99px; overflow: hidden;
    background: color-mix(in srgb, var(--green-700) 12%, var(--rule));
  }
  .process-track span {
    display: block; width: 42%; height: 100%; border-radius: 99px;
    background: linear-gradient(90deg, transparent, var(--green-700), transparent);
    animation: process-track-sweep 1.6s ease-in-out infinite;
  }
  @keyframes process-track-sweep {
    from { transform: translateX(-110%); }
    to { transform: translateX(260%); }
  }

  .ice-process-body {
    display: flex; flex-direction: column; gap: 8px;
    padding: 0 9px 9px;
    max-height: min(460px, 58vh);
    overflow-y: auto;
  }

  .process-now {
    display: flex; align-items: center; gap: 6px;
    padding: 6px 8px; border-radius: 8px;
    background: color-mix(in srgb, var(--green-700) 7%, var(--paper));
    border: 1px solid color-mix(in srgb, var(--green-700) 18%, var(--rule));
    font-size: 11.5px; line-height: 1.5; color: var(--ink);
    animation: process-fade-in 180ms ease-out;
  }
  .process-now-dot {
    flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--green-700);
    animation: process-breathe 1.3s ease-in-out infinite;
  }
  .process-now-text { flex: 1; min-width: 0; overflow-wrap: anywhere; }
  .process-now-time { flex: none; color: var(--ink-3); font-variant-numeric: tabular-nums; font-size: 10.5px; }
  @keyframes process-breathe { 50% { opacity: 0.4; transform: scale(0.86); } }

  .ice-process-section { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
  .process-heading {
    margin: 0; padding-top: 6px; border-top: 1px dashed var(--rule);
    font-size: 10.5px; font-weight: 700; letter-spacing: 0.04em; color: var(--ink-3);
  }
  .process-reasoning {
    margin: 0; padding: 7px 9px; max-height: 220px; overflow: auto;
    border-radius: 8px; border: 1px solid var(--rule); background: var(--paper);
    color: var(--ink-2); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 11px; line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere;
  }

  .ice-step-list { display: flex; flex-direction: column; gap: 6px; }
  .ice-step-list :global(.motion-list-item) { min-width: 0; }

  .ice-step-row {
    display: flex; flex-direction: column; gap: 4px; min-width: 0;
    padding: 6px 8px; border-radius: 8px; border: 1px solid var(--rule);
    background: var(--paper); font-size: 11.5px; line-height: 1.5; color: var(--ink-2);
    animation: process-fade-in 180ms ease-out;
  }
  .ice-step-row.is-running { border-color: color-mix(in srgb, var(--green-700) 26%, var(--rule)); }
  .ice-step-row.is-error { border-color: color-mix(in srgb, var(--warn, #b45309) 26%, var(--rule)); background: color-mix(in srgb, var(--warn-wash, #fff4e5) 35%, var(--paper)); }
  @keyframes process-fade-in {
    from { opacity: 0; transform: translateY(3px); }
    to { opacity: 1; transform: translateY(0); }
  }

  .ice-step-head { display: flex; align-items: center; gap: 5px 6px; flex-wrap: wrap; min-width: 0; }
  .step-icon { flex: none; width: 15px; height: 15px; display: inline-grid; place-items: center; color: var(--green-700); }
  .ice-step-row.is-error .step-icon, .ice-step-row.is-cancelled .step-icon { color: var(--ink-3); }
  .step-title { font-weight: 600; color: var(--ink); overflow-wrap: anywhere; }
  .step-name { font-size: 10.5px; color: var(--ink-3); padding: 0 6px; border-radius: 99px; background: var(--paper-2); }
  .step-duration { flex: none; color: var(--ink-3); font-variant-numeric: tabular-nums; }
  .step-status {
    flex: none; padding: 0 6px; border-radius: 99px;
    background: color-mix(in srgb, var(--warn, #b45309) 12%, var(--paper-2));
    font-size: 10.5px; font-weight: 600; line-height: 1.55; color: var(--warn, #9a4a17);
  }
  .ice-step-row.is-cancelled .step-status { background: var(--paper-2); color: var(--ink-3); }
  .ice-study-tools :global(.tool-trail) { margin: 0; border: 0; background: transparent; padding: 2px 0 0; }
  .step-preview-btn {
    margin-left: auto; display: inline-flex; align-items: center; gap: 3px;
    padding: 1px 7px; border: 1px solid color-mix(in srgb, var(--green-700) 28%, var(--rule));
    border-radius: 99px; background: color-mix(in srgb, var(--green-700) 8%, var(--paper));
    color: var(--green-700); font-size: 10.5px; font-weight: 650; cursor: pointer;
  }

  .step-progress { display: flex; flex-direction: column; gap: 3px; }
  .step-progress-bar { height: 3px; border-radius: 99px; background: var(--rule); overflow: hidden; }
  .step-progress-bar span { display: block; height: 100%; border-radius: 99px; background: var(--green-700); transition: width 220ms ease-out; }
  .step-progress-text { font-size: 10.5px; color: var(--ink-3); }

  .step-detail { min-width: 0; overflow-wrap: anywhere; color: var(--ink-2); }
  .step-block { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .step-block-label { font-size: 10px; font-weight: 650; color: var(--ink-3); }
  .step-pre {
    margin: 0; padding: 5px 7px; max-height: 170px; overflow: auto; border-radius: 6px;
    border: 1px solid var(--rule); background: var(--paper-2); color: var(--ink-2);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 10.5px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere;
  }
  .step-raw { min-width: 0; }
  .step-raw summary { cursor: pointer; font-size: 10.5px; color: var(--ink-3); padding: 1px 0; }
  .step-raw[open] summary { margin-bottom: 4px; }

  .step-spin {
    width: 10px; height: 10px; border-radius: 50%;
    border: 1.6px solid color-mix(in srgb, var(--green-700) 24%, transparent);
    border-top-color: var(--green-700);
    animation: ice-step-spin 0.9s linear infinite;
  }
  @keyframes ice-step-spin { to { transform: rotate(360deg); } }

  @media (prefers-reduced-motion: reduce) {
    .step-spin, .process-now-dot, .process-track span { animation: none; }
    .ice-step-row, .process-now { animation: none; }
    .step-progress-bar span { transition: none; }
    .process-track span { width: 100%; opacity: 0.5; transform: none; }
  }
</style>