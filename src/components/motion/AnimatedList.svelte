<script lang="ts" generics="T">
  import type { Snippet } from 'svelte';

  interface Props {
    items: T[];
    key?: (item: T, index: number) => string | number;
    children: Snippet<[T, number]>;
    class?: string;
    as?: keyof HTMLElementTagNameMap;
    label?: string;
  }

  let {
    items,
    key,
    children,
    class: className = '',
    as = 'div',
    label
  }: Props = $props();

  function itemKey(item: T, index: number): string | number {
    return key ? key(item, index) : index;
  }
</script>

<!-- Static by design: staggered per-item entrance layers made long lists janky. -->
<svelte:element
  this={as}
  class="motion-animated-list {className}"
  data-motion="animated-list"
  role={label ? 'list' : undefined}
  aria-label={label}
>
  {#each items as item, index (itemKey(item, index))}
    <div class="motion-list-item" role={label ? 'listitem' : undefined}>
      {@render children(item, index)}
    </div>
  {/each}
</svelte:element>

<style>
  .motion-animated-list {
    display: block;
  }
</style>