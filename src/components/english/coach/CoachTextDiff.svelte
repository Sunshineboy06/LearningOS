<script lang="ts">
  interface Props {
    before: string;
    after: string;
  }

  let { before, after }: Props = $props();

  interface Part {
    kind: 'same' | 'del' | 'ins';
    text: string;
  }

  function tokenize(text: string): string[] {
    return text.match(/\s+|[A-Za-z0-9]+(?:['’\-][A-Za-z0-9]+)*|[\u4e00-\u9fff]|[^\s]/g) ?? [];
  }

  function buildDiff(a: string, b: string): Part[] | null {
    const left = tokenize(a);
    const right = tokenize(b);
    if (left.length === 0 && right.length === 0) return [];
    if (left.length * right.length > 160_000) return null;
    const n = left.length;
    const m = right.length;
    const table: Uint16Array[] = [];
    for (let i = 0; i <= n; i += 1) table.push(new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i -= 1) {
      for (let j = m - 1; j >= 0; j -= 1) {
        table[i][j] = left[i] === right[j]
          ? table[i + 1][j + 1] + 1
          : Math.max(table[i + 1][j], table[i][j + 1]);
      }
    }
    const parts: Part[] = [];
    const push = (kind: Part['kind'], text: string) => {
      const last = parts[parts.length - 1];
      if (last && last.kind === kind) last.text += text;
      else parts.push({ kind, text });
    };
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (left[i] === right[j]) {
        push('same', left[i]);
        i += 1;
        j += 1;
      } else if (table[i + 1][j] >= table[i][j + 1]) {
        push('del', left[i]);
        i += 1;
      } else {
        push('ins', right[j]);
        j += 1;
      }
    }
    while (i < n) {
      push('del', left[i]);
      i += 1;
    }
    while (j < m) {
      push('ins', right[j]);
      j += 1;
    }
    return parts;
  }

  let parts = $derived(buildDiff(before, after));
</script>

<div class="text-diff" aria-label="修改前后对照">
  <div class="diff-legend">
    <span class="legend del">删除</span>
    <span class="legend ins">新增</span>
  </div>
  {#if parts}
    <p class="diff-body" lang="en">
      {#each parts as part, index (index)}
        {#if part.kind === 'same'}
          <span>{part.text}</span>
        {:else if part.kind === 'del'}
          <del>{part.text}</del>
        {:else}
          <ins>{part.text}</ins>
        {/if}
      {/each}
    </p>
  {:else}
    <div class="diff-fallback">
      <div>
        <span class="fallback-label">修改前</span>
        <p lang="en">{before}</p>
      </div>
      <div>
        <span class="fallback-label">修改后</span>
        <p lang="en">{after}</p>
      </div>
    </div>
  {/if}
</div>

<style>
  .text-diff {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .diff-legend {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 10.5px;
  }

  .legend {
    display: inline-flex;
    align-items: center;
    padding: 0 6px;
    border-radius: 5px;
    line-height: 1.7;
  }

  .legend.del {
    background: var(--danger-wash);
    color: var(--danger);
  }

  .legend.ins {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .diff-body {
    margin: 0;
    padding: 9px 11px;
    border: 1px solid var(--rule);
    border-radius: 9px;
    background: var(--card);
    font-family: var(--font-display);
    font-size: 14px;
    line-height: 1.8;
    color: var(--ink);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .diff-body del {
    color: var(--danger);
    background: var(--danger-wash);
    border-radius: 3px;
    padding: 0 1px;
    text-decoration: line-through;
  }

  .diff-body ins {
    color: var(--green-800);
    background: var(--green-wash);
    border-radius: 3px;
    padding: 0 1px;
    text-decoration: none;
  }

  .diff-fallback {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }

  .diff-fallback > div {
    padding: 8px 10px;
    border: 1px solid var(--rule);
    border-radius: 9px;
    background: var(--card);
    min-width: 0;
  }

  .fallback-label {
    display: block;
    margin-bottom: 3px;
    font-size: 10.5px;
    font-weight: 700;
    color: var(--ink-3);
  }

  .diff-fallback p {
    margin: 0;
    font-family: var(--font-display);
    font-size: 13px;
    line-height: 1.7;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  @media (max-width: 719px) {
    .diff-fallback {
      grid-template-columns: 1fr;
    }
  }
</style>
