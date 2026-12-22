<script lang="ts">
  import type { Snippet } from 'svelte';
  import { observeReducedMotion, prefersReducedMotion } from './motionPref';

  interface Props {
    children?: Snippet;
    /** Maximum rotation in degrees; capped at the design document's 6°. */
    maxTilt?: number;
    disabled?: boolean;
    class?: string;
    label?: string;
  }

  let { children, maxTilt = 4, disabled = false, class: className = '', label }: Props = $props();

  let reduced = $state(prefersReducedMotion());
  $effect(() => observeReducedMotion((next) => (reduced = next)));

  let rotateX = $state(0);
  let rotateY = $state(0);
  let active = $state(false);

  function handleMove(event: PointerEvent) {
    if (disabled || reduced || event.pointerType === 'touch') return;
    const host = event.currentTarget as HTMLElement | null;
    if (!host) return;
    const rect = host.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const limit = Math.min(6, Math.max(0, maxTilt));
    const px = Math.min(1, Math.max(-1, ((event.clientX - rect.left) / rect.width) * 2 - 1));
    const py = Math.min(1, Math.max(-1, ((event.clientY - rect.top) / rect.height) * 2 - 1));
    rotateY = px * limit;
    rotateX = -py * limit;
    active = true;
  }

  function handleLeave() {
    active = false;
    rotateX = 0;
    rotateY = 0;
  }
</script>

<div
  class="motion-tilt {className}"
  class:is-active={active && !reduced && !disabled}
  data-motion="tilt"
  data-active={active && !reduced && !disabled ? 'true' : 'false'}
  data-reduced={reduced ? 'true' : 'false'}
  role={label ? 'group' : undefined}
  aria-label={label}
  onpointermove={handleMove}
  onpointerleave={handleLeave}
  onpointercancel={handleLeave}
>
  <div
    class="motion-tilt-inner"
    style:transform={reduced || disabled ? 'none' : `rotateX(${rotateX}deg) rotateY(${rotateY}deg)`}
  >
    {@render children?.()}
  </div>
</div>

<style>
  .motion-tilt {
    perspective: 900px;
  }

  .motion-tilt-inner {
    transform-style: preserve-3d;
    transition: transform 140ms ease-out;
    will-change: transform;
  }

  .motion-tilt.is-active .motion-tilt-inner {
    transition-duration: 60ms;
  }

  @media (prefers-reduced-motion: reduce) {
    .motion-tilt-inner {
      transform: none !important;
      transition: none;
      will-change: auto;
    }
  }
</style>