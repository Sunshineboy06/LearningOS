<script lang="ts">
  import type { Snippet } from 'svelte';
  import { observeReducedMotion, prefersReducedMotion } from './motionPref';

  interface Props {
    children?: Snippet;
    threshold?: number;
    /** Reveal once and stop observing; set false for repeat reveal on scroll. */
    once?: boolean;
    class?: string;
    label?: string;
  }

  let { children, threshold = 0.15, once = true, class: className = '', label }: Props = $props();

  let reduced = $state(prefersReducedMotion());
  $effect(() => observeReducedMotion((next) => (reduced = next)));

  let host = $state<HTMLElement | null>(null);
  let visible = $state(false);

  $effect(() => {
    const node = host;
    if (!node) return;
    if (reduced || typeof IntersectionObserver === 'undefined') {
      visible = true;
      return;
    }
    visible = false;
    const observer = new IntersectionObserver(
      (entries) => {
        const hit = entries.some((entry) => entry.isIntersecting || entry.intersectionRatio > 0);
        if (hit) {
          visible = true;
          if (once) observer.disconnect();
        } else if (!once) {
          visible = false;
        }
      },
      { threshold: Math.min(1, Math.max(0, threshold)) }
    );
    observer.observe(node);
    return () => observer.disconnect();
  });
</script>

<div
  bind:this={host}
  class="motion-in-view {className}"
  class:is-visible={visible}
  data-motion="in-view"
  data-visible={visible ? 'true' : 'false'}
  data-reduced={reduced ? 'true' : 'false'}
  role={label ? 'group' : undefined}
  aria-label={label}
>
  {@render children?.()}
</div>

<style>
  .motion-in-view {
    opacity: 0;
    transform: translateY(8px);
    transition:
      opacity 220ms ease,
      transform 220ms cubic-bezier(0.22, 0.61, 0.36, 1);
  }

  .motion-in-view.is-visible {
    opacity: 1;
    transform: none;
  }

  @media (prefers-reduced-motion: reduce) {
    .motion-in-view {
      opacity: 1;
      transform: none;
      transition: none;
    }
  }
</style>