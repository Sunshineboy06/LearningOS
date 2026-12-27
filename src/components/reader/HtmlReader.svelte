<script module lang="ts">
  import {
    latexToMathNodes,
    splitMathSegments,
    type MathNode,
    type MathTextSegment
  } from '../../lib';

  export const MAX_ALIGN_LOOKAHEAD = 512;
  const MATH_CACHE_LIMIT = 600;
  const segmentCache = new Map<string, MathTextSegment[]>();
  const mathNodeCache = new Map<string, MathNode[]>();

  function cacheHit<T>(cache: Map<string, T>, key: string): T | undefined {
    const hit = cache.get(key);
    if (hit === undefined) return undefined;
    // Refresh recency so frequently read paragraphs survive eviction.
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }

  function cacheStore<T>(cache: Map<string, T>, key: string, value: T): T {
    cache.set(key, value);
    if (cache.size > MATH_CACHE_LIMIT) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    return value;
  }

  /** Splits `$...$` math once per text node; re-renders reuse the same segments. */
  export function cachedMathSegments(text: string): MathTextSegment[] {
    return cacheHit(segmentCache, text) ?? cacheStore(segmentCache, text, splitMathSegments(text));
  }

  /** Parses MathML once per formula; reading/focus updates no longer re-parse LaTeX. */
  export function cachedMathNodes(latex: string): MathNode[] {
    return cacheHit(mathNodeCache, latex) ?? cacheStore(mathNodeCache, latex, latexToMathNodes(latex));
  }

  function normalizeBlockText(text: string): string {
    return text.replace(/\s+/g, ' ').trim();
  }

  function looseBlockText(text: string): string {
    return normalizeBlockText(text).replace(/\s*\|\s*/g, ' ').replace(/\s+/g, ' ').trim();
  }

  /**
   * Aligns rendered HTML blocks to stored plain blocks in monotonic order inside a bounded
   * lookahead window. Expected block texts are normalized once up front (loose pipe-insensitive
   * variants lazily only when an exact comparison fails) instead of re-normalizing both sides
   * for every one of the up-to-512 candidates on each block.
   */
  export function alignHtmlBlocks(
    entries: ReadonlyArray<{ text: string }>,
    blocks: ReadonlyArray<{ text: string }> | undefined
  ): number[] {
    if (!blocks) return entries.map((_, index) => index);
    const normalizedBlocks = blocks.map((block) => normalizeBlockText(block.text));
    const looseBlocks = new Array<string | undefined>(normalizedBlocks.length);
    const looseAt = (index: number): string => {
      const cached = looseBlocks[index];
      if (cached !== undefined) return cached;
      const value = looseBlockText(normalizedBlocks[index]);
      looseBlocks[index] = value;
      return value;
    };
    const aligned = new Array<number>(entries.length).fill(-1);
    let cursor = 0;
    for (let i = 0; i < entries.length; i++) {
      const limit = Math.min(blocks.length, cursor + MAX_ALIGN_LOOKAHEAD);
      if (cursor >= limit) break;
      const want = normalizeBlockText(entries[i].text);
      let looseWant: string | undefined;
      let found = -1;
      for (let k = cursor; k < limit; k++) {
        if (normalizedBlocks[k] === want) {
          found = k;
          break;
        }
        looseWant ??= looseBlockText(want);
        if (looseAt(k) === looseWant) {
          found = k;
          break;
        }
      }
      if (found >= 0) {
        aligned[i] = found;
        cursor = found + 1;
      }
    }
    return aligned;
  }

  export interface BlockHighlightState {
    reading: number | null;
    focus: ReadonlySet<number> | null;
  }

  function sameFocusSet(a: ReadonlySet<number> | null, b: ReadonlySet<number> | null): boolean {
    if (a === b) return true;
    if (!a || !b || a.size !== b.size) return false;
    for (const value of a) if (!b.has(value)) return false;
    return true;
  }

  /**
   * Applies `is-reading` / `is-focus` classes to rendered block elements. When `previous` is
   * given only the blocks whose state actually changed are touched, so advancing the
   * read-aloud cursor costs O(1) DOM class updates instead of recomputing every node's attrs.
   */
  export function applyBlockHighlights(
    elements: ReadonlyMap<number, HTMLElement>,
    readingBlockIndex: number | null,
    focusBlocks: ReadonlySet<number> | null,
    previous: BlockHighlightState | null = null
  ): BlockHighlightState {
    const reading = readingBlockIndex;
    const focus = focusBlocks && focusBlocks.size ? focusBlocks : null;
    if (!previous) {
      for (const [index, element] of elements) {
        element.classList.toggle('is-reading', reading !== null && index === reading);
        element.classList.toggle('is-focus', Boolean(focus?.has(index)));
      }
      return { reading, focus };
    }
    if (previous.reading !== reading) {
      if (previous.reading !== null) elements.get(previous.reading)?.classList.remove('is-reading');
      if (reading !== null) elements.get(reading)?.classList.add('is-reading');
    }
    if (!sameFocusSet(previous.focus, focus)) {
      if (previous.focus) {
        for (const index of previous.focus) {
          if (!focus?.has(index)) elements.get(index)?.classList.remove('is-focus');
        }
      }
      if (focus) {
        for (const index of focus) {
          if (!previous.focus?.has(index)) elements.get(index)?.classList.add('is-focus');
        }
      }
    }
    return { reading, focus };
  }
</script>

<script lang="ts">
  import Icon from '../Icon.svelte';
  import {
    collectHtmlBlocks,
    parseReadableHtml,
    type HtmlElementNode,
    type HtmlNode
  } from '../../lib/html-reader';
  import { openExternalLink, polishHtmlAst } from '../../lib';
  import MathMl from '../MathMl.svelte';
  import StaticFigure from './StaticFigure.svelte';

  interface Props {
    source: string;
    title?: string;
    compact?: boolean;
    /** The article's stored blocks; used to map rendered nodes to stable block indices. */
    blocks?: ReadonlyArray<{ type: string; text: string }>;
    readingBlockIndex?: number | null;
    focusBlocks?: ReadonlySet<number> | null;
  }
  let {
    source,
    title = '',
    compact = false,
    blocks = undefined,
    readingBlockIndex = null,
    focusBlocks = null
  }: Props = $props();

  let parsed = $derived(parseReadableHtml(source, title));
  let nodes = $derived(polishHtmlAst(parsed.nodes));
  let linkError = $state('');
  let rootElement = $state<HTMLElement | null>(null);

  let blockIndices = $derived.by(() => {
    const entries = collectHtmlBlocks(nodes);
    const aligned = alignHtmlBlocks(entries, blocks);
    const map = new Map<HtmlElementNode, number>();
    entries.forEach((entry, index) => {
      if (aligned[index] >= 0) map.set(entry.node, aligned[index]);
    });
    return map;
  });

  const blockElements = new Map<number, HTMLElement>();
  let observedNodes: HtmlNode[] | null = null;
  let observedBlockIndices: Map<HtmlElementNode, number> | null = null;
  let highlightState: { reading: number | null; focus: ReadonlySet<number> | null } | null = null;

  // Reading/focus changes only toggle classes on the affected blocks instead of rebuilding
  // attributes for every rendered element on each read-aloud step.
  $effect(() => {
    const root = rootElement;
    const currentNodes = nodes;
    const currentIndices = blockIndices;
    const reading = readingBlockIndex;
    const focus = focusBlocks ?? null;
    if (!root) {
      blockElements.clear();
      observedNodes = null;
      observedBlockIndices = null;
      highlightState = null;
      return;
    }
    if (observedNodes !== currentNodes || observedBlockIndices !== currentIndices) {
      observedNodes = currentNodes;
      observedBlockIndices = currentIndices;
      blockElements.clear();
      for (const element of root.querySelectorAll<HTMLElement>('[data-block-index]')) {
        const index = Number(element.dataset.blockIndex);
        if (Number.isInteger(index)) blockElements.set(index, element);
      }
      highlightState = null;
    }
    highlightState = applyBlockHighlights(blockElements, reading, focus, highlightState);
  });

  async function openLink(href: string) {
    linkError = '';
    try {
      await openExternalLink(href);
    } catch (err) {
      linkError = err instanceof Error && err.message ? err.message : '无法打开链接';
    }
  }

  function externalLinks(node: HTMLElement) {
    let flashTimer: ReturnType<typeof setTimeout> | null = null;
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      const anchor = (event.target as Element | null)?.closest?.('a');
      const href = anchor?.getAttribute('href');
      if (!href) return;
      event.preventDefault();
      if (href.startsWith('#')) {
        const id = href.slice(1);
        const target = id ? node.querySelector<HTMLElement>(`[id="${id}"]`) : null;
        if (!target) return;
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        target.classList.add('lo-anchor-hit');
        if (flashTimer) clearTimeout(flashTimer);
        flashTimer = setTimeout(() => target.classList.remove('lo-anchor-hit'), 1200);
        return;
      }
      void openLink(href);
    };
    node.addEventListener('click', onClick);
    return {
      destroy() {
        node.removeEventListener('click', onClick);
        if (flashTimer) clearTimeout(flashTimer);
      }
    };
  }

  function attrsFor(node: HtmlElementNode): Record<string, string | number | boolean> {
    const attrs = { ...node.attrs };
    if (node.tag === 'a' && attrs.href) {
      attrs.rel = 'noopener noreferrer';
    }
    if (node.tag === 'img' && attrs.src) {
      attrs.loading = 'lazy';
      attrs.decoding = 'async';
    }
    delete attrs.remoteBlocked;
    const blockIndex = blockIndices.get(node);
    if (blockIndex !== undefined) {
      attrs['data-block-index'] = blockIndex;
    }
    return attrs;
  }
