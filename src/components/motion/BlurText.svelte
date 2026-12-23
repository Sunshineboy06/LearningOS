<script lang="ts">
  import type { Snippet } from 'svelte';

  interface Props {
    text?: string;
    children?: Snippet;
    as?: keyof HTMLElementTagNameMap;
    class?: string;
    label?: string;
  }

  let {
    text = '',
    children,
    as = 'span',
    class: className = '',
    label
  }: Props = $props();
</script>

<!-- Static by design: per-character blur/filter layers caused severe jank in the desktop WebView. -->
<svelte:element
  this={as}
  class="motion-blur-text {className}"
  data-motion="blur-text"
  role={label ? 'group' : undefined}
  aria-label={label}
>
  {#if children}{@render children()}{:else}{text}{/if}
</svelte:element>

<style>
  .motion-blur-text {
    display: inline;
  }
</style>