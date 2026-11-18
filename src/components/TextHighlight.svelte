<script lang="ts">
  interface Props {
    sentence: string;
    forms: string[];
    blank?: boolean;
  }

  let { sentence, forms, blank = false }: Props = $props();

  type Segment = { text: string; hit: boolean };

  function escapeRegex(value: string): string {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  let segments = $derived.by<Segment[]>(() => {
    const clean = forms
      .map((f) => f.trim())
      .filter(Boolean)
      .sort((a, b) => b.length - a.length);
    if (clean.length === 0 || !sentence) return [{ text: sentence, hit: false }];

    const pattern = new RegExp(`\\b(${clean.map(escapeRegex).join('|')})\\b`, 'gi');
    const out: Segment[] = [];
    let lastIndex = 0;
    for (const match of sentence.matchAll(pattern)) {
      const idx = match.index ?? 0;
      if (idx > lastIndex) {
        out.push({ text: sentence.slice(lastIndex, idx), hit: false });
      }
      out.push({ text: match[0], hit: true });
      lastIndex = idx + match[0].length;
    }
    if (lastIndex < sentence.length) {
      out.push({ text: sentence.slice(lastIndex), hit: false });
    }
    return out.length ? out : [{ text: sentence, hit: false }];
  });
</script>

{#each segments as seg}
  {#if seg.hit}
    {#if blank}
      <span class="blank-slot" aria-label="待回忆单词">______</span>
    {:else}
      <mark class="word-mark">{seg.text}</mark>
    {/if}
  {:else}
    {seg.text}
  {/if}
{/each}

<style>
  .word-mark {
    background: var(--brass-wash);
    box-shadow: 0 0 0 1px var(--brass-soft);
    color: var(--ink);
    font-weight: 600;
    padding: 0 3px;
    border-radius: 3px;
    text-decoration: underline;
    text-decoration-color: var(--brass);
    text-decoration-thickness: 1.5px;
    text-underline-offset: 2px;
  }

  .blank-slot {
    display: inline-block;
    min-width: 4.5ch;
    text-align: center;
    color: var(--green-700);
    font-weight: 600;
    letter-spacing: 0.04em;
    border-bottom: 1.5px dashed var(--brass);
    padding: 0 4px;
  }
</style>