</script>

{#snippet renderNode(node: HtmlNode)}
  {#if node.kind === 'text'}
    {#each cachedMathSegments(node.text) as segment, index (index)}
      {#if segment.type === 'text'}
        {segment.text}
      {:else if segment.display}
        <span class="md-math-block"><math display="block"><MathMl nodes={cachedMathNodes(segment.math ?? '')} /></math></span>
      {:else}
        <span class="md-math-inline"><math display="inline"><MathMl nodes={cachedMathNodes(segment.math ?? '')} /></math></span>
      {/if}
    {/each}
  {:else if node.tag === 'img'}
    {#if node.attrs.src}
      <img {...attrsFor(node)} alt={String(node.attrs.alt ?? '')} />
    {:else if node.attrs.remoteBlocked}
      <span class="remote-image" role="note">
        <span class="remote-image-mark" aria-hidden="true"><Icon name="image" size={18} /></span>
        <span>{String(node.attrs.alt || '图片')}（离线阅读不加载外部图片或本地文件）</span>
      </span>
    {/if}
  {:else if node.tag === 'figure' && typeof node.attrs['data-lo-diagram'] === 'string'}
    <StaticFigure kind="diagram" raw={node.attrs['data-lo-diagram']} />
  {:else if node.tag === 'figure' && typeof node.attrs['data-lo-scene3d'] === 'string'}
    <StaticFigure kind="scene3d" raw={node.attrs['data-lo-scene3d']} />
  {:else if node.tag === 'table'}
    <div class="lo-table-wrap">
      <svelte:element this={node.tag} {...attrsFor(node)}>
        {#each node.children as child}
          {@render renderNode(child)}
        {/each}
      </svelte:element>
    </div>
  {:else if node.tag === 'br' || node.tag === 'hr'}
    <svelte:element this={node.tag} {...attrsFor(node)}></svelte:element>
  {:else}
    <svelte:element this={node.tag} {...attrsFor(node)}>
      {#each node.children as child}
        {@render renderNode(child)}
      {/each}
    </svelte:element>
  {/if}
{/snippet}

<div class="html-reader" class:compact use:externalLinks bind:this={rootElement}>
  {#if nodes.length}
    {#each nodes as node}
      {@render renderNode(node)}
    {/each}
  {:else}
    <p class="html-reader-empty">这份 HTML 文档没有可显示的正文内容。</p>
  {/if}
</div>
{#if linkError}
  <p class="html-link-error" role="alert">{linkError}</p>
{/if}

<style>
  .html-reader {
    color: var(--text, #1f2328);
    font-family: "Noto Serif SC", "Source Han Serif SC", "Songti SC", "SimSun", Georgia, serif;
    font-size: 1.05em;
    line-height: 1.85;
    overflow-wrap: anywhere;
  }
  .html-reader.compact { font-size: 0.96em; line-height: 1.75; }
  .html-reader :global(h1),
  .html-reader :global(h2),
  .html-reader :global(h3),
  .html-reader :global(h4),
  .html-reader :global(h5),
  .html-reader :global(h6) {
    font-family: "Instrument Sans", "Noto Sans SC", "Microsoft YaHei", system-ui, sans-serif;
    line-height: 1.35;
    color: var(--text-strong, #14181d);
    margin: 1.35em 0 0.6em;
    scroll-margin-top: 72px;
  }
  .html-reader :global(h1) { font-size: 1.85em; letter-spacing: -0.01em; }
  .html-reader :global(h2) { font-size: 1.42em; padding-bottom: 0.24em; border-bottom: 1px solid var(--border-subtle, #e3e7ec); }
  .html-reader :global(h3) { font-size: 1.18em; }
  .html-reader :global(h4) { font-size: 1.04em; }
  .html-reader :global(h5), .html-reader :global(h6) { font-size: 0.96em; color: var(--text-muted, #5c6672); }
  .html-reader :global(p) { margin: 0.7em 0; }
  .html-reader :global(ul), .html-reader :global(ol) { padding-left: 1.55em; margin: 0.7em 0; }
  .html-reader :global(li) { margin: 0.28em 0; }
  .html-reader :global(li > p) { margin: 0.3em 0; }
  .html-reader :global(blockquote) {
    margin: 1em 0;
    padding: 0.55em 1.05em;
    border-left: 3px solid var(--accent, #4f7cff);
    background: var(--surface-soft, rgba(127, 140, 160, 0.08));
    border-radius: 0 8px 8px 0;
  }
  .html-reader :global(code) {
    font-family: "Cascadia Mono", "JetBrains Mono", Consolas, monospace;
    font-size: 0.9em;
    background: var(--surface-soft, rgba(127, 140, 160, 0.12));
    padding: 0.12em 0.34em;
    border-radius: 4px;
  }
  .html-reader :global(pre) {
    background: var(--surface-soft, rgba(127, 140, 160, 0.1));
    border: 1px solid var(--border-subtle, #e3e7ec);
    border-radius: 10px;
    padding: 0.9em 1.05em;
    overflow-x: auto;
    white-space: pre;
    line-height: 1.6;
    margin: 1em 0;
  }
  .html-reader :global(pre code) { background: transparent; padding: 0; font-size: 0.9em; }
  .lo-table-wrap {
    width: 100%;
    overflow-x: auto;
    margin: 1.05em 0;
  }
  .html-reader :global(table) {
    border-collapse: collapse;
    width: 100%;
    min-width: 320px;
    margin: 0;
    font-size: 0.92em;
    font-family: var(--sans, "Noto Sans SC", "Microsoft YaHei", sans-serif);
    border-top: 2px solid color-mix(in srgb, var(--primary, #13396a) 75%, transparent);
    border-bottom: 1.5px solid color-mix(in srgb, var(--primary, #13396a) 65%, transparent);
  }
  .html-reader :global(th), .html-reader :global(td) {
    border-bottom: 1px solid var(--border-subtle, var(--rule, #d9dee5));
    padding: 0.55em 0.78em;
    vertical-align: top;
    text-align: left;
  }
  .html-reader :global(th) {
    background: color-mix(in srgb, var(--accent, #2b7fff) 7%, transparent);
    color: var(--text-strong, var(--ink, #13396a));
    font-weight: 650;
    border-bottom: 1.2px solid color-mix(in srgb, var(--primary, #13396a) 35%, transparent);
  }
  .html-reader :global(tbody tr:nth-child(even) td) {
    background: color-mix(in srgb, var(--ink, #1b2230) 2.5%, transparent);
  }
  .html-reader :global(a) { color: var(--accent, #3568e0); text-decoration: underline; text-underline-offset: 2px; }
  .html-reader :global(hr) { border: 0; border-top: 1px solid var(--border-subtle, #e3e7ec); margin: 1.4em 0; }
  .html-reader :global(img) { max-width: 100%; height: auto; border-radius: 8px; margin: 0.6em 0; }
  .html-reader :global(figure) { margin: 1em 0; }
  .html-reader :global(figcaption) { font-size: 0.86em; color: var(--text-muted, #68727f); text-align: center; margin-top: 0.4em; }
  .html-reader :global(details) { margin: 0.8em 0; padding: 0.55em 0.85em; border: 1px solid var(--border-subtle, #e3e7ec); border-radius: 8px; }
  .html-reader :global(summary) { cursor: pointer; font-weight: 600; }
  .html-reader :global(dl) { margin: 0.8em 0; }
  .html-reader :global(dt) { font-weight: 650; margin-top: 0.5em; }
  .html-reader :global(dd) { margin-left: 1.3em; color: var(--text-muted, #56606c); }
  .html-reader :global(mark) { background: #ffe78a; color: #2a2300; padding: 0 0.18em; border-radius: 2px; }
  .html-reader :global(sub), .html-reader :global(sup) { font-size: 0.76em; }
  .html-reader :global(math) { font-family: "Cambria Math", "Latin Modern Math", "STIX Two Math", "Times New Roman", serif; font-size: 1.05em; }
  .html-reader :global(mi.mv-bold), .html-reader :global(mi.mv-bold-italic) { font-weight: 700; }
  .html-reader :global(mi.mv-normal) { font-style: normal; }
  .md-math-inline { display: inline-block; vertical-align: baseline; padding: 0 2px; }
  .md-math-block {
    display: block;
    margin: 0.85em 0;
    padding: 10px 14px;
    overflow-x: auto;
    text-align: center;
    background: var(--surface-subtle, rgba(127, 140, 160, 0.06));
    border: 1px solid var(--border-subtle, var(--rule, #e3e7ec));
    border-radius: 10px;
  }

  /* Built-in controlled document layout classes (lo-*), aligned with print-html.ts. */
  .html-reader :global(.lo-doc) { max-width: 780px; margin: 0 auto; }
  .html-reader :global(.lo-cover) {
    text-align: left;
    padding: 1.5em 1.4em 1.25em;
    margin-bottom: 1.5em;
    border-left: 4px solid var(--primary, #13396a);
    border-bottom: 1px solid var(--border-subtle, var(--rule, #d5e0ec));
    background: linear-gradient(135deg, color-mix(in srgb, var(--accent, #2b7fff) 7%, transparent) 0%, transparent 72%);
    border-radius: 0 12px 12px 0;
  }
  .html-reader :global(.lo-cover.is-compact) {
    padding: 0.95em 1.15em 0.85em;
    margin-bottom: 1.1em;
  }
  .html-reader :global(.lo-cover-title) {
    font-family: var(--sans, "Instrument Sans", "Noto Sans SC", "Microsoft YaHei", sans-serif);
    font-size: 1.85em;
    font-weight: 800;
    line-height: 1.28;
    margin: 0 0 0.35em;
    padding: 0;
    border: 0;
    color: var(--text-strong, var(--ink, #14181d));
  }
  .html-reader :global(.lo-cover.is-compact .lo-cover-title) {
    font-size: 1.48em;
    margin-bottom: 0.2em;
  }
  .html-reader :global(.lo-cover-sub) { font-size: 1.02em; color: var(--ink-2, #46556b); margin: 0.28em 0; }
  .html-reader :global(.lo-cover-meta),
  .html-reader :global(.lo-meta-bar) {
    font-family: var(--sans, "Instrument Sans", "Noto Sans SC", "Microsoft YaHei", sans-serif);
    font-size: 0.84em;
    letter-spacing: 0.03em;
    color: var(--text-muted, var(--ink-3, #68727f));
    margin: 0.7em 0 0;
  }
  .html-reader :global(.lo-toc) {
    margin: 0 0 1.6em;
    padding: 0.95em 1.2em;
    border: 1px solid var(--border-subtle, var(--rule, #e3e7ec));
    border-radius: 12px;
    background: var(--surface-subtle, rgba(127, 140, 160, 0.06));
  }
  .html-reader :global(.lo-toc-title) { font-family: var(--sans, sans-serif); font-size: 0.92em; letter-spacing: 0.06em; font-weight: 700; color: var(--primary, var(--ink, #1b2230)); margin-bottom: 0.4em; }
  .html-reader :global(.lo-toc ol) { list-style: none; padding-left: 0; margin: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 0.14em 1.2em; }
  .html-reader :global(.lo-toc li) { margin: 0.24em 0; font-size: 0.94em; }
  .html-reader :global(.lo-toc a) { color: var(--ink, #1b2230); text-decoration: none; border-bottom: 1px dotted var(--rule-strong, #b4c6dc); }
  .html-reader :global(.lo-toc a:hover) { color: var(--accent, #2b7fff); border-bottom-color: var(--accent, #2b7fff); }
  .html-reader :global(.lo-toc-l3) { padding-left: 1em; font-size: 0.9em; }
  .html-reader :global(.lo-section) { margin-bottom: 1.55em; }
  .html-reader :global(.lo-callout) {
    position: relative;
    margin: 1em 0;
    padding: 0.75em 1.1em;
    border: 1px solid color-mix(in srgb, var(--accent, #2b7fff) 18%, transparent);
    border-left: 3.5px solid var(--accent, #2b7fff);
    background: color-mix(in srgb, var(--accent, #2b7fff) 6%, transparent);
    border-radius: 0 10px 10px 0;
  }
  .html-reader :global(.lo-callout::before) {
    display: block;
    font-family: var(--sans, "Noto Sans SC", sans-serif);
    font-size: 0.76em;
    font-weight: 700;
    letter-spacing: 0.06em;
    margin-bottom: 0.32em;
    color: var(--accent, #2b7fff);
  }
  .html-reader :global(.lo-callout > :first-child) { margin-top: 0; }
  .html-reader :global(.lo-callout > :last-child) { margin-bottom: 0; }
  .html-reader :global(.lo-callout.is-key) { border-color: color-mix(in srgb, #c88719 26%, transparent); border-left-color: #c88719; border-left-width: 3.5px; background: color-mix(in srgb, #c88719 9%, transparent); }
  .html-reader :global(.lo-callout.is-key::before) { content: "核心重点"; color: #b5770f; }
  .html-reader :global(.lo-callout.is-definition) { border-color: color-mix(in srgb, var(--accent, #2b7fff) 22%, transparent); border-left-color: var(--accent, #2b7fff); border-left-width: 3.5px; background: color-mix(in srgb, var(--accent, #2b7fff) 7%, transparent); }
  .html-reader :global(.lo-callout.is-definition::before) { content: "定义"; color: var(--accent, #1e57a8); }
  .html-reader :global(.lo-callout.is-note) { border-color: color-mix(in srgb, var(--accent, #2b7fff) 20%, transparent); border-left-color: var(--accent, #2b7fff); border-left-width: 3.5px; background: color-mix(in srgb, var(--accent, #2b7fff) 6%, transparent); }
  .html-reader :global(.lo-callout.is-note::before) { content: "说明"; color: var(--accent, #2b7fff); }
  .html-reader :global(.lo-callout.is-tip) { border-color: color-mix(in srgb, var(--success, #257d64) 24%, transparent); border-left-color: var(--success, #257d64); border-left-width: 3.5px; background: color-mix(in srgb, var(--success, #257d64) 8%, transparent); }
  .html-reader :global(.lo-callout.is-tip::before) { content: "方法提示"; color: var(--success, #257d64); }
  .html-reader :global(.lo-callout.is-warn) { border-color: color-mix(in srgb, #b45309 24%, transparent); border-left-color: #b45309; border-left-width: 3.5px; background: color-mix(in srgb, #b45309 8%, transparent); }
  .html-reader :global(.lo-callout.is-warn::before) { content: "条件警示"; color: #b45309; }
  .html-reader :global(.lo-callout.is-mistake) { border-color: color-mix(in srgb, var(--danger, #c0392b) 24%, transparent); border-left-color: var(--danger, #c0392b); border-left-width: 3.5px; background: color-mix(in srgb, var(--danger, #c0392b) 8%, transparent); }
  .html-reader :global(.lo-callout.is-mistake::before) { content: "易错诊断"; color: var(--danger, #c0392b); }
  .html-reader :global(.lo-callout.is-extra) { border-color: color-mix(in srgb, #6b4fa0 24%, transparent); border-left-color: #6b4fa0; border-left-width: 3.5px; background: color-mix(in srgb, #6b4fa0 8%, transparent); }
  .html-reader :global(.lo-callout.is-extra::before) { content: "拓展选学"; color: #6b4fa0; }
  .html-reader :global(.lo-callout.is-example) { border-color: color-mix(in srgb, #5a4a9a 24%, transparent); border-left-color: #5a4a9a; border-left-width: 3.5px; background: color-mix(in srgb, #5a4a9a 8%, transparent); }
  .html-reader :global(.lo-callout.is-example::before) { content: "典型例题"; color: #5a4a9a; }
  .html-reader :global(.lo-callout.is-question) { border-color: color-mix(in srgb, #64748b 24%, transparent); border-left-color: #64748b; border-left-width: 3.5px; background: color-mix(in srgb, #64748b 7%, transparent); }
  .html-reader :global(.lo-callout.is-question::before) { content: "题目"; color: var(--ink-2, #475569); }
  .html-reader :global(.lo-callout.is-answer) { border-color: color-mix(in srgb, var(--success, #257d64) 22%, transparent); border-left-color: var(--success, #257d64); border-left-width: 3.5px; background: color-mix(in srgb, var(--success, #257d64) 6%, transparent); }
  .html-reader :global(.lo-callout.is-answer::before) { content: "参考解析"; color: var(--success, #257d64); }
  .html-reader :global(.lo-callout.is-summary) { border-color: color-mix(in srgb, var(--primary, #13396a) 22%, transparent); border-left-color: var(--primary, #13396a); border-left-width: 3.5px; background: color-mix(in srgb, var(--primary, #13396a) 7%, transparent); }
  .html-reader :global(.lo-callout.is-summary::before) { content: "小结"; color: var(--primary, #13396a); }
  .html-reader :global(.lo-theorem) {
    margin: 1em 0;
    padding: 0.85em 1.1em;
    border: 1px solid color-mix(in srgb, var(--primary, #13396a) 22%, transparent);
    border-top: 3px solid var(--primary, #13396a);
    border-radius: 10px;
    background: color-mix(in srgb, var(--accent, #2b7fff) 5%, transparent);
  }
  .html-reader :global(.lo-grid),
  .html-reader :global(.lo-compare) { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 0.95em; margin: 1em 0; }
  .html-reader :global(.lo-card) {
    border: 1px solid var(--border-subtle, var(--rule, #e3e7ec));
    border-radius: 10px;
    padding: 0.85em 1.05em;
    background: var(--surface-subtle, rgba(127, 140, 160, 0.05));
  }
  .html-reader :global(.lo-card-title) { font-family: var(--sans, sans-serif); font-weight: 700; color: var(--green-700, #1e57a8); margin-bottom: 0.3em; }
  .html-reader :global(.lo-goals) { padding-left: 1.4em; }
  .html-reader :global(.lo-steps) { counter-reset: lo-step; list-style: none; padding-left: 0; }
  .html-reader :global(.lo-steps > li) { position: relative; padding-left: 2.05em; margin: 0.55em 0; }
  .html-reader :global(.lo-steps > li::before) {
    counter-increment: lo-step;
    content: counter(lo-step);
    position: absolute;
    left: 0;
    top: 0.2em;
    width: 1.45em;
    height: 1.45em;
    border-radius: 99px;
    background: color-mix(in srgb, var(--accent, #2b7fff) 14%, transparent);
    color: var(--primary, #13396a);
    font-family: var(--sans, sans-serif);
    font-size: 0.8em;
    font-weight: 700;
    line-height: 1.45em;
    text-align: center;
  }
  .html-reader :global(.lo-tag),
  .html-reader :global(.lo-badge) {
    display: inline-block;
    padding: 0.06em 0.52em;
    border-radius: 99px;
    font-family: var(--sans, sans-serif);
    font-size: 0.78em;
    font-weight: 600;
    background: color-mix(in srgb, var(--accent, #2b7fff) 12%, transparent);
    color: var(--green-700, #1e57a8);
    border: 1px solid color-mix(in srgb, var(--accent, #2b7fff) 25%, transparent);
    vertical-align: middle;
  }
  .html-reader :global(.lo-muted) { color: var(--text-muted, #68727f); }
  .html-reader :global(.lo-print-only) { display: none; }
  .html-reader :global(.lo-page-break) { margin: 1.6em 0; border-top: 1px dashed var(--border-subtle, var(--rule, #e3e7ec)); }
  .html-reader :global(.lo-anchor-hit) { outline: 2px solid var(--accent, #2b7fff); outline-offset: 4px; border-radius: 6px; transition: outline-color 0.3s ease; }
  .remote-image {
    display: inline-flex;
    align-items: center;
    gap: 0.4em;
    padding: 0.45em 0.75em;
    border: 1px dashed var(--border-subtle, #cfd5dd);
    border-radius: 8px;
    font-size: 0.84em;
    color: var(--text-muted, #68727f);
    font-family: "Instrument Sans", "Noto Sans SC", sans-serif;
  }
  .remote-image-mark { font-size: 1em; }
  .html-reader-empty { color: var(--text-muted, #68727f); }
  .html-link-error { margin: 0.5em 0 0; color: #b42318; font-size: 0.86em; }
</style>