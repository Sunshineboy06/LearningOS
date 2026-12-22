<script lang="ts">
  import type { Snippet } from 'svelte';
  import { observeReducedMotion, prefersReducedMotion } from './motionPref';

  interface Props {
    /** Changing this key remounts the panel and plays a short entrance transition. */
    panelKey: string | number;
    children?: Snippet;
    duration?: number;
    class?: string;
    label?: string;
  }

  let {
    panelKey,
    children,
    duration = 180,
    class: className = '',
    label
  }: Props = $props();

  let reduced = $state(prefersReducedMotion());
  $effect(() => observeReducedMotion((next) => (reduced = next)));

  const canAnimate = $derived(!reduced);
  const durationStyle = $derived(`--motion-panel-duration:${Math.max(80, duration)}ms;`);
</script>

<div
  class="motion-transition-panel {className}"
  class:is-animating={canAnimate}
  data-motion="transition-panel"
  data-panel-key={String(panelKey)}
  data-reduced={reduced ? 'true' : 'false'}
  role={label ? 'region' : undefined}
  aria-label={label}
  style={durationStyle}
>
  {#key panelKey}
    <div class="motion-panel-pane">
      {@render children?.()}
    </div>
  {/key}
</div>

<style>
  .motion-transition-panel {
    display: block;
  }

  .motion-transition-panel.is-animating .motion-panel-pane {
    animation: motion-panel-in var(--motion-panel-duration, 180ms)
      cubic-bezier(0.22, 0.61, 0.36, 1) backwards;
  }

  @keyframes motion-panel-in {
    from {
      opacity: 0;
      transform: translateY(4px);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .motion-panel-pane {
      animation: none;
    }
  }
</style>
