<script lang="ts">
  import ReaderMath from './ReaderMath.svelte';
  import { splitFormulaSegments } from './materialText';

  interface Props {
    source: string;
    /** Headings and list items keep formulas in the text flow instead of a display block. */
    inlineOnly?: boolean;
  }

  let { source, inlineOnly = false }: Props = $props();

  let segments = $derived(splitFormulaSegments(source));
</script>

{#each segments as segment, idx (idx)}
  {#if segment.type === 'text'}
    {segment.text}
  {:else if segment.display && !inlineOnly}
    <span class="reader-math-block" data-math-display><ReaderMath raw={segment.text} display /></span>
  {:else}
    <span class="reader-math-inline"><ReaderMath raw={segment.text} /></span>
  {/if}
{/each}

<style>
  .reader-math-inline {
    display: inline-block;
    vertical-align: baseline;
    padding: 0 2px;
    max-width: 100%;
  }

  .reader-math-block {
    display: block;
    margin: 0.7em 0;
    padding: 10px 14px;
    overflow-x: auto;
    text-align: center;
    background: var(--paper-2);
    border: 1px solid var(--rule);
    border-radius: 10px;
  }

  .reader-math-inline :global(.reader-math),
  .reader-math-block :global(.reader-math) {
    color: inherit;
  }
</style>
