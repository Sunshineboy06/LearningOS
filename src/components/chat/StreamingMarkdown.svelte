<script lang="ts">
  import SafeMarkdown from '../SafeMarkdown.svelte';
  import { splitStreamingMarkdown } from './streamingMarkdown';

  interface Props {
    source: string;
    compact?: boolean;
    diagrams?: boolean;
  }

  let { source, compact = true, diagrams = true }: Props = $props();
  let split = $derived(splitStreamingMarkdown(source ?? ''));
</script>

<div class="streaming-markdown" aria-busy="true">
  {#if split.stable}
    <SafeMarkdown source={split.stable} {compact} {diagrams} streaming={true} />
  {/if}
  {#if split.tail}
    <SafeMarkdown source={split.tail} {compact} {diagrams} streaming={true} />
  {/if}
</div>

<style>
  .streaming-markdown {
    min-width: 0;
  }
</style>