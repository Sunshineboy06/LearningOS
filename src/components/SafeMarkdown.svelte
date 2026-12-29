<script module lang="ts">
  import { parseMarkdown, repairGarbledText, type MdBlock } from '../lib';

  const MAX_CACHE_ENTRIES = 64;
  const MAX_CACHE_CHARS = 300_000;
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

  function cachedRepairGarbledText(source: string): GarbleResult {
    const hit = garbleCache.get(source);
    if (hit) {
      // Refresh recency so the active streaming chunks stay cached.
      garbleCache.delete(source);
      garbleCache.set(source, hit);
      return hit;
    }
    return remember(garbleCache, source, repairGarbledText(source));
  }

  function cachedParseMarkdown(source: string): MdBlock[] {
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
  import DiagramBlock from './DiagramBlock.svelte';
  import Scene3DLoader from './Scene3DLoader.svelte';
  import VisualWidgetBlock from './VisualWidgetBlock.svelte';
  import {
    parseDiagramSpec,
    parseScene3DSpec,
    parseVisualSpec,
    type MathNode,
    type MdInline
  } from '../lib';

  interface Props {
    source: string;
    compact?: boolean;
    /** Parse and draw `lo-diagram` teaching fences locally. Off by default for ordinary content. */
    diagrams?: boolean;
    /** While streaming, an unfinished diagram fence shows a quiet placeholder instead of source. */
    streaming?: boolean;
    /** Start diagram annotation labels hidden (recall practice copies). */
    diagramLabelsHidden?: boolean;
    /** Markdown files (读材料 / 考点梳理): pause display when unrepairable garbled text remains. */
    strict?: boolean;
    /** One settled slice of a larger streaming message: keep outer child margins so chunks space naturally. */
    chunk?: boolean;
  }

  let { source, compact = false, diagrams = false, streaming = false, diagramLabelsHidden = false, strict = false, chunk = false }: Props = $props();

  let garble = $derived(cachedRepairGarbledText(source || ''));
  let blocks = $derived(cachedParseMarkdown(garble.text || ''));
  let showUnrepaired = $state(false);
  let lastSource = $state('');
  $effect(() => {
    if (source !== lastSource) {
      lastSource = source;
      showUnrepaired = false;
    }
  });
  let copiedIndex = $state<number | null>(null);
  let copyTimer: ReturnType<typeof setTimeout> | null = null;
  const diagramCache = new Map<string, ReturnType<typeof parseDiagramSpec>>();
  const sceneCache = new Map<string, ReturnType<typeof parseScene3DSpec>>();
  const visualCache = new Map<string, ReturnType<typeof parseVisualSpec>>();

  function diagramFenceKind(lang: string): 'visual' | 'diagram' | 'scene3d' | null {
    const normalized = lang.trim().toLowerCase();
    if (['lo-visual', 'lo_visual', 'lo-widget', 'lo-interactive'].includes(normalized)) return 'visual';
    if (['lo-scene3d', 'scene3d', 'lo_scene3d', 'lo-scene-3d'].includes(normalized)) return 'scene3d';
    if (['lo-diagram', 'diagram', 'lo_diagram'].includes(normalized)) return 'diagram';
    return null;
  }

  function visualResult(code: string) {
    let result = visualCache.get(code);
    if (!result) {
      result = parseVisualSpec(code);
      if (visualCache.size > 40) visualCache.clear();
      visualCache.set(code, result);
    }
    return result;
  }

  function diagramResult(code: string) {
    let result = diagramCache.get(code);
    if (!result) {
      result = parseDiagramSpec(code);
      if (diagramCache.size > 60) diagramCache.clear();
      diagramCache.set(code, result);
    }
    return result;
  }

  function sceneResult(code: string) {
    let result = sceneCache.get(code);
    if (!result) {
      result = parseScene3DSpec(code);
      if (sceneCache.size > 40) sceneCache.clear();
      sceneCache.set(code, result);
    }
    return result;
  }

  async function copyCode(code: string, key: number) {
    try {
      await navigator.clipboard.writeText(code);
      copiedIndex = key;
      if (copyTimer) clearTimeout(copyTimer);
      copyTimer = setTimeout(() => {
        copiedIndex = null;
      }, 1600);
    } catch {
      // Clipboard unavailable in restricted context
    }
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
      <code class="md-inline-code">{node.code}</code>
    {:else if node.type === 'link'}
      <a
        href={node.href}
        title={node.title}
        target="_blank"
        rel="noopener noreferrer"
        class="md-link"
      >
        {@render renderInlines(node.children)}
      </a>
    {:else if node.type === 'math'}
      <span class="md-math-inline" title={node.raw}>
        <math display="inline">
          {@render renderMathList(node.nodes)}
        </math>
      </span>
    {:else if node.type === 'break'}
      <br />
    {/if}
  {/each}
{/snippet}

{#snippet renderBlocks(list: MdBlock[], depth: number)}
  {#each list as block, idx (idx)}
    {#if block.type === 'heading'}
      {#if block.level === 1}
        <h1 class="md-h1">{@render renderInlines(block.children)}</h1>
      {:else if block.level === 2}
        <h2 class="md-h2">{@render renderInlines(block.children)}</h2>
      {:else if block.level === 3}
        <h3 class="md-h3">{@render renderInlines(block.children)}</h3>
      {:else if block.level === 4}
        <h4 class="md-h4">{@render renderInlines(block.children)}</h4>
      {:else if block.level === 5}
        <h5 class="md-h5">{@render renderInlines(block.children)}</h5>
      {:else}
        <h6 class="md-h6">{@render renderInlines(block.children)}</h6>
      {/if}
    {:else if block.type === 'paragraph'}
      <p class="md-p">{@render renderInlines(block.children)}</p>
    {:else if block.type === 'blockquote'}
      <blockquote class={block.alert ? `md-quote md-callout is-${block.alert}` : 'md-quote'}>
        {#if block.alert}
          <span class="md-callout-label">{calloutLabel(block.alert)}</span>
        {/if}
        {@render renderBlocks(block.blocks, depth + 1)}
      </blockquote>
    {:else if block.type === 'list'}
      {#if block.ordered}
        <ol class="md-list md-ol" start={block.start ?? 1}>
          {#each block.items as item, iIdx (iIdx)}
            <li class="md-li" class:is-task={item.checked !== undefined}>
              {#if item.checked !== undefined}
                <span
                  class="md-task-box"
                  class:is-checked={item.checked}
                  aria-label={item.checked ? '已完成' : '未完成'}
                >
                  {item.checked ? '✓' : ''}
                </span>
              {/if}
              <span class="md-li-body">
                {@render renderInlines(item.children)}
                {#if item.blocks && item.blocks.length > 0}
                  <div class="md-li-nested">
                    {@render renderBlocks(item.blocks, depth + 1)}
                  </div>
                {/if}
              </span>
            </li>
          {/each}
        </ol>
      {:else}
        <ul class="md-list md-ul">
          {#each block.items as item, iIdx (iIdx)}
            <li class="md-li" class:is-task={item.checked !== undefined}>
              {#if item.checked !== undefined}
                <span
                  class="md-task-box"
                  class:is-checked={item.checked}
                  aria-label={item.checked ? '已完成' : '未完成'}
                >
                  {item.checked ? '✓' : ''}
                </span>
              {/if}
              <span class="md-li-body">
                {@render renderInlines(item.children)}
                {#if item.blocks && item.blocks.length > 0}
                  <div class="md-li-nested">
                    {@render renderBlocks(item.blocks, depth + 1)}
                  </div>
                {/if}
              </span>
            </li>
          {/each}
        </ul>
      {/if}
    {:else if block.type === 'code'}
      {#if diagrams && diagramFenceKind(block.lang)}
        {#if block.unclosed && streaming}
          <div class="md-diagram-placeholder" role="status">
            {diagramFenceKind(block.lang) === 'scene3d'
              ? '正在准备三维场景…'
              : diagramFenceKind(block.lang) === 'visual'
                ? '正在绘制交互图解…'
                : '正在绘制图形…'}
          </div>
        {:else if diagramFenceKind(block.lang) === 'visual'}
          {@const result = block.unclosed ? { ok: false as const, error: '交互图解内容没有写完' } : visualResult(block.code)}
          {#if result.ok}
            {#key block.code}
              <VisualWidgetBlock spec={result.spec} {compact} />
            {/key}
          {:else}
            <div class="md-diagram-fallback" role="note">
              <p class="md-diagram-fallback-title">这个交互图解暂时无法显示：{result.error}</p>
              <details class="md-diagram-source">
                <summary>查看图解源码</summary>
                <pre class="md-pre"><code>{block.code}</code></pre>
              </details>
            </div>
          {/if}
        {:else if diagramFenceKind(block.lang) === 'scene3d'}
          {@const result = block.unclosed ? { ok: false as const, error: '图形内容没有写完' } : sceneResult(block.code)}
          {#if result.ok}
            {#key block.code}
              <Scene3DLoader spec={result.spec} {compact} />
            {/key}
          {:else}
            <div class="md-diagram-fallback" role="note">
              <p class="md-diagram-fallback-title">这个三维场景暂时无法显示：{result.error}</p>
              <details class="md-diagram-source">
                <summary>查看绘图源码</summary>
                <pre class="md-pre"><code>{block.code}</code></pre>
              </details>
            </div>
          {/if}
        {:else}
          {@const result = block.unclosed ? { ok: false as const, error: '图形内容没有写完' } : diagramResult(block.code)}
          {#if result.ok}
            {#key `${block.code}:${diagramLabelsHidden ? 'h' : 's'}`}
              <DiagramBlock spec={result.spec} {compact} initialHideLabels={diagramLabelsHidden ? true : undefined} />
            {/key}
          {:else}
            <div class="md-diagram-fallback" role="note">
              <p class="md-diagram-fallback-title">这张图暂时无法显示：{result.error}</p>
              <details class="md-diagram-source">
                <summary>查看绘图源码</summary>
                <pre class="md-pre"><code>{block.code}</code></pre>
              </details>
            </div>
          {/if}
        {/if}
      {:else}
        {@const codeKey = depth * 10000 + idx}
        <div class="md-code-wrap">
          <div class="md-code-bar">
            <span class="md-code-lang">{block.lang || '代码'}</span>
            <button
              type="button"
              class="md-code-copy"
              onclick={() => copyCode(block.code, codeKey)}
            >
              {copiedIndex === codeKey ? '已复制' : '复制'}
            </button>
          </div>
          <pre class="md-pre"><code>{block.code}</code></pre>
        </div>
      {/if}
    {:else if block.type === 'table'}
      <div class="md-table-wrap">
        <table class="md-table">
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
    {:else if block.type === 'hr'}
      <hr class="md-hr" />
    {:else if block.type === 'math'}
      <div class="md-math-block" title={block.raw}>
        <math display="block">
          {@render renderMathList(block.nodes)}
        </math>
      </div>
    {/if}
  {/each}
{/snippet}

<div class="safe-md" class:is-compact={compact} class:is-chunk={chunk}>
  {#if garble.repaired && !garble.remaining && !compact}
    <p class="md-garble-note" role="status">检测到乱码，已自动修复后再显示。</p>
  {:else if garble.repaired && garble.remaining && !compact}
    <p class="md-garble-note" role="status">检测到部分乱码，已尽量修复后再显示。</p>
  {/if}
  {#if garble.remaining && strict && !showUnrepaired}
    <div class="md-garble-block" role="alert">
      <p class="md-garble-title">检测到乱码，已暂停显示这份内容</p>
      <p class="md-garble-desc">
        这段 Markdown 里有无法自动修复的乱码字符。建议重新生成或重新导入；如果你确定要看，也可以展开原文。
      </p>
      <button type="button" class="md-garble-btn" onclick={() => (showUnrepaired = true)}>仍然显示</button>
    </div>
  {:else}
    {@render renderBlocks(blocks, 0)}
  {/if}
</div>

<style>
  .safe-md {
    color: var(--ink);
    font-size: 14.5px;
    line-height: 1.72;
    word-break: break-word;
    overflow-wrap: anywhere;
  }
  .md-garble-note {
    margin: 0 0 10px;
    padding: 6px 10px;
    border-radius: 9px;
    background: var(--brass-wash, #fff3dc);
    color: var(--brass-ink, #8a5a12);
    font-size: 12.5px;
    line-height: 1.5;
  }
  .md-garble-block {
    padding: 14px 16px;
    border-radius: 12px;
    border: 1px dashed color-mix(in srgb, var(--danger, #a4442d) 45%, var(--rule));
    background: color-mix(in srgb, var(--danger, #a4442d) 6%, var(--card));
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .md-garble-title { margin: 0; font-size: 13.5px; font-weight: 700; color: var(--ink); }
  .md-garble-desc { margin: 0; font-size: 12.8px; line-height: 1.6; color: var(--ink-2); }
  .md-garble-btn {
    align-self: flex-start;
    margin-top: 4px;
    padding: 5px 11px;
    border-radius: 8px;
    border: 1px solid var(--rule);
    background: var(--card);
    color: var(--ink-2);
    font: inherit;
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
  }
  .md-garble-btn:hover { border-color: var(--danger, #a4442d); color: var(--danger, #a4442d); }

  .safe-md.is-compact {
    font-size: 13.5px;
    line-height: 1.6;
  }

  /* Document reading (reader markdown view & generated-file preview): inherit the reader's type settings. */
  :global(.markdown-body) .safe-md {
    font-size: inherit;
    line-height: inherit;
  }

  :global(.markdown-body) .md-h1 {
    font-size: 1.78em;
    line-height: 1.25;
    margin: 0.2em 0 0.8em;
    padding-bottom: 0.4em;
    border-bottom: 2px solid color-mix(in srgb, var(--accent) 28%, var(--rule));
  }

  :global(.markdown-body) .md-h2 {
    font-size: 1.34em;
    margin: 1.5em 0 0.6em;
    padding-left: 0.55em;
    border-left: 3px solid var(--accent);
  }

  :global(.markdown-body) .md-h3 {
    font-size: 1.12em;
    margin: 1.2em 0 0.45em;
  }

  :global(.markdown-body) .md-p {
    margin: 0.78em 0;
  }

  :global(.markdown-body) .md-quote {
    padding: 10px 14px;
  }

  :global(.markdown-body) .md-table th {
    background: color-mix(in srgb, var(--accent) 6%, var(--surface-subtle));
  }

  .safe-md:not(.is-chunk) :global(*:first-child) {
    margin-top: 0;
  }

  .safe-md:not(.is-chunk) :global(*:last-child) {
    margin-bottom: 0;
  }

  .md-h1,
  .md-h2,
  .md-h3,
  .md-h4,
  .md-h5,
  .md-h6 {
    color: var(--ink);
    font-family: var(--sans);
    font-weight: 700;
    line-height: 1.35;
    margin: 1.15em 0 0.5em;
    letter-spacing: -0.01em;
  }

  .md-h1 {
    font-size: 1.45em;
    padding-bottom: 0.3em;
    border-bottom: 1px solid var(--rule);
  }

  .md-h2 {
    font-size: 1.25em;
  }

  .md-h3 {
    font-size: 1.12em;
  }

  .md-h4,
  .md-h5,
  .md-h6 {
    font-size: 1em;
  }

  .is-compact .md-h1 {
    font-size: 1.22em;
    margin: 0.8em 0 0.35em;
  }

  .is-compact .md-h2 {
    font-size: 1.12em;
    margin: 0.75em 0 0.3em;
  }

  .is-compact .md-h3 {
    font-size: 1.04em;
    margin: 0.65em 0 0.25em;
  }

  .md-p {
    margin: 0.65em 0;
  }

  .is-compact .md-p {
    margin: 0.45em 0;
  }

  .md-quote {
    margin: 0.8em 0;
    padding: 8px 14px;
    border-left: 3px solid var(--accent);
    background: var(--surface-subtle);
    border-radius: 0 8px 8px 0;
    color: var(--ink-2);
  }

  .md-callout {
    padding: 10px 14px;
    border-left-width: 4px;
    background: color-mix(in srgb, var(--accent) 7%, var(--surface-subtle));
  }

  .md-callout-label {
    display: inline-flex;
    margin-bottom: 2px;
    font-family: var(--sans);
    font-size: 0.78em;
    font-weight: 700;
    letter-spacing: 0.04em;
    color: var(--accent);
  }

  .md-callout.is-key {
    border-left-color: var(--brass, #d99a1e);
    background: color-mix(in srgb, var(--brass, #d99a1e) 9%, var(--surface-subtle));
  }
  .md-callout.is-key .md-callout-label { color: var(--brass-ink, #8a5a12); }

  .md-callout.is-note {
    border-left-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 7%, var(--surface-subtle));
  }

  .md-callout.is-tip {
    border-left-color: var(--success, #257d64);
    background: color-mix(in srgb, var(--success, #257d64) 8%, var(--surface-subtle));
  }
  .md-callout.is-tip .md-callout-label { color: var(--success, #257d64); }

  .md-callout.is-important {
    border-left-color: var(--green-700);
    background: color-mix(in srgb, var(--green-700) 8%, var(--surface-subtle));
  }
  .md-callout.is-important .md-callout-label { color: var(--green-700); }

  .md-callout.is-warning {
    border-left-color: var(--warning, #90420f);
    background: color-mix(in srgb, var(--warning, #90420f) 9%, var(--surface-subtle));
  }
  .md-callout.is-warning .md-callout-label { color: var(--warning, #90420f); }

  .md-callout.is-caution {
    border-left-color: var(--danger, #c0392b);
    background: color-mix(in srgb, var(--danger, #c0392b) 8%, var(--surface-subtle));
  }
  .md-callout.is-caution .md-callout-label { color: var(--danger, #c0392b); }

  .md-list {
    margin: 0.6em 0;
    padding-left: 1.45em;
  }

  .is-compact .md-list {
    margin: 0.4em 0;
    padding-left: 1.3em;
  }

  .md-li {
    margin: 0.25em 0;
  }

  .md-li.is-task {
    list-style: none;
    margin-left: -1.35em;
    display: flex;
    align-items: flex-start;
    gap: 8px;
  }

  .md-task-box {
    flex-shrink: 0;
    width: 16px;
    height: 16px;
    margin-top: 3px;
    border-radius: 4px;
    border: 1.5px solid var(--rule-strong);
    background: var(--surface);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 11px;
    font-weight: 700;
    color: var(--btn-fg);
  }

  .md-task-box.is-checked {
    border-color: var(--green-700);
    background: var(--green-700);
  }

  .md-li-body {
    flex: 1;
    min-width: 0;
  }

  .md-li-nested {
    margin-top: 0.3em;
  }

  .md-inline-code {
    font-family: var(--font-mono);
    font-size: 0.88em;
    padding: 1px 6px;
    border-radius: 5px;
    background: var(--surface-subtle);
    border: 1px solid var(--rule);
    color: var(--green-800);
  }

  .md-code-wrap {
    margin: 0.85em 0;
    border: 1px solid var(--rule);
    border-radius: 10px;
    overflow: hidden;
    background: var(--surface-subtle);
  }

  .md-code-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 5px 12px;
    background: var(--paper);
    border-bottom: 1px solid var(--rule);
    font-size: 11.5px;
    color: var(--ink-3);
  }

  .md-code-lang {
    font-family: var(--font-mono);
    text-transform: lowercase;
  }

  .md-code-copy {
    font-size: 11.5px;
    color: var(--ink-2);
    padding: 2px 8px;
    border-radius: 5px;
    transition: background-color var(--duration-fast) ease, color var(--duration-fast) ease;
  }

  .md-code-copy:hover {
    background: var(--green-wash);
    color: var(--green-800);
  }

  .md-pre {
    margin: 0;
    padding: 12px 14px;
    overflow-x: auto;
    font-family: var(--font-mono);
    font-size: 0.87em;
    line-height: 1.55;
    color: var(--ink);
  }

  .md-table-wrap {
    margin: 0.85em 0;
    overflow-x: auto;
    border: 1px solid var(--rule);
    border-radius: 10px;
    background: var(--surface);
  }

  .md-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.92em;
  }

  .md-table th,
  .md-table td {
    padding: 8px 12px;
    border-bottom: 1px solid var(--rule);
    border-right: 1px solid var(--rule);
    text-align: left;
    vertical-align: top;
  }

  .md-table th:last-child,
  .md-table td:last-child {
    border-right: none;
  }

  .md-table tbody tr:last-child td {
    border-bottom: none;
  }

  .md-table th {
    background: var(--surface-subtle);
    font-weight: 600;
    color: var(--ink);
  }

  .md-table tbody tr:nth-child(even) td {
    background: color-mix(in srgb, var(--surface-subtle) 45%, transparent);
  }

  .md-hr {
    border: none;
    border-top: 1px solid var(--rule);
    margin: 1.1em 0;
  }

  .md-link {
    color: var(--green-700);
    text-decoration: underline;
    text-underline-offset: 2px;
    text-decoration-color: color-mix(in srgb, var(--green-700) 45%, transparent);
  }

  .md-link:hover {
    color: var(--green-800);
    text-decoration-color: var(--green-800);
  }

  .md-math-inline {
    display: inline-block;
    vertical-align: baseline;
    padding: 0 2px;
  }

  .md-math-block {
    margin: 0.9em 0;
    padding: 12px 16px;
    overflow-x: auto;
    text-align: center;
    background: var(--surface-subtle);
    border: 1px solid var(--rule);
    border-radius: 10px;
  }

  .md-diagram-placeholder {
    margin: 0.85em 0;
    padding: 14px 12px;
    border: 1px dashed var(--rule);
    border-radius: 10px;
    background: var(--surface-subtle);
    color: var(--ink-3);
    font-size: 12.5px;
    text-align: center;
  }

  .md-diagram-fallback {
    margin: 0.85em 0;
    border: 1px solid var(--rule);
    border-radius: 10px;
    background: var(--surface-subtle);
    overflow: hidden;
  }

  .md-diagram-fallback-title {
    margin: 0;
    padding: 9px 12px;
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--ink-2);
  }

  .md-diagram-source {
    border-top: 1px solid var(--rule);
  }

  .md-diagram-source summary {
    cursor: pointer;
    padding: 6px 12px;
    font-size: 11.5px;
    color: var(--ink-3);
  }

  .md-diagram-source .md-pre {
    border-top: 1px solid var(--rule);
    max-height: 240px;
    overflow: auto;
  }

  .safe-md :global(math) {
    font-family: 'Cambria Math', 'Latin Modern Math', 'STIX Two Math', 'Times New Roman', serif;
    font-size: 1.05em;
    color: var(--ink);
  }

  .safe-md :global(mi.mv-bold),
  .safe-md :global(mi.mv-bold-italic) {
    font-weight: 700;
  }

  .safe-md :global(mi.mv-normal) {
    font-style: normal;
  }

  .safe-md :global(mi.mv-double-struck) {
    font-weight: 700;
    letter-spacing: 0.02em;
  }

  .safe-md :global(mi.mv-script) {
    font-style: italic;
  }
</style>
