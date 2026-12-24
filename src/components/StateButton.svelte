<script lang="ts" module>
  export type StateButtonMode = 'idle' | 'active' | 'paused' | 'loading';
</script>

<script lang="ts">
  import Icon, { type IconName } from './Icon.svelte';

  /**
   * Round control that changes state with a blur-and-scale icon swap.
   * While `active` a dashed ring turns slowly around it; `paused` keeps the ring but stops it.
   * Animations use CSS and the Web Animations API (not Svelte transitions) so the transition
   * runtime stays out of the first-load bundle.
   */
  interface Props {
    mode: StateButtonMode;
    icon: IconName;
    ariaLabel: string;
    label?: string;
    title?: string;
    pressed?: boolean;
    size?: number;
    disabled?: boolean;
    class?: string;
    onclick: () => void;
  }

  let {
    mode,
    icon,
    ariaLabel,
    label,
    title,
    pressed,
    size = 30,
    disabled = false,
    class: extraClass = '',
    onclick
  }: Props = $props();

  let iconEl = $state<HTMLElement | null>(null);
  let lastIcon: IconName | null = null;

  $effect(() => {
    const current = icon;
    const el = iconEl;
    if (!el) return;
    if (lastIcon !== null && lastIcon !== current && typeof el.animate === 'function') {
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!reduced) {
        el.animate(
          [
            { opacity: 0, transform: 'scale(0.72)', filter: 'blur(4px)' },
            { opacity: 1, transform: 'scale(1)', filter: 'blur(0)' }
          ],
          { duration: 220, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1)' }
        );
      }
    }
    lastIcon = current;
  });
</script>

<button
  type="button"
  class="state-btn {extraClass}"
  class:has-label={!!label}
  class:is-active={mode === 'active'}
  class:is-paused={mode === 'paused'}
  class:is-loading={mode === 'loading'}
  aria-label={ariaLabel}
  aria-pressed={pressed}
  {title}
  {disabled}
  style="--sb-size: {size}px;"
  {onclick}
>
  <span class="sb-core">
    {#if mode !== 'idle'}
      <span class="sb-ring-wrap" aria-hidden="true">
        <svg class="sb-ring" viewBox="0 0 40 40">
          <circle cx="20" cy="20" r="18.4" pathLength="100" />
        </svg>
      </span>
    {/if}
    <span class="sb-icon" bind:this={iconEl}>
      <Icon name={icon} size={Math.round(size * 0.47)} />
    </span>
  </span>
  {#if label}
    <span class="sb-label">{label}</span>
  {/if}
</button>

<style>
  .state-btn {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 0;
    border-radius: 99px;
    color: var(--ink);
    font-size: 13px;
    font-weight: 500;
    white-space: nowrap;
    -webkit-tap-highlight-color: transparent;
  }

  .state-btn.has-label {
    padding: 3px 12px 3px 3px;
    background: var(--card);
    border: 1px solid var(--rule);
    box-shadow: var(--shadow);
    transition: background-color var(--duration-fast) ease;
  }

  .state-btn.has-label:hover:not(:disabled) {
    background: var(--green-wash);
  }

  .state-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .sb-core {
    position: relative;
    display: inline-grid;
    place-items: center;
    width: var(--sb-size);
    height: var(--sb-size);
    flex-shrink: 0;
    border-radius: 50%;
    background: var(--paper-2);
    color: var(--ink);
    transition:
      background-color 240ms ease,
      color 240ms ease;
  }

  .state-btn:not(.has-label) .sb-core {
    background: var(--card);
    box-shadow:
      0 0 0 1px var(--rule),
      var(--shadow);
  }

  .state-btn:not(.has-label):hover:not(:disabled) .sb-core {
    background: var(--green-wash);
  }

  .is-active .sb-core,
  .is-paused .sb-core,
  .is-loading .sb-core {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .is-loading .sb-ring {
    animation-duration: 1.15s;
  }

  .is-loading .sb-ring circle {
    stroke-dasharray: 14 86;
    stroke-width: 3;
  }

  .is-loading .sb-icon {
    animation: sb-loading-pulse 1.1s ease-in-out infinite;
  }

  @keyframes sb-loading-pulse {
    50% {
      opacity: 0.45;
    }
  }

  .sb-icon {
    display: inline-flex;
  }

  /* The wrapper plays the entrance; the svg inside turns, so the two never fight over transform. */
  .sb-ring-wrap {
    position: absolute;
    inset: -5px;
    pointer-events: none;
    animation: sb-ring-in 260ms cubic-bezier(0.2, 0.9, 0.3, 1);
  }

  .sb-ring {
    display: block;
    width: 100%;
    height: 100%;
    overflow: visible;
    animation: sb-spin 6s linear infinite;
  }

  .is-paused .sb-ring {
    animation-play-state: paused;
  }

  .sb-ring circle {
    fill: none;
    stroke: var(--green-700);
    stroke-width: 2.4;
    stroke-linecap: round;
    stroke-dasharray: 5.2 7.3;
    transition: stroke 240ms ease;
  }

  .is-paused .sb-ring circle {
    stroke: var(--ink-3);
  }

  @keyframes sb-spin {
    to {
      rotate: 360deg;
    }
  }

  @keyframes sb-ring-in {
    from {
      opacity: 0;
      scale: 1.18;
    }
  }

  .sb-label {
    line-height: 1;
  }

  .state-btn:focus-visible {
    outline: 2px solid var(--green-700);
    outline-offset: 3px;
  }

  @media (prefers-reduced-motion: reduce) {
    .sb-ring,
    .sb-ring-wrap,
    .is-loading .sb-icon {
      animation: none;
    }
  }
</style>
