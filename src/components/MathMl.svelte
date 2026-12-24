<script lang="ts">
  import type { MathNode } from '../lib';

  interface Props {
    nodes: MathNode[];
  }

  let { nodes }: Props = $props();

  function mathVariantClass(variant?: string): string {
    return variant ? `mv-${variant}` : '';
  }
</script>

{#snippet renderMathList(list: MathNode[])}
  {#each list as node, idx (idx)}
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
      >
        {node.text}
      </mo>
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
      <msqrt>
        <mrow>{@render renderMathList(node.content)}</mrow>
      </msqrt>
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

{@render renderMathList(nodes)}

<style>
  mi.mv-bold,
  mi.mv-bold-italic {
    font-weight: 700;
  }
  mi.mv-normal {
    font-style: normal;
  }
  mi.mv-double-struck {
    font-weight: 700;
    letter-spacing: 0.02em;
  }
  mi.mv-script {
    font-style: italic;
  }
  mo.mo-large {
    font-size: 1.15em;
  }
</style>
