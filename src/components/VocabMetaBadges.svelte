<script lang="ts">
  import type { VocabWordMeta } from '../lib';
  import { vocabMetaBadges } from './vocabMeta';

  interface Props {
    meta?: VocabWordMeta | null;
    compact?: boolean;
  }

  let { meta, compact = false }: Props = $props();
  let badges = $derived(vocabMetaBadges(meta));
</script>

{#if badges.length > 0}
  <span class="meta-badges" class:is-compact={compact} aria-label="单词考频与难度">
    {#each badges as badge (badge.key)}
      <span class="meta-badge tone-{badge.tone}">{badge.label}</span>
    {/each}
  </span>
{/if}

<style>
  .meta-badges {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px;
    max-width: 100%;
  }

  .meta-badge {
    display: inline-flex;
    align-items: center;
    padding: 2px 8px;
    border-radius: 99px;
    border: 1px solid var(--rule);
    background: var(--paper-2);
    color: var(--ink-2);
    font-size: 11px;
    font-weight: 600;
    line-height: 1.5;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  .meta-badges.is-compact {
    gap: 4px;
  }

  .meta-badges.is-compact .meta-badge {
    padding: 1px 7px;
    font-size: 10.5px;
  }

  .meta-badge.tone-exam {
    background: var(--brass-wash);
    border-color: transparent;
    color: var(--brass-ink);
  }

  .meta-badge.tone-diff-basic {
    background: var(--green-wash);
    border-color: transparent;
    color: var(--green-800);
  }

  .meta-badge.tone-diff-core {
    background: var(--accent-wash);
    border-color: transparent;
    color: var(--green-800);
  }

  .meta-badge.tone-diff-advanced {
    background: var(--brass-wash);
    border-color: transparent;
    color: var(--brass-ink);
  }

  .meta-badge.tone-diff-hard {
    background: var(--danger-wash);
    border-color: transparent;
    color: var(--danger);
  }

  .meta-badge.tone-cefr,
  .meta-badge.tone-rank {
    background: var(--paper-2);
    color: var(--ink-2);
  }
</style>
