<script lang="ts">
  import { latexToMathNodes, type MathNode } from '../../lib';

  interface Props {
    raw: string;
    display?: boolean;
  }

  let { raw, display = false }: Props = $props();

  let parsed = $derived.by<{ ok: true; nodes: MathNode[] } | { ok: false }>(() => {
    try {
      return { ok: true, nodes: latexToMathNodes(raw) };
    } catch {
      return { ok: false };
    }
  });

  function mathVariantClass(variant?: string): string {
    return variant ? `mv-${variant}` : '';
  }
</script>

{#snippet renderMathList(nodes: MathNode[])}
  {#each nodes as node, idx (idx)}
    {#if node.kind === 'mi'}
      <mi class={mathVariantClass(node.variant)}>{node.text}</mi>
    {:else if node.kind === 'mn'}
      <mn>{node.text}</mn>
    {:else if node.kind === 'mo'}
      <mo
        class:mo-large={node.largeop}
        stretchy={node.stretchy ? 'true' : undefined}
        fence={node.fence ? 'true' : undefined}
        largeop={node.largeop ? 'true' : undefined}
      >{node.text}</mo>
    {:else if node.kind === 'mtext'}
      <mtext>{node.text}</mtext>
    {:else if node.kind === 'mspace'}
      <mspace width={node.width}></mspace>
    {:else if node.kind === 'mrow'}
      <mrow>{@render renderMathList(node.children)}</mrow>
    {:else if node.kind === 'mfrac'}
      <mfrac>
        <mrow>{@render renderMathList(node.numerator)}</mrow>
        <mrow>{@render renderMathList(node.denominator)}</mrow>
      </mfrac>
    {:else if node.kind === 'msqrt'}
      <msqrt>{@render renderMathList(node.content)}</msqrt>
    {:else if node.kind === 'mroot'}
      <mroot>
        <mrow>{@render renderMathList(node.content)}</mrow>
        <mrow>{@render renderMathList(node.index)}</mrow>
      </mroot>
    {:else if node.kind === 'msup'}
      <msup>
        <mrow>{@render renderMathList(node.base)}</mrow>
        <mrow>{@render renderMathList(node.sup)}</mrow>
      </msup>
    {:else if node.kind === 'msub'}
      <msub>
        <mrow>{@render renderMathList(node.base)}</mrow>
        <mrow>{@render renderMathList(node.sub)}</mrow>
      </msub>
    {:else if node.kind === 'msubsup'}
      <msubsup>
        <mrow>{@render renderMathList(node.base)}</mrow>
        <mrow>{@render renderMathList(node.sub)}</mrow>
        <mrow>{@render renderMathList(node.sup)}</mrow>
      </msubsup>
    {:else if node.kind === 'mover'}
      <mover accent={node.accent ? 'true' : undefined}>
        <mrow>{@render renderMathList(node.base)}</mrow>
        <mrow>{@render renderMathList(node.over)}</mrow>
      </mover>
    {:else if node.kind === 'munder'}
      <munder accentunder={node.accentunder ? 'true' : undefined}>
        <mrow>{@render renderMathList(node.base)}</mrow>
        <mrow>{@render renderMathList(node.under)}</mrow>
      </munder>
    {:else if node.kind === 'munderover'}
      <munderover>
        <mrow>{@render renderMathList(node.base)}</mrow>
        <mrow>{@render renderMathList(node.under)}</mrow>
        <mrow>{@render renderMathList(node.over)}</mrow>
      </munderover>
    {:else if node.kind === 'mtable'}
      <mrow>
        {#if node.open}
          <mo fence="true" stretchy="true">{node.open}</mo>
        {/if}
        <mtable>
          {#each node.rows as row, rIdx (rIdx)}
            <mtr>
              {#each row as cell, cIdx (cIdx)}
                <mtd>{@render renderMathList(cell)}</mtd>
              {/each}
            </mtr>
          {/each}
        </mtable>
        {#if node.close}
          <mo fence="true" stretchy="true">{node.close}</mo>
        {/if}
      </mrow>
    {/if}
  {/each}
{/snippet}

{#if parsed.ok}
  <math class="reader-math" display={display ? 'block' : 'inline'} title={raw}>
    {@render renderMathList(parsed.nodes)}
  </math>
{:else}
  <span class="reader-math-fallback">{raw}</span>
{/if}

<style>
  .reader-math {
    font-family: 'Cambria Math', 'Latin Modern Math', 'STIX Two Math', 'Times New Roman', serif;
    font-size: 1.05em;
    color: inherit;
  }

  .reader-math-fallback {
    font-family: var(--font-mono);
    font-size: 0.92em;
    white-space: pre-wrap;
  }
</style>
