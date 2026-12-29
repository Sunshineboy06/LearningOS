<script lang="ts">
  /**
   * 长按语音提问时的晴空声波律动条：
   * - 展示实时录音时长与律动声波
   * - 上滑进入取消态时整条切换为警示色，并提示松手取消
   */
  interface Props {
    active?: boolean;
    startedAt?: number;
    cancelArmed?: boolean;
    label?: string;
  }

  let { active = true, startedAt, cancelArmed = false, label = '正在聆听' }: Props = $props();

  const WAVE_BARS = [0.42, 0.72, 1, 0.58, 0.86, 0.5, 0.94, 0.66, 0.38];

  let elapsedMs = $state(0);

  $effect(() => {
    if (!active) {
      elapsedMs = 0;
      return;
    }
    const start = startedAt ?? Date.now();
    elapsedMs = Math.max(0, Date.now() - start);
    const timer = setInterval(() => {
      elapsedMs = Math.max(0, Date.now() - start);
    }, 200);
    return () => clearInterval(timer);
  });

  const formattedTime = $derived.by(() => {
    const totalSeconds = Math.floor(elapsedMs / 1000);
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${String(seconds).padStart(2, '0')}`;
  });
</script>

{#if active}
  <div
    class="voice-prompt m-glass-pill"
    class:is-cancel={cancelArmed}
    role="status"
    aria-live="polite"
    aria-label={`${label} ${formattedTime}${cancelArmed ? ' 松手取消' : ' 上滑取消'}`}
  >
    <span class="voice-rec-dot" aria-hidden="true"></span>

    <span class="voice-wave" aria-hidden="true">
      {#each WAVE_BARS as height, index}
        <span
          class="voice-wave-bar"
          style={`--bar-height: ${height}; animation-delay: ${index * 85}ms`}
        ></span>
      {/each}
    </span>

    <span class="voice-meta">
      <span class="voice-time">{formattedTime}</span>
      <span class="voice-hint">{cancelArmed ? '松手取消' : '上滑取消'}</span>
    </span>
  </div>
{/if}

<style>
  .voice-prompt {
    position: fixed;
    left: 50%;
    bottom: calc(var(--m-safe-bottom) + 96px);
    transform: translateX(-50%);
    z-index: 180;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 8px 16px;
    border-radius: var(--m-radius-pill);
    pointer-events: none;
    max-width: calc(100vw - 32px);
    transition:
      background-color 180ms ease,
      border-color 180ms ease;
  }

  .voice-prompt.is-cancel {
    border-color: var(--m-danger);
    background: color-mix(in srgb, var(--m-danger) 16%, var(--m-glass-bg));
  }

  .voice-rec-dot {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    flex-shrink: 0;
    background: var(--m-accent);
    animation: voice-dot-pulse 1.25s ease-in-out infinite;
  }

  .voice-prompt.is-cancel .voice-rec-dot {
    background: var(--m-danger);
    animation: none;
  }

  .voice-wave {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    height: 24px;
  }

  .voice-wave-bar {
    width: 3px;
    height: calc(24px * var(--bar-height));
    border-radius: 99px;
    background: var(--m-accent);
    transform-origin: center;
    animation: voice-wave-bounce 0.9s ease-in-out infinite;
  }

  .voice-prompt.is-cancel .voice-wave-bar {
    background: var(--m-danger);
    animation: none;
    transform: scaleY(0.4);
  }

  .voice-meta {
    display: inline-flex;
    align-items: baseline;
    gap: 8px;
    white-space: nowrap;
  }

  .voice-time {
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-ink);
    font-variant-numeric: tabular-nums;
  }

  .voice-hint {
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-ink-3);
  }

  .voice-prompt.is-cancel .voice-hint {
    color: var(--m-danger);
  }

  @keyframes voice-dot-pulse {
    0%,
    100% {
      opacity: 0.45;
      transform: scale(0.86);
    }
    50% {
      opacity: 1;
      transform: scale(1.12);
    }
  }

  @keyframes voice-wave-bounce {
    0%,
    100% {
      transform: scaleY(0.45);
    }
    50% {
      transform: scaleY(1);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .voice-rec-dot,
    .voice-wave-bar {
      animation: none;
    }
  }
</style>
