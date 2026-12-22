<script lang="ts">
  import type { Snippet } from 'svelte';
  import TextShimmer from './TextShimmer.svelte';

  interface Props {
    text?: string;
    children?: Snippet;
    active?: boolean;
    as?: keyof HTMLElementTagNameMap;
    class?: string;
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
</script>

<TextShimmer
  {text}
  {children}
  {active}
  {as}
  {label}
  class="motion-shiny {className}"
/>
