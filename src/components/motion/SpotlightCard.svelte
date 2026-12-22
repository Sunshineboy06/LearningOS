<script lang="ts">
  import type { Snippet } from 'svelte';
  import { observeReducedMotion, prefersReducedMotion } from './motionPref';

  interface Props {
    children?: Snippet;
    class?: string;
    label?: string;
    /** Disable the hover spotlight explicitly. */
    disabled?: boolean;
  }

  let {
    children,
    class: className = '',
    label,
    disabled = false
  }: Props = $props();

  let reduced = $state(prefersReducedMotion());
  $effect(() => observeReducedMotion((next) => (reduced = next)));

  let active = $state(false);
  let spotX = $state(50);
  let spotY = $state(50);

  function handleMove(event: PointerEvent) {
    if (disabled || reduced) return;
    if (event.pointerType === 'touch') return;
    const host = event.currentTarget as HTMLElement | null;
    if (!host) return;
    const rect = host.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = ((event.clientX - rect.left) / rect.width) * 100;
    const y = ((event.clientY - rect.top) / rect.height) * 100;
    spotX = Math.min(100, Math.max(0, x));
    spotY = Math.min(100, Math.max(0, y));
  }

  function handleEnter(event: PointerEvent) {
    if (disabled || reduced) return;
    if (event.pointerType === 'touch') return;
    active = true;
  }

  function handleLeave() {
    active = false;
  }
</script>

<div
  class="motion-spotlight {className}"
  class:is-active={active && !reduced && !disabled}
  data-motion="spotlight-card"
  data-active={active && !reduced && !disabled ? 'true' : 'false'}
  data-reduced={reduced ? 'true' : 'false'}
  role="group"
  aria-label={label}
  style:--spot-x={`${spotX}%`}
  style:--spot-y={`${spotY}%`}
  onpointermove={handleMove}
  onpointerenter={handleEnter}
  onpointerleave={handleLeave}
>
  <span class="motion-spotlight-glow" aria-hidden="true"></span>
  <div class="motion-spotlight-content">{@render children?.()}</div>
</div>

<style>
  .motion-spotlight {
    position: relative;
    isolation: isolate;
    overflow: hidden;
  }

  .motion-spotlight-glow {
    position: absolute;
    inset: 0;
    z-index: 0;
    pointer-events: none;
    opacity: 0;
    transition: opacity 160ms ease;
    background: radial-gradient(
      240px circle at var(--spot-x, 50%) var(--spot-y, 50%),
      color-mix(in srgb, var(--accent) 15%, transparent),
      transparent 68%
    );
  }

  .motion-spotlight.is-active .motion-spotlight-glow {
    opacity: 1;
  }

  .motion-spotlight-content {
    position: relative;
    z-index: 1;
  }

  @media (prefers-reduced-motion: reduce) {
    .motion-spotlight-glow {
      display: none;
      transition: none;
    }
  }
</style>
