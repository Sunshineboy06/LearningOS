<script lang="ts">
  import { diffOutlineLines, diffWithContext } from './outlineDiff';

  interface Props {
    beforeMarkdown: string;
    afterMarkdown: string;
    beforeLabel?: string;
    afterLabel?: string;
  }

  let { beforeMarkdown, afterMarkdown, beforeLabel = '上一版', afterLabel = '当前版' }: Props = $props();

  let diff = $derived(diffOutlineLines(beforeMarkdown, afterMarkdown));
  let rows = $derived(diffWithContext(diff, 2));
</script>

<section class="outline-diff" aria-label="改稿差异">
  <div class="diff-head">
    <strong>改稿差异</strong>
    <span class="diff-stat"><span class="is-add">+{diff.added}</span> 行新增 · <span class="is-del">−{diff.removed}</span> 行删除 · {diff.unchanged} 行未改</span>
    <span class="diff-label">{beforeLabel} → {afterLabel}；旧版原文保持不变</span>
  </div>
  {#if diff.added === 0 && diff.removed === 0}
    <p class="v-hint">两版内容一致，没有文字改动。</p>
  {:else}
    <ol class="diff-list">
      {#each rows as row, i (i)}
        {#if row.type === 'gap'}
          <li class="diff-gap">{row.text}</li>
        {:else if row.type === 'added'}
          <li class="diff-row is-added"><span class="diff-mark">+</span><span class="diff-text">{row.text || ' '}</span><span class="diff-no">{row.rightNo ?? ''}</span></li>
        {:else if row.type === 'removed'}
          <li class="diff-row is-removed"><span class="diff-mark">−</span><span class="diff-text">{row.text || ' '}</span><span class="diff-no">{row.leftNo ?? ''}</span></li>
        {:else}
          <li class="diff-row is-same"><span class="diff-mark"> </span><span class="diff-text">{row.text || ' '}</span><span class="diff-no">{row.rightNo ?? ''}</span></li>
        {/if}
      {/each}
    </ol>
  {/if}
</section>

<style>
  .outline-diff { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border: 1px solid var(--rule); border-radius: 10px; background: var(--paper-2); }
  .diff-head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; font-size: 12.5px; }
  .diff-head strong { font-size: 13px; }
  .diff-stat { color: var(--ink-2); font-variant-numeric: tabular-nums; }
  .diff-stat .is-add { color: #15803d; font-weight: 600; }
  .diff-stat .is-del { color: #b42318; font-weight: 600; }
  .diff-label { color: var(--ink-3); font-size: 11.5px; }
  .diff-list { margin: 0; padding: 0; list-style: none; max-height: 360px; overflow-y: auto; border: 1px solid var(--rule); border-radius: 8px; background: var(--paper); font-family: var(--mono, ui-monospace, monospace); font-size: 12px; line-height: 1.65; }
  .diff-row { display: grid; grid-template-columns: 16px minmax(0, 1fr) 32px; gap: 6px; padding: 0 8px; white-space: pre-wrap; overflow-wrap: anywhere; }
  .diff-row.is-added { background: #ecfdf3; color: #14532d; }
  .diff-row.is-removed { background: #fef3f2; color: #7f1d1d; }
  .diff-row.is-same { color: var(--ink-2); }
  .diff-mark { text-align: center; font-weight: 700; user-select: none; }
  .diff-no { text-align: right; color: var(--ink-3); font-variant-numeric: tabular-nums; user-select: none; }
  .diff-gap { padding: 2px 8px; color: var(--ink-3); font-size: 11px; text-align: center; background: var(--paper-2); }
</style>
