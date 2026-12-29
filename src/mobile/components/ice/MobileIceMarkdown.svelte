<script module lang="ts">
  import { parseMarkdown, repairGarbledText, type MdBlock } from '../../../lib';

  const MAX_CACHE_ENTRIES = 64;
  const MAX_CACHE_CHARS = 200_000;
  type GarbleResult = ReturnType<typeof repairGarbledText>;
  const garbleCache = new Map<string, GarbleResult>();
  const parseCache = new Map<string, MdBlock[]>();

  function remember<T>(cache: Map<string, T>, key: string, value: T): T {
    if (key.length <= MAX_CACHE_CHARS) {
      if (cache.size >= MAX_CACHE_ENTRIES) {
        const oldest = cache.keys().next().value;
        if (oldest !== undefined) cache.delete(oldest);
      }
      cache.set(key, value);
    }
    return value;
  }

  function cachedRepair(source: string): GarbleResult {
    const hit = garbleCache.get(source);
    if (hit) {
      garbleCache.delete(source);
      garbleCache.set(source, hit);
      return hit;
    }
    return remember(garbleCache, source, repairGarbledText(source));
  }

  function cachedParse(source: string): MdBlock[] {
    const hit = parseCache.get(source);
    if (hit) {
      parseCache.delete(source);
      parseCache.set(source, hit);
      return hit;
    }
    return remember(parseCache, source, parseMarkdown(source));
  }
</script>

