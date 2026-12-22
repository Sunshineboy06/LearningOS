<script lang="ts">
  import type { Snippet } from 'svelte';
  import { observeReducedMotion, prefersReducedMotion } from './motionPref';

  interface Props {
    children?: Snippet;
    active?: boolean;
    class?: string;
    as?: keyof HTMLElementTagNameMap;
    radius?: string;
    label?: string;
  }

  let {
    children,
    active = true,
    class: className = '',
    as = 'div',
    radius,
    label
  }: Props = $props();

  let reduced = $state(prefersReducedMotion());
  $effect(() => observeReducedMotion((next) => (reduced = next)));

  const showRing = $derived(active);
  const radiusStyle = $derived(radius ? `border-radius:${radius};` : '');
</script>

<svelte:element
  this={as}
  class="motion-border-trail {className} {showRing ? 'is-active' : ''} {reduced ? 'is-reduced' : ''}"
  data-motion="border-trail"
  data-active={showRing ? 'true' : 'false'}
  data-reduced={reduced ? 'true' : 'false'}
  role={label ? 'region' : undefined}
  aria-label={label}
  style={radiusStyle}
>
  {#if showRing}
    <span class="motion-trail-ring" aria-hidden="true"></span>
  {/if}
  <div class="motion-trail-content">{@render children?.()}</div>
</svelte:element>

<style>
  .motion-border-trail {
    position: relative;
    isolation: isolate;
  }

  .motion-trail-ring {
    position: absolute;
    inset: 0;
    z-index: 0;
    border-radius: inherit;
    padding: 1.5px;
    pointer-events: none;
    background: conic-gradient(
      from 0deg,
      transparent 0deg,
      transparent 210deg,
      color-mix(in srgb, var(--accent) 70%, var(--card)) 300deg,
      transparent 360deg
    );
    -webkit-mask:
      linear-gradient(#000 0 0) content-box,
      linear-gradient(#000 0 0);
    -webkit-mask-composite: xor;
    mask:
      linear-gradient(#000 0 0) content-box,
      linear-gradient(#000 0 0);
    mask-composite: exclude;
    animation: motion-border-trail 3400ms linear infinite;
    will-change: transform;
  }

  .motion-trail-ring::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: color-mix(in srgb, var(--accent) 10%, transparent);
  }

  @keyframes motion-border-trail {
    from {
      transform: rotate(0deg);
    }
    to {
      transform: rotate(360deg);
    }
  }

  .motion-trail-content {
    position: relative;
    z-index: 1;
  }

  @media (prefers-reduced-motion: reduce) {
    .motion-trail-ring {
      animation: none;
      will-change: auto;
    }
  }
</style>
