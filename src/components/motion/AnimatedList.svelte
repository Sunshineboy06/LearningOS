<script lang="ts" generics="T">
  import type { Snippet } from 'svelte';
  import { observeReducedMotion, prefersReducedMotion } from './motionPref';

  interface Props {
    items: T[];
    key?: (item: T, index: number) => string | number;
    children: Snippet<[T, number]>;
    stagger?: number;
    duration?: number;
    class?: string;
    as?: keyof HTMLElementTagNameMap;
    label?: string;
  }

  let {
    items,
    key,
    children,
    stagger = 40,
    duration = 220,
    class: className = '',
    as = 'div',
    label
  }: Props = $props();

  let reduced = $state(prefersReducedMotion());
  $effect(() => observeReducedMotion((next) => (reduced = next)));

  const MAX_STAGGER = 8;
  const canAnimate = $derived(!reduced);

  function itemKey(item: T, index: number): string | number {
    return key ? key(item, index) : index;
  }

  function itemStyle(index: number): string {
    const step = Math.max(0, stagger);
    const cap = Math.max(80, duration);
    return `animation-delay:${Math.min(index, MAX_STAGGER) * step}ms;animation-duration:${cap}ms;`;
  }
</script>

<svelte:element
  this={as}
  class="motion-animated-list {className}"
  data-motion="animated-list"
  data-reduced={reduced ? 'true' : 'false'}
  data-animate={canAnimate ? 'true' : 'false'}
  role={label ? 'list' : undefined}
  aria-label={label}
>
  {#each items as item, index (itemKey(item, index))}
    <div
      class="motion-list-item"
      class:is-animating={canAnimate}
      style={itemStyle(index)}
      role={label ? 'listitem' : undefined}
    >
      {@render children(item, index)}
    </div>
  {/each}
</svelte:element>

<style>
  .motion-animated-list {
    display: block;
  }

  .motion-list-item.is-animating {
    animation-name: motion-list-in;
    animation-timing-function: cubic-bezier(0.22, 0.61, 0.36, 1);
    animation-fill-mode: both;
  }

  @keyframes motion-list-in {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .motion-list-item {
      animation: none;
      opacity: 1;
      transform: none;
    }
  }
</style>