<script lang="ts">
  /**
   * 安卓端 Ice 回复的安全 Markdown + LaTeX(M)ML 排版：
   * - 只消费 src/lib 的纯 AST，全部声明式渲染，不产生原始 HTML 字符串；
   * - 使用移动端五档字阶与 --m-* 语义令牌，公式在气泡内可横向滚动不撑破布局；
   * - 流式回复按稳定块增量解析，未闭合公式/代码块先以轻量占位展示。
   */
  import {
    type MathNode,
    type MdInline
  } from '../../../lib';
  import { androidBridge } from '../../bridge';
  import {
    createStreamingMarkdownSplitter,
    splitStreamingTail,
    type StreamingPendingBlock
  } from '../../../components/chat/streamingMarkdown';

  interface Props {
    source: string;
    streaming?: boolean;
  }

  let { source, streaming = false }: Props = $props();

  const splitter = createStreamingMarkdownSplitter();
  let split = $derived(streaming ? splitter.split(source ?? '') : null);
  let tailSplit = $derived(
    split?.tail ? splitStreamingTail(split.tail) : { lead: '', pending: null }
  );
  let pending: StreamingPendingBlock | null = $derived(tailSplit.pending);
  let caretOnLastSettled = $derived(
    Boolean(streaming && split && !split.tail && split.blocks.length > 0)
  );

  let copiedKey = $state<number | null>(null);
  let copyTimer: ReturnType<typeof setTimeout> | null = null;

  async function copyCode(code: string, key: number) {
    try {
      await navigator.clipboard.writeText(code);
      copiedKey = key;
      if (copyTimer) clearTimeout(copyTimer);
      copyTimer = setTimeout(() => {
        copiedKey = null;
      }, 1600);
    } catch {
      // Clipboard unavailable in restricted context.
    }
  }

  function handleLinkClick(event: MouseEvent, href: string) {
    event.preventDefault();
    if (androidBridge.openExternal(href)) return;
    if (typeof window !== 'undefined') window.open(href, '_blank', 'noopener,noreferrer');
  }

  function repairedText(raw: string): string {
    return cachedRepair(raw || '').text || '';
  }

  function mathVariantClass(variant?: string): string {
    return variant ? `mv-${variant}` : '';
  }

  function alignStyle(align: 'left' | 'center' | 'right' | null | undefined): string | undefined {
    return align ? `text-align: ${align};` : undefined;
  }

  function calloutLabel(alert: string): string {
    switch (alert) {
      case 'note': return '说明';
      case 'tip': return '提示';
      case 'important': return '重要';
      case 'warning': return '注意';
      default: return '小心';
    }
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

{#snippet renderInlines(inlines: MdInline[])}
  {#each inlines as node, idx (idx)}
    {#if node.type === 'text'}
      {node.text}
    {:else if node.type === 'strong'}
      <strong>{@render renderInlines(node.children)}</strong>
    {:else if node.type === 'em'}
      <em>{@render renderInlines(node.children)}</em>
    {:else if node.type === 'del'}
      <del>{@render renderInlines(node.children)}</del>
    {:else if node.type === 'code'}
      <code class="ice-md-inline-code">{node.code}</code>
    {:else if node.type === 'link'}
      <a
        href={node.href}
        title={node.title}
        target="_blank"
        rel="noopener noreferrer"
        class="ice-md-link"
        onclick={(event) => handleLinkClick(event, node.href)}
      >
        {@render renderInlines(node.children)}
      </a>
    {:else if node.type === 'math'}
      <span class="ice-md-math-inline" title={node.raw}>
        <math display="inline">
          {@render renderMathList(node.nodes)}
        </math>
      </span>
    {:else if node.type === 'break'}
      <br />
    {/if}
  {/each}
{/snippet}

{#snippet renderBlocks(list: MdBlock[], depth: number, caretAtEnd: boolean)}
  {#each list as block, idx (idx)}
    {@const showCaret = caretAtEnd && idx === list.length - 1}
    {#if block.type === 'heading'}
      {#if block.level === 1}
        <h1 class="ice-md-h1">{@render renderInlines(block.children)}{#if showCaret}<span class="ice-md-caret" aria-hidden="true"></span>{/if}</h1>
      {:else if block.level === 2}
        <h2 class="ice-md-h2">{@render renderInlines(block.children)}{#if showCaret}<span class="ice-md-caret" aria-hidden="true"></span>{/if}</h2>
      {:else if block.level === 3}
        <h3 class="ice-md-h3">{@render renderInlines(block.children)}{#if showCaret}<span class="ice-md-caret" aria-hidden="true"></span>{/if}</h3>
      {:else if block.level === 4}
        <h4 class="ice-md-h4">{@render renderInlines(block.children)}{#if showCaret}<span class="ice-md-caret" aria-hidden="true"></span>{/if}</h4>
      {:else if block.level === 5}
        <h5 class="ice-md-h5">{@render renderInlines(block.children)}{#if showCaret}<span class="ice-md-caret" aria-hidden="true"></span>{/if}</h5>
      {:else}
        <h6 class="ice-md-h6">{@render renderInlines(block.children)}{#if showCaret}<span class="ice-md-caret" aria-hidden="true"></span>{/if}</h6>
      {/if}
    {:else if block.type === 'paragraph'}
      <p class="ice-md-p">{@render renderInlines(block.children)}{#if showCaret}<span class="ice-md-caret" aria-hidden="true"></span>{/if}</p>
    {:else if block.type === 'blockquote'}
      <blockquote class={block.alert ? `ice-md-quote ice-md-callout is-${block.alert}` : 'ice-md-quote'}>
        {#if block.alert}
          <span class="ice-md-callout-label">{calloutLabel(block.alert)}</span>
        {/if}
        {@render renderBlocks(block.blocks, depth + 1, false)}
      </blockquote>
    {:else if block.type === 'list'}
      {#if block.ordered}
        <ol class="ice-md-list ice-md-ol" start={block.start ?? 1}>
          {#each block.items as item, iIdx (iIdx)}
            <li class="ice-md-li" class:is-task={item.checked !== undefined}>
              {#if item.checked !== undefined}
                <span
                  class="ice-md-task-box"
                  class:is-checked={item.checked}
                  aria-label={item.checked ? '已完成' : '未完成'}
                >
                  {item.checked ? '✓' : ''}
                </span>
              {/if}
              <span class="ice-md-li-body">
                {@render renderInlines(item.children)}
                {#if item.blocks && item.blocks.length > 0}
                  <div class="ice-md-li-nested">
                    {@render renderBlocks(item.blocks, depth + 1, false)}
                  </div>
                {/if}
              </span>
            </li>
          {/each}
        </ol>
      {:else}
        <ul class="ice-md-list ice-md-ul">
          {#each block.items as item, iIdx (iIdx)}
            <li class="ice-md-li" class:is-task={item.checked !== undefined}>
              {#if item.checked !== undefined}
                <span
                  class="ice-md-task-box"
                  class:is-checked={item.checked}
                  aria-label={item.checked ? '已完成' : '未完成'}
                >
                  {item.checked ? '✓' : ''}
                </span>
              {/if}
              <span class="ice-md-li-body">
                {@render renderInlines(item.children)}
                {#if item.blocks && item.blocks.length > 0}
                  <div class="ice-md-li-nested">
                    {@render renderBlocks(item.blocks, depth + 1, false)}
                  </div>
                {/if}
              </span>
            </li>
          {/each}
        </ul>
      {/if}
      {#if showCaret}<span class="ice-md-caret" aria-hidden="true"></span>{/if}
    {:else if block.type === 'code'}
      {@const codeKey = depth * 10000 + idx}
      <div class="ice-md-code-wrap">
        <div class="ice-md-code-bar">
          <span class="ice-md-code-lang">{block.lang || '代码'}</span>
          <button
            type="button"
            class="ice-md-code-copy"
            aria-label="复制代码"
            onclick={() => copyCode(block.code, codeKey)}
          >
            {copiedKey === codeKey ? '已复制' : '复制'}
          </button>
        </div>
        <pre class="ice-md-pre"><code>{block.code}</code></pre>
      </div>
      {#if showCaret}<span class="ice-md-caret" aria-hidden="true"></span>{/if}
    {:else if block.type === 'table'}
      <div class="ice-md-table-wrap">
        <table class="ice-md-table">
          <thead>
            <tr>
              {#each block.headers as cell, cIdx (cIdx)}
                <th style={alignStyle(block.alignments[cIdx])}>
                  {@render renderInlines(cell)}
                </th>
              {/each}
            </tr>
          </thead>
          <tbody>
            {#each block.rows as row, rIdx (rIdx)}
              <tr>
                {#each row as cell, cIdx (cIdx)}
                  <td style={alignStyle(block.alignments[cIdx])}>
                    {@render renderInlines(cell)}
                  </td>
                {/each}
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      {#if showCaret}<span class="ice-md-caret" aria-hidden="true"></span>{/if}
    {:else if block.type === 'hr'}
      <hr class="ice-md-hr" />
      {#if showCaret}<span class="ice-md-caret" aria-hidden="true"></span>{/if}
    {:else if block.type === 'math'}
      <div class="ice-md-math-block" title={block.raw} data-math-block="true">
        <math display="block">
          {@render renderMathList(block.nodes)}
        </math>
      </div>
      {#if showCaret}<span class="ice-md-caret" aria-hidden="true"></span>{/if}
    {/if}
  {/each}
{/snippet}

{#snippet sourceBlocks(raw: string, caretAtEnd: boolean)}
  {@const list = cachedParse(repairedText(raw))}
  {@render renderBlocks(list, 0, caretAtEnd)}
{/snippet}

<div class="ice-markdown" class:is-streaming={streaming}>
  {#if streaming && split}
    {#each split.blocks as block, idx (idx)}
      {@render sourceBlocks(block, caretOnLastSettled && idx === split.blocks.length - 1)}
    {/each}
    {#if pending}
      {#if tailSplit.lead}
        {@render sourceBlocks(tailSplit.lead, false)}
      {/if}
      {#if pending.kind === 'code'}
        <div class="ice-md-pending-code">
          <div class="ice-md-code-bar">
            <span class="ice-md-code-lang">{pending.lang || '代码'}</span>
            <span class="ice-md-pending-label">生成中…</span>
          </div>
          <pre class="ice-md-pre"><code>{pending.code}</code></pre>
        </div>
      {:else}
        <div class="ice-md-pending-math" data-delimiter={pending.delimiter}>
          <div class="ice-md-pending-label">正在排版公式…</div>
          <pre class="ice-md-pending-math-body"><code>{pending.raw}</code></pre>
        </div>
      {/if}
    {:else if split.tail}
      {@render sourceBlocks(split.tail, true)}
    {/if}
  {:else}
    {@render sourceBlocks(source, false)}
  {/if}
</div>

<style>
  .ice-markdown {
    min-width: 0;
    max-width: 100%;
    color: var(--m-ink);
    font-family: var(--m-font-talk);
    font-size: var(--m-type-body);
    line-height: 1.72;
    overflow-wrap: anywhere;
    word-break: break-word;
  }

  .ice-markdown > :global(*:first-child) {
    margin-top: 0;
  }

  .ice-markdown > :global(*:last-child) {
    margin-bottom: 0;
  }

  .ice-markdown :global(strong),
  .ice-markdown :global(b) {
    font-weight: 600;
  }

  .ice-markdown :global(em) {
    font-style: italic;
  }

  .ice-md-h1,
  .ice-md-h2,
  .ice-md-h3,
  .ice-md-h4,
  .ice-md-h5,
  .ice-md-h6 {
    margin: 16px 0 8px;
    color: var(--m-ink);
    font-family: var(--m-font-sans);
    font-weight: 600;
    line-height: 1.4;
    letter-spacing: -0.01em;
  }

  .ice-md-h1,
  .ice-md-h2 {
    font-size: var(--m-type-title);
  }

  .ice-md-h3 {
    font-size: var(--m-type-body);
  }

  .ice-md-h4,
  .ice-md-h5,
  .ice-md-h6 {
    font-size: var(--m-type-meta);
    color: var(--m-ink-2);
    letter-spacing: 0.02em;
  }

  .ice-md-p {
    margin: 8px 0;
  }

  .ice-md-quote {
    margin: 8px 0;
    padding: 8px 16px;
    border-left: 4px solid var(--m-accent);
    border-radius: 0 12px 12px 0;
    background: var(--m-surface-soft);
    color: var(--m-ink-2);
  }

  .ice-md-callout {
    background: color-mix(in srgb, var(--m-accent-wash) 60%, var(--m-surface-soft));
  }

  .ice-md-callout-label {
    display: inline-flex;
    margin-bottom: 0;
    font-family: var(--m-font-sans);
    font-size: var(--m-type-meta);
    font-weight: 600;
    letter-spacing: 0.04em;
    color: var(--m-accent);
  }

  .ice-md-callout.is-key {
    border-left-color: var(--m-warning);
    background: var(--m-warning-wash);
  }

  .ice-md-callout.is-key .ice-md-callout-label {
    color: var(--m-warning);
  }

  .ice-md-callout.is-tip {
    border-left-color: var(--m-success);
    background: var(--m-success-wash);
  }

  .ice-md-callout.is-tip .ice-md-callout-label {
    color: var(--m-success);
  }

  .ice-md-callout.is-warning {
    border-left-color: var(--m-warning);
    background: var(--m-warning-wash);
  }

  .ice-md-callout.is-warning .ice-md-callout-label {
    color: var(--m-warning);
  }

  .ice-md-callout.is-caution {
    border-left-color: var(--m-danger);
    background: var(--m-danger-wash);
  }

  .ice-md-callout.is-caution .ice-md-callout-label {
    color: var(--m-danger);
  }

  .ice-md-list {
    margin: 8px 0;
    padding-left: 24px;
  }

  .ice-md-li {
    margin: 0;
  }

  .ice-md-li.is-task {
    list-style: none;
    margin-left: -24px;
    display: flex;
    align-items: flex-start;
    gap: 8px;
  }

  .ice-md-task-box {
    position: relative;
    top: 0.2em;
    flex-shrink: 0;
    width: 16px;
    height: 16px;
    border-radius: 4px;
    border: 1.5px solid var(--m-rule-strong);
    background: var(--m-surface);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: var(--m-type-meta);
    font-weight: 600;
    color: var(--m-primary-fg);
  }

  .ice-md-task-box.is-checked {
    border-color: var(--m-success);
    background: var(--m-success);
  }

  .ice-md-li-body {
    flex: 1;
    min-width: 0;
  }

  .ice-md-li-nested {
    margin-top: 8px;
  }

  .ice-md-inline-code {
    padding: 1px 6px;
    border: var(--m-hairline) solid var(--m-rule);
    border-radius: 6px;
    background: var(--m-surface-soft);
    color: var(--m-primary);
    font-family: var(--m-font-mono);
    font-size: calc(1em * 0.88);
  }

  .ice-md-code-wrap {
    margin: 8px 0;
    max-width: 100%;
    border: var(--m-hairline) solid var(--m-rule);
    border-radius: 12px;
    overflow: hidden;
    background: var(--m-surface-soft);
  }

  .ice-md-code-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 4px 8px 4px 16px;
    border-bottom: var(--m-hairline) solid var(--m-rule);
    background: var(--m-surface);
    color: var(--m-ink-3);
    font-family: var(--m-font-mono);
    font-size: var(--m-type-meta);
  }

  .ice-md-code-lang {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-transform: lowercase;
  }

  .ice-md-code-copy {
    min-height: 32px;
    padding: 0 8px;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: var(--m-ink-2);
    font-size: var(--m-type-meta);
    font-weight: 500;
    cursor: pointer;
  }

  .ice-md-code-copy:active {
    background: var(--m-surface-muted);
  }

  .ice-md-pre {
    margin: 0;
    padding: 16px;
    overflow-x: auto;
    -webkit-overflow-scrolling: touch;
    color: var(--m-ink);
    font-family: var(--m-font-mono);
    font-size: var(--m-type-meta);
    line-height: 1.6;
    white-space: pre;
    tab-size: 2;
  }

  .ice-md-table-wrap {
    margin: 8px 0;
    max-width: 100%;
    overflow-x: auto;
    -webkit-overflow-scrolling: touch;
    border: var(--m-hairline) solid var(--m-rule);
    border-radius: 12px;
    background: var(--m-surface);
  }

  .ice-md-table {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--m-type-meta);
    line-height: 1.55;
  }

  .ice-md-table th,
  .ice-md-table td {
    padding: 8px;
    border-bottom: var(--m-hairline) solid var(--m-rule);
    border-right: var(--m-hairline) solid var(--m-rule);
    text-align: left;
    vertical-align: top;
  }

  .ice-md-table th:last-child,
  .ice-md-table td:last-child {
    border-right: none;
  }

  .ice-md-table tbody tr:last-child td {
    border-bottom: none;
  }

  .ice-md-table th {
    background: var(--m-surface-soft);
    font-weight: 600;
    color: var(--m-ink);
  }

  .ice-md-hr {
    margin: 16px 0;
    border: none;
    border-top: var(--m-hairline) solid var(--m-rule);
  }

  .ice-md-link {
    color: var(--m-primary);
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .ice-md-math-inline {
    display: inline-block;
    vertical-align: baseline;
    max-width: 100%;
    padding: 0 0.12em;
  }

  .ice-md-math-block {
    margin: 8px 0;
    max-width: 100%;
    padding: 16px 8px;
    border: var(--m-hairline) solid var(--m-rule);
    border-radius: 12px;
    background: color-mix(in srgb, var(--m-surface-soft) 84%, var(--m-accent-wash));
    overflow-x: auto;
    overflow-y: hidden;
    -webkit-overflow-scrolling: touch;
    overscroll-behavior-x: contain;
    text-align: center;
  }

  .ice-markdown :global(math) {
    color: var(--m-ink);
    font-family: 'STIX Two Math', 'Cambria Math', 'Latin Modern Math', 'Noto Sans Math',
      'Noto Serif Math', 'Noto Serif', 'Times New Roman', serif;
    font-size: calc(1em * 1.06);
    font-style: normal;
    line-height: 1.35;
    text-align: initial;
  }

  .ice-markdown :global(math mtext) {
    font-family: var(--m-font-sans);
    font-size: calc(1em * 0.96);
  }

  .ice-md-math-block :global(math[display='block']) {
    width: max-content;
    max-width: none;
    margin: 0 auto;
    padding: 0 8px;
    font-size: calc(1em * 1.1);
    line-height: 1.5;
  }

  .ice-markdown :global(mo.mo-large) {
    font-size: calc(1em * 1.16);
  }

  .ice-markdown :global(mi.mv-bold),
  .ice-markdown :global(mi.mv-bold-italic) {
    font-weight: 600;
  }

  .ice-markdown :global(mi.mv-bold-italic) {
    font-style: italic;
  }

  .ice-markdown :global(mi.mv-normal) {
    font-style: normal;
  }

  .ice-markdown :global(mi.mv-double-struck) {
    font-weight: 600;
    letter-spacing: 0.02em;
  }

  .ice-markdown :global(mi.mv-script) {
    font-style: italic;
  }

  .ice-md-pending-code,
  .ice-md-pending-math {
    margin: 8px 0;
    border: var(--m-hairline) dashed var(--m-rule);
    border-radius: 12px;
    background: var(--m-surface-soft);
    overflow: hidden;
  }

  .ice-md-pending-code .ice-md-pre {
    background: transparent;
  }

  .ice-md-pending-math {
    padding: 8px 16px 16px;
  }

  .ice-md-pending-label {
    font-family: var(--m-font-sans);
    font-size: var(--m-type-meta);
    font-weight: 500;
    color: var(--m-ink-3);
  }

  .ice-md-pending-math-body {
    margin: 8px 0 0;
    overflow-x: auto;
    color: var(--m-ink-2);
    font-family: var(--m-font-mono);
    font-size: var(--m-type-meta);
    line-height: 1.6;
    white-space: pre-wrap;
  }

  .ice-md-caret {
    position: relative;
    left: 2px;
    display: inline-block;
    width: 2px;
    height: 1em;
    margin-left: 0;
    vertical-align: -0.12em;
    border-radius: 1px;
    background: var(--m-accent);
    animation: ice-md-caret-blink 0.95s steps(2, start) infinite;
  }

  @keyframes ice-md-caret-blink {
    0%,
    50% {
      opacity: 1;
    }
    50.1%,
    100% {
      opacity: 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .ice-md-caret {
      animation: none;
    }
  }
</style>
