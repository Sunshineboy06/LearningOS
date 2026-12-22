<script lang="ts">
  import type { Snippet } from 'svelte';
  import { observeReducedMotion, prefersReducedMotion } from './motionPref';

  interface Props {
    /** Text rendered inside the shimmer; alternatively pass a children snippet. */
    text?: string;
    children?: Snippet;
    /** When false the text stays static. */
    active?: boolean;
    as?: keyof HTMLElementTagNameMap;
    class?: string;
    /** Accessible status label when the visible text is decorative or incomplete. */
    label?: string;
  }

  let {
    text = '',
    children,
    active = true,
    as = 'span',
    class: className = '',
    label
  }: Props = $props();

  let reduced = $state(prefersReducedMotion());
  $effect(() => observeReducedMotion((next) => (reduced = next)));

  const animating = $derived(active && !reduced);
</script>

<svelte:element
  this={as}
  class="motion-shimmer {className} {animating ? 'is-animating' : ''}"
  data-motion="text-shimmer"
  data-active={active ? 'true' : 'false'}
  data-reduced={reduced ? 'true' : 'false'}
  role="status"
  aria-label={label}
  aria-live="polite"
>
  {#if children}{@render children()}{:else}{text}{/if}
</svelte:element>

<style>
  .motion-shimmer {
    display: inline-block;
    color: var(--ink-2);
    background-image: linear-gradient(
      100deg,
      var(--ink-2) 0%,
      var(--ink-2) 34%,
      var(--accent) 50%,
      var(--ink-2) 66%,
      var(--ink-2) 100%
    );
    background-size: 220% 100%;
    background-repeat: no-repeat;
    -webkit-background-clip: text;
    background-clip: text;
    -webkit-text-fill-color: transparent;
  }

  /* Paint-only sweep (no layout properties), as specified in docs/design/motion-2.md. */
  .motion-shimmer.is-animating {
    animation: motion-text-shimmer 1500ms linear infinite;
  }

  @keyframes motion-text-shimmer {
    from {
      background-position: 110% 0;
    }
    to {
      background-position: -110% 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .motion-shimmer {
      animation: none;
      background-image: none;
      -webkit-text-fill-color: currentColor;
      color: var(--ink-2);
    }
  }
</style>
