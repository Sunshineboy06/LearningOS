<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon from '../../Icon.svelte';
  import StreamingMarkdown from '../../chat/StreamingMarkdown.svelte';
  import { TextShimmer } from '../../motion';
  import {
    ICE_PROGRESS_COPY,
    type IceGenerationPhase,
    type IceProgressIndicatorProps
  } from './iceProgress';

  interface Props {
    /** Honest stage shown to the user. No fake percentage is ever rendered. */
    phase?: IceGenerationPhase;
    /** Override the default stage label. */
    title?: string;
    /** Override the default stage hint or pass live task progress text. */
    hint?: string;
    /** Error or cancellation detail (rendered as plain text). */
    message?: string;
    /** Live streaming text; when present it is rendered through SafeMarkdown. */
    streamingText?: string;
    compact?: boolean;
    /** Show skeleton/gradient lines while waiting (default true). */
    skeleton?: boolean;
    retryable?: boolean;
    onRetry?: () => void;
    retryLabel?: string;
    class?: string;
    /** Optional custom indicator animation; the outer stage/status semantics stay unchanged. */
    indicator?: Snippet<[IceProgressIndicatorProps]>;
    /** Optional extra content such as tool steps or result cards. */
    children?: Snippet;
  }

  let {
    phase = 'thinking',
    title,
    hint,
    message,
    streamingText = '',
    compact = false,
    skeleton = true,
    retryable = false,
    onRetry,
    retryLabel = '重试',
    class: className = '',
    indicator,
    children
  }: Props = $props();

  const ACTIVE: readonly IceGenerationPhase[] = ['thinking', 'tool', 'organizing', 'streaming'];
  let copy = $derived(ICE_PROGRESS_COPY[phase] ?? ICE_PROGRESS_COPY.thinking);
  let heading = $derived(title ?? copy.label);
  let detail = $derived(hint ?? copy.hint);
  let active = $derived(ACTIVE.includes(phase));
  let hasStreaming = $derived(Boolean(streamingText.trim()));
  let showSkeleton = $derived(skeleton && active && !hasStreaming && phase !== 'done' && phase !== 'error' && phase !== 'cancelled');
  // Only stage/status copy may be a live region. Active phases let the stage TextShimmer own the
  // single polite live region (it is the only live node inside the group), while terminal phases
  // use the root status/alert role; streaming Markdown stays outside every live region.
  let statusRole = $derived(phase === 'error' ? 'alert' : active ? 'group' : 'status');
  let liveMode = $derived<'off' | 'polite' | 'assertive' | undefined>(
    phase === 'error' ? 'assertive' : active ? undefined : 'polite'
  );
  let liveLabel = $derived(detail ? `${heading}，${detail}` : heading);
  let rootLabel = $derived(active ? heading : message ? `${heading}：${message}` : heading);
</script>

<div
  class="ice-progress is-{phase} {className}"
  class:is-compact={compact}
  class:is-streaming={hasStreaming}
  data-ice-progress
  data-phase={phase}
  role={statusRole}
  aria-live={liveMode}
  aria-atomic={active ? undefined : 'true'}
  aria-label={rootLabel}
>
  <div class="ice-progress-head">
    <span class="ice-progress-indicator" aria-hidden="true">
      {#if indicator}
        {@render indicator({ phase, active })}
      {:else if active}
        <span class="progress-pulse"></span>
      {:else if phase === 'done'}
        <Icon name="check" size={13} />
      {:else if phase === 'error'}
        <Icon name="close" size={13} />
      {:else if phase === 'cancelled'}
        <Icon name="stop" size={12} />
      {:else}
        <span class="progress-idle-dot"></span>
      {/if}
    </span>
    {#if active}
      <TextShimmer text={heading} active={true} class="ice-progress-label" label={liveLabel} />
    {:else}
      <span class="ice-progress-label">{heading}</span>
    {/if}
    {#if detail && phase !== 'streaming'}
      <span class="ice-progress-hint">{detail}</span>
    {/if}
  </div>

  {#if active && !hasStreaming}
    <div class="ice-progress-track" aria-hidden="true"><span></span></div>
  {/if}

  {#if children}
    <div class="ice-progress-extra">{@render children()}</div>
  {/if}

  {#if hasStreaming && active}
    <div class="ice-progress-stream font-talk" aria-busy="true">
      <StreamingMarkdown source={streamingText} compact={true} diagrams={true} />
    </div>
  {:else if showSkeleton}
    <div class="ice-progress-skeleton" aria-hidden="true">
      <span class="line is-wide"></span>
      <span class="line is-mid"></span>
      <span class="line is-short"></span>
    </div>
  {/if}

  {#if message && (phase === 'error' || phase === 'cancelled' || phase === 'done')}
    <p class="ice-progress-message" class:is-error={phase === 'error'}>{message}</p>
  {/if}

  {#if phase === 'error' && (retryable || onRetry)}
    <div class="ice-progress-actions">
      {#if onRetry}
        <button type="button" class="btn btn-sm ice-progress-retry" onclick={onRetry}>
          <Icon name="sync" size={12} />{retryLabel}
        </button>
      {:else if retryable}
        <span class="ice-progress-retry-hint">可以重试</span>
      {/if}
    </div>
  {/if}
</div>

<style>
  .ice-progress {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
    padding: 9px 11px;
    border: 1px solid var(--rule);
    border-radius: 12px;
    background: var(--paper-2);
    color: var(--ink);
  }

  .ice-progress.is-compact {
    padding: 7px 9px;
    border-radius: 10px;
    gap: 5px;
  }

  .ice-progress.is-streaming {
    padding: 0;
    border: 0;
    background: transparent;
    gap: 4px;
  }

  .ice-progress-head {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    min-width: 0;
    font-size: 12px;
    line-height: 1.5;
  }

  .ice-progress-indicator {
    flex: none;
    width: 16px;
    height: 16px;
    display: inline-grid;
    place-items: center;
    color: var(--green-700);
  }

  .is-error .ice-progress-indicator {
    color: var(--danger, #b42318);
  }

  .is-cancelled .ice-progress-indicator,
  .is-idle .ice-progress-indicator {
    color: var(--ink-3);
  }

  .progress-pulse {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--green-700);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--green-700) 16%, transparent);
    animation: ice-progress-pulse 1.25s ease-in-out infinite;
  }

  .progress-idle-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--ink-3);
    opacity: 0.6;
  }

  .ice-progress-label {
    font-weight: 650;
    color: var(--ink);
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .is-compact .ice-progress-label {
    font-size: 11.5px;
  }

  .ice-progress-hint {
    color: var(--ink-3);
    font-size: 11.5px;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .ice-progress-track {
    position: relative;
    height: 2px;
    overflow: hidden;
    border-radius: 99px;
    background: color-mix(in srgb, var(--green-700) 12%, var(--rule));
  }

  .ice-progress-track span {
    position: absolute;
    inset: 0;
    border-radius: 99px;
    background: linear-gradient(
      90deg,
      transparent,
      color-mix(in srgb, var(--green-700) 58%, transparent),
      transparent
    );
    transform-origin: left center;
    animation: ice-progress-sweep 1.45s ease-in-out infinite;
  }

  .ice-progress-extra {
    min-width: 0;
  }

  .ice-progress-stream {
    min-width: 0;
    font-size: 14px;
    line-height: 1.65;
    color: var(--ink);
  }

  .ice-progress-stream :global(p) {
    margin: 0 0 6px;
  }

  .ice-progress-stream :global(p:last-child) {
    margin-bottom: 0;
  }

  .ice-progress-skeleton {
    display: flex;
    flex-direction: column;
    gap: 5px;
    padding: 2px 0;
  }

  .ice-progress-skeleton .line {
    display: block;
    height: 8px;
    border-radius: 99px;
    background: linear-gradient(
      90deg,
      color-mix(in srgb, var(--rule) 55%, transparent) 0%,
      color-mix(in srgb, var(--green-wash) 75%, var(--card)) 45%,
      color-mix(in srgb, var(--rule) 55%, transparent) 100%
    );
    background-size: 200% 100%;
    animation: ice-progress-skeleton 1.6s ease-in-out infinite;
  }

  .ice-progress-skeleton .line.is-wide {
    width: 92%;
  }

  .ice-progress-skeleton .line.is-mid {
    width: 74%;
    animation-delay: 120ms;
  }

  .ice-progress-skeleton .line.is-short {
    width: 48%;
    animation-delay: 240ms;
  }

  .ice-progress-message {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--ink-2);
    overflow-wrap: anywhere;
  }

  .ice-progress-message.is-error {
    color: var(--danger, #b42318);
  }

  .ice-progress-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .ice-progress-retry {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  .ice-progress-retry-hint {
    font-size: 11.5px;
    color: var(--ink-3);
  }

  @keyframes ice-progress-pulse {
    0%,
    100% {
      transform: scale(0.86);
      opacity: 0.55;
    }
    50% {
      transform: scale(1.08);
      opacity: 1;
    }
  }

  @keyframes ice-progress-sweep {
    0% {
      transform: translateX(-100%) scaleX(0.45);
    }
    50% {
      transform: translateX(0%) scaleX(0.7);
    }
    100% {
      transform: translateX(100%) scaleX(0.45);
    }
  }

  @keyframes ice-progress-skeleton {
    0%,
    100% {
      background-position: 120% 0;
      opacity: 0.72;
    }
    50% {
      background-position: -120% 0;
      opacity: 1;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .ice-progress *,
    .ice-progress *::before {
      animation: none !important;
      transition: none !important;
    }

    .ice-progress-track span {
      transform: none;
      opacity: 0.55;
    }
  }
</style>
