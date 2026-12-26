<script lang="ts">
  import SafeMarkdown from '../SafeMarkdown.svelte';
  import {
    createStreamingMarkdownSplitter,
    splitStreamingTail,
    type StreamingPendingBlock,
    type StreamingTailSplit
  } from './streamingMarkdown';

  interface Props {
    source: string;
    compact?: boolean;
    diagrams?: boolean;
  }

  let { source, compact = true, diagrams = true }: Props = $props();
  const splitter = createStreamingMarkdownSplitter();
  let split = $derived(splitter.split(source ?? ''));
  let tailSplit: StreamingTailSplit = $derived(
    split.tail ? splitStreamingTail(split.tail) : { lead: '', pending: null }
  );
  let pending: StreamingPendingBlock | null = $derived(tailSplit.pending);
  let usesDiagramPlaceholder = $derived(
    pending?.kind === 'code' && isDiagramFenceLang(pending.lang)
  );

  function isDiagramFenceLang(lang: string): boolean {
    const normalized = lang.trim().toLowerCase();
    return ['lo-visual', 'lo_visual', 'lo-widget', 'lo-interactive',
      'lo-scene3d', 'scene3d', 'lo_scene3d', 'lo-scene-3d',
      'lo-diagram', 'diagram', 'lo_diagram'].includes(normalized);
  }
</script>

<div class="streaming-markdown" class:is-compact={compact} aria-busy="true">
  {#each split.blocks as block, index (index)}
    <SafeMarkdown source={block} {compact} {diagrams} streaming={true} chunk={true} />
  {/each}
  {#if pending && !usesDiagramPlaceholder}
    {#if tailSplit.lead}
      <SafeMarkdown source={tailSplit.lead} {compact} {diagrams} streaming={true} chunk={true} />
    {/if}
    {#if pending.kind === 'code'}
      <div class="streaming-code">
        <div class="streaming-code-bar"><span>{pending.lang || '代码'}</span></div>
        <pre class="streaming-code-body"><code>{pending.code}</code></pre>
      </div>
    {:else}
      <div class="streaming-math" data-delimiter={pending.delimiter}>
        <pre class="streaming-math-body"><code>{pending.raw}</code></pre>
      </div>
    {/if}
  {:else if split.tail}
    <SafeMarkdown source={split.tail} {compact} {diagrams} streaming={true} chunk={true} />
  {/if}
</div>

<style>
  .streaming-markdown {
    min-width: 0;
  }

  /* Adjacent chunk components keep their natural margins; trim only the outer edges. */
  .streaming-markdown > :global(.safe-md:first-child > :first-child) {
    margin-top: 0;
  }
  .streaming-markdown > :global(.safe-md:last-child > :last-child) {
    margin-bottom: 0;
  }

  .streaming-code {
    margin: 0.85em 0;
    border: 1px solid var(--rule);
    border-radius: 10px;
    overflow: hidden;
    background: var(--surface-subtle);
  }
  .streaming-code-bar {
    padding: 5px 12px;
    background: var(--paper);
    border-bottom: 1px solid var(--rule);
    font-family: var(--font-mono);
    font-size: 11.5px;
    color: var(--ink-3);
  }
  .streaming-code-body,
  .streaming-math-body {
    margin: 0;
    padding: 12px 14px;
    overflow-x: auto;
    font-family: var(--font-mono);
    font-size: 0.87em;
    line-height: 1.55;
    color: var(--ink);
    white-space: pre;
  }

  .streaming-math {
    margin: 0.9em 0;
    padding: 12px 16px;
    border: 1px solid var(--rule);
    border-radius: 10px;
    background: var(--surface-subtle);
  }
  .streaming-math-body {
    padding: 0;
    text-align: center;
    white-space: pre-wrap;
  }

  .is-compact .streaming-code,
  .is-compact .streaming-math {
    margin: 0.55em 0;
  }
</style>
