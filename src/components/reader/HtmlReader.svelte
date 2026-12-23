<script lang="ts">
  import {
    collectHtmlBlocks,
    parseReadableHtml,
    type HtmlBlockEntry,
    type HtmlElementNode,
    type HtmlNode
  } from '../../lib/html-reader';
  import { openExternalLink } from '../../lib';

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
  let nodes = $derived(parsed.nodes);
  let linkError = $state('');

  const MAX_ALIGN_LOOKAHEAD = 512;

  function normalizeBlockText(text: string): string {
    return text.replace(/\s+/g, ' ').trim();
  }

  function looseBlockText(text: string): string {
    return normalizeBlockText(text).replace(/\s*\|\s*/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function matchesExpectedBlock(entry: HtmlBlockEntry, expected: { text: string }): boolean {
    const want = normalizeBlockText(entry.text);
    const got = normalizeBlockText(expected.text);
    return want === got || looseBlockText(want) === looseBlockText(got);
  }

  let blockIndices = $derived.by(() => {
    const entries = collectHtmlBlocks(nodes);
    const map = new Map<HtmlElementNode, number>();
    if (!blocks) {
      entries.forEach((entry, index) => map.set(entry.node, index));
      return map;
    }
    let cursor = 0;
    for (const entry of entries) {
      const limit = Math.min(blocks.length, cursor + MAX_ALIGN_LOOKAHEAD);
      let found = -1;
      for (let k = cursor; k < limit; k++) {
        if (matchesExpectedBlock(entry, blocks[k])) {
          found = k;
          break;
        }
      }
      if (found >= 0) {
        map.set(entry.node, found);
        cursor = found + 1;
      }
    }
    return map;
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
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      const anchor = (event.target as Element | null)?.closest?.('a');
      const href = anchor?.getAttribute('href');
      if (!href) return;
      event.preventDefault();
      void openLink(href);
    };
    node.addEventListener('click', onClick);
    return { destroy() { node.removeEventListener('click', onClick); } };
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
      const classes: string[] = [];
      if (readingBlockIndex === blockIndex) classes.push('is-reading');
      if (focusBlocks?.has(blockIndex)) classes.push('is-focus');
      if (classes.length) attrs.class = classes.join(' ');
    }
    return attrs;
  }
</script>

{#snippet renderNode(node: HtmlNode)}
  {#if node.kind === 'text'}
    {node.text}
  {:else if node.tag === 'img'}
    {#if node.attrs.src}
      <img {...attrsFor(node)} alt={String(node.attrs.alt ?? '')} />
    {:else if node.attrs.remoteBlocked}
      <span class="remote-image" role="note">
        <span class="remote-image-mark" aria-hidden="true">🖼</span>
        <span>{String(node.attrs.alt || '图片')}（离线阅读不加载外部图片或本地文件）</span>
      </span>
    {/if}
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

<div class="html-reader" class:compact use:externalLinks>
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
  .html-reader :global(table) {
    border-collapse: collapse;
    width: max-content;
    min-width: 100%;
    margin: 1em 0;
    font-size: 0.92em;
    font-family: "Instrument Sans", "Noto Sans SC", "Microsoft YaHei", sans-serif;
  }
  .html-reader :global(table) { display: block; overflow-x: auto; max-width: 100%; }
  .html-reader :global(tbody), .html-reader :global(thead), .html-reader :global(tfoot) { display: table; width: 100%; border-collapse: collapse; }
  .html-reader :global(tr) { display: table-row; }
  .html-reader :global(th), .html-reader :global(td) { border: 1px solid var(--border-subtle, #d9dee5); padding: 0.5em 0.7em; vertical-align: top; }
  .html-reader :global(th) { background: var(--surface-soft, rgba(127, 140, 160, 0.1)); font-weight: 650; }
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