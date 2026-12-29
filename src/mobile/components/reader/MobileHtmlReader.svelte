<script lang="ts">
  import {
    collectHtmlBlocks,
    parseReadableHtml,
    type HtmlElementNode,
    type HtmlNode
  } from '../../../lib';
  import { tokenizeReaderParagraph } from './readerTokenizer';

  interface BlockRef {
    index: number;
    text: string;
  }

  interface Props {
    html: string;
    title?: string;
    activeParagraph?: number;
    focusMode?: boolean;
    translationOn?: boolean;
    translations?: Record<number, string>;
    translationPending?: Record<number, boolean>;
    readingParagraph?: number | null;
    selectedParagraphIndex?: number | null;
    onWordClick: (event: MouseEvent, word: string, context: string, paragraphIndex: number) => void;
    onLink?: (href: string) => void;
  }

  let {
    html,
    title = '',
    activeParagraph = 0,
    focusMode = false,
    translationOn = false,
    translations = {},
    translationPending = {},
    readingParagraph = null,
    selectedParagraphIndex = null,
    onWordClick,
    onLink
  }: Props = $props();

  const BLOCK_TAGS = new Set([
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'li', 'blockquote', 'pre', 'tr'
  ]);
  const TRANSLATE_BLOCK_TAGS = new Set([
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'li', 'blockquote'
  ]);
  const LAZY_WORDIFY_MIN_BLOCKS = 24;
  const LAZY_WORDIFY_SEED = 4;
  const LAZY_WORDIFY_MARGIN = '600px 0px 600px 0px';
  const hasIntersectionObserver = typeof IntersectionObserver !== 'undefined';

  let rootEl = $state<HTMLElement | null>(null);
  let nearBlocks = $state<Set<number>>(new Set());
  let lazyReady = $state(false);

  const parsed = $derived(parseReadableHtml(html, title));
  const nodes = $derived(parsed.nodes);
  const blockEntries = $derived(collectHtmlBlocks(nodes));
  const blockInfo = $derived.by(() => {
    const map = new Map<HtmlElementNode, BlockRef>();
    blockEntries.forEach((entry, index) => {
      map.set(entry.node, { index, text: entry.text });
    });
    return map;
  });
  const lazyWordify = $derived(
    blockEntries.length > LAZY_WORDIFY_MIN_BLOCKS && hasIntersectionObserver
  );

  function shouldWordifyBlock(index: number): boolean {
    if (!lazyWordify) return true;
    if (!lazyReady && index < LAZY_WORDIFY_SEED) return true;
    return nearBlocks.has(index);
  }

  $effect(() => {
    const lazy = lazyWordify;
    const entries = blockEntries;
    if (!lazy || !rootEl || entries.length === 0) {
      lazyReady = false;
      nearBlocks = new Set();
      return;
    }
    const root = rootEl.closest<HTMLElement>('.m-reader-scroll');
    const observer = new IntersectionObserver(
      (changes) => {
        if (changes.length === 0) return;
        lazyReady = true;
        const next = new Set(nearBlocks);
        for (const change of changes) {
          const target = change.target as HTMLElement;
          const idx = Number(target.dataset.paraIndex ?? -1);
          if (idx < 0) continue;
          if (change.isIntersecting) next.add(idx);
          else next.delete(idx);
        }
        nearBlocks = next;
      },
      { root, rootMargin: LAZY_WORDIFY_MARGIN, threshold: 0 }
    );
    lazyReady = false;
    nearBlocks = new Set();
    const blocks = Array.from(
      rootEl.querySelectorAll<HTMLElement>('.m-html-block[data-para-index]')
    );
    for (const block of blocks) observer.observe(block);
    return () => observer.disconnect();
  });

  $effect(() => {
    const el = rootEl;
    if (!el) return;
    el.addEventListener('click', handleRootClick);
    return () => el.removeEventListener('click', handleRootClick);
  });

  function isBlockNode(node: HtmlElementNode): boolean {
    return blockInfo.has(node);
  }

  function attrsFor(node: HtmlElementNode, block: BlockRef | null): Record<string, string | number | boolean> {
    const attrs: Record<string, string | number | boolean> = {};
    for (const [key, value] of Object.entries(node.attrs)) {
      if (key === 'remoteBlocked' || key === 'class') continue;
      attrs[key] = value;
    }
    const classes: string[] = [];
    if (isBlockNode(node)) {
      classes.push('m-reader-para', 'm-html-block', `m-html-${node.tag}`);
      const blockIndex = blockInfo.get(node)?.index;
      if (blockIndex === readingParagraph) classes.push('is-reading');
      if (block && blockInfo.get(node)?.index === block.index && focusMode) {
        if (selectedParagraphIndex !== block.index && activeParagraph !== block.index) {
          classes.push('is-dimmed');
        }
      }
      if (blockIndex !== undefined) attrs['data-para-index'] = blockIndex;
    } else if (BLOCK_TAGS.has(node.tag) && block) {
      classes.push('m-reader-para', 'm-html-block', `m-html-${node.tag}`);
    }
    if (classes.length > 0) attrs.class = classes.join(' ');
    return attrs;
  }

  function handleAnchorClick(event: MouseEvent, href: string) {
    event.preventDefault();
    event.stopPropagation();
    onLink?.(href);
  }

  function handleRootClick(event: MouseEvent) {
    const target = event.target as HTMLElement | null;
    const wordEl = target?.closest<HTMLElement>('.m-reader-word');
    if (!wordEl || !rootEl?.contains(wordEl)) return;
    const blockEl = wordEl.closest<HTMLElement>('[data-para-index]');
    const index = Number(blockEl?.dataset.paraIndex ?? -1);
    if (index < 0) return;
    const word = wordEl.dataset.word ?? wordEl.textContent ?? '';
    if (!word) return;
    event.stopPropagation();
    const context = blockEntries[index]?.text ?? blockEl?.textContent ?? '';
    onWordClick(event, word, context, index);
  }
</script>

{#snippet renderText(text: string, block: BlockRef | null, interactive: boolean)}
  {#if interactive && block && shouldWordifyBlock(block.index)}
    {#each tokenizeReaderParagraph(text) as token, index (index)}
      {#if token.isWord}
        <span
          class="m-reader-word"
          data-word={token.text}
          class:space-before={token.before}
          class:space-after={token.after}
        >{token.text}</span>
      {:else}{token.text}{/if}
    {/each}
  {:else}{text}{/if}
{/snippet}

{#snippet renderChildren(children: HtmlNode[], block: BlockRef | null, interactive: boolean)}
  {#each children as child, index (index)}
    {@render renderNode(child, block, interactive)}
  {/each}
{/snippet}

{#snippet renderTranslation(index: number)}
  {#if translations[index]}
    <span
      class="m-reader-translation"
      lang="zh-CN"
      data-translation-index={index}
    >{translations[index]}</span>
  {:else if translationPending[index]}
    <span
      class="m-reader-translation is-pending"
      lang="zh-CN"
      data-translation-index={index}
      role="status"
    >正在翻译…</span>
  {/if}
{/snippet}

{#snippet renderNode(node: HtmlNode, inherited: BlockRef | null, interactive: boolean)}
  {#if node.kind === 'text'}
    {@render renderText(node.text, inherited, interactive)}
  {:else if node.tag === 'img'}
    {#if node.attrs.src}
      <img
        class="m-html-img"
        src={String(node.attrs.src)}
        alt={String(node.attrs.alt ?? '')}
        title={node.attrs.title ? String(node.attrs.title) : undefined}
        style={node.attrs.style ? String(node.attrs.style) : undefined}
        loading="lazy"
        decoding="async"
      />
    {:else if node.attrs.remoteBlocked}
      <span class="m-html-image-placeholder" role="note">
        {String(node.attrs.alt || '图片')}（离线阅读不加载外部图片或本地文件）
      </span>
    {/if}
  {:else if node.tag === 'br'}
    <br />
  {:else if node.tag === 'hr'}
    <hr class="m-html-rule" />
  {:else}
    {@const hit = blockInfo.get(node) ?? null}
    {@const block = hit ?? inherited}
    {#if node.tag === 'a'}
      {@const href = typeof node.attrs.href === 'string' ? node.attrs.href : ''}
      {#if href}
        <a
          class="m-html-link"
          {href}
          rel="noopener noreferrer"
          onclick={(event) => handleAnchorClick(event, href)}
        >{@render renderChildren(node.children, block, false)}</a>
      {:else}
        <span>{@render renderChildren(node.children, block, false)}</span>
      {/if}
    {:else if node.tag === 'table'}
      <div class="m-html-table-wrap" role="region" aria-label="表格">
        <table {...attrsFor(node, block)}>
          {@render renderChildren(node.children, block, false)}
        </table>
      </div>
    {:else if node.tag === 'pre' || node.tag === 'code' || node.tag === 'kbd' || node.tag === 'samp'}
      <svelte:element this={node.tag} {...attrsFor(node, block)}>
        {@render renderChildren(node.children, block, false)}
      </svelte:element>
    {:else}
      <svelte:element this={node.tag} {...attrsFor(node, block)}>{@render renderChildren(node.children, block, interactive)}{#if translationOn && hit && TRANSLATE_BLOCK_TAGS.has(node.tag)}{@render renderTranslation(hit.index)}{/if}</svelte:element>
    {/if}
  {/if}
{/snippet}

<div
  class="m-reader-html"
  data-reader-format="html"
  bind:this={rootEl}
>
  {#if nodes.length > 0}
    {#each nodes as node, index (index)}
      {@render renderNode(node, null, true)}
    {/each}
  {:else}
    <p class="m-html-empty">这份 HTML 文档没有可显示的正文内容。</p>
  {/if}
</div>

<style>
  .m-reader-html {
    width: 100%;
    color: inherit;
    font-family: var(--m-font-serif);
    font-size: var(--m-reader-fs, var(--m-type-title));
    line-height: 1.82;
    letter-spacing: 0.012em;
    overflow-wrap: anywhere;
  }

  .m-reader-html :global(.m-html-block) {
    margin: 0 0 24px;
    text-autospace: no-autospace;
    opacity: 1;
    transition: opacity 320ms var(--m-ease-smooth);
  }

  .m-reader-html :global(.m-html-block[data-para-index]) {
    content-visibility: auto;
    contain-intrinsic-size: auto 96px;
  }

  .m-reader-html :global(.m-html-block.is-dimmed) {
    opacity: 0.4;
  }

  .m-reader-html :global(.m-html-block.is-reading) {
    border-radius: 4px;
    background: var(--m-accent-wash);
    box-shadow: 0 0 0 8px var(--m-accent-wash);
  }

  .m-reader-html :global(.m-reader-translation) {
    display: block;
    margin: 8px 0 0;
    padding: 0 0 0 8px;
    border-left: 2px solid var(--m-accent-soft);
    color: var(--m-ink-2);
    font-family: var(--m-font-sans);
    font-size: var(--m-type-body);
    font-weight: 400;
    line-height: 1.7;
    letter-spacing: 0;
    text-autospace: no-autospace;
    overflow-wrap: anywhere;
  }

  .m-reader-html :global(.m-reader-translation.is-pending) {
    color: var(--m-ink-3);
  }

  .m-reader-html :global(.m-html-h1),
  .m-reader-html :global(.m-html-h2),
  .m-reader-html :global(.m-html-h3),
  .m-reader-html :global(.m-html-h4),
  .m-reader-html :global(.m-html-h5),
  .m-reader-html :global(.m-html-h6) {
    font-family: var(--m-font-sans);
    font-weight: 600;
    line-height: 1.35;
    letter-spacing: -0.01em;
    color: var(--m-ink);
  }

  .m-reader-html :global(.m-html-h1) {
    margin: 0 0 24px;
    font-size: calc(var(--m-reader-fs, var(--m-type-title)) * 1.45);
  }

  .m-reader-html :global(.m-html-h2) {
    margin: 24px 0 16px;
    font-size: calc(var(--m-reader-fs, var(--m-type-title)) * 1.25);
  }

  .m-reader-html :global(.m-html-h3) {
    margin: 24px 0 8px;
    font-size: calc(var(--m-reader-fs, var(--m-type-title)) * 1.1);
  }

  .m-reader-html :global(.m-html-h4),
  .m-reader-html :global(.m-html-h5),
  .m-reader-html :global(.m-html-h6) {
    margin: 24px 0 8px;
    font-size: var(--m-reader-fs, var(--m-type-title));
  }

  .m-reader-html :global(.m-html-h5),
  .m-reader-html :global(.m-html-h6) {
    color: var(--m-ink-2);
  }

  .m-reader-html :global(ul),
  .m-reader-html :global(ol) {
    margin: 0 0 24px;
    padding-inline-start: 1.35em;
  }

  .m-reader-html :global(li) {
    margin: 0 0 8px;
  }

  .m-reader-html :global(li > p) {
    margin: 0 0 8px;
  }

  .m-reader-html :global(blockquote) {
    margin: 0 0 24px;
    padding: 2px 0 2px 14px;
    border-inline-start: 3px solid var(--m-accent-soft);
    color: var(--m-ink-2);
  }

  .m-reader-html :global(pre) {
    margin: 0 0 24px;
    padding: 12px 14px;
    border-radius: 12px;
    background: var(--m-surface-muted);
    border: 1px solid var(--m-air-border);
    overflow-x: auto;
    font-family: var(--m-font-mono);
    font-size: calc(var(--m-reader-fs, var(--m-type-title)) * 0.8);
    line-height: 1.6;
    white-space: pre;
    -webkit-overflow-scrolling: touch;
  }

  .m-reader-html :global(code) {
    padding: 0.12em 0.36em;
    border-radius: 5px;
    background: var(--m-surface-muted);
    font-family: var(--m-font-mono);
    font-size: calc(var(--m-reader-fs, var(--m-type-title)) * 0.86);
  }

  .m-reader-html :global(pre code) {
    padding: 0;
    background: transparent;
    font-size: inherit;
  }

  .m-reader-html :global(.m-html-table-wrap) {
    margin: 0 0 24px;
    max-width: 100%;
    overflow-x: auto;
    -webkit-overflow-scrolling: touch;
    border: 1px solid var(--m-air-border);
    border-radius: 12px;
  }

  .m-reader-html :global(table) {
    width: 100%;
    border-collapse: collapse;
    font-family: var(--m-font-sans);
    font-size: calc(var(--m-reader-fs, var(--m-type-title)) * 0.84);
    line-height: 1.55;
  }

  .m-reader-html :global(th),
  .m-reader-html :global(td) {
    padding: 8px 10px;
    border: 1px solid var(--m-air-border);
    vertical-align: top;
    text-align: start;
  }

  .m-reader-html :global(th) {
    background: var(--m-surface-muted);
    font-weight: 600;
    color: var(--m-ink);
  }

  .m-reader-html :global(.m-html-img) {
    display: block;
    max-width: 100%;
    height: auto;
    margin: 8px 0 16px;
    border-radius: 12px;
  }

  .m-reader-html :global(.m-html-image-placeholder) {
    display: inline-block;
    margin: 8px 0 16px;
    padding: 8px 12px;
    border-radius: 10px;
    border: 1px dashed var(--m-rule);
    background: var(--m-surface-muted);
    color: var(--m-ink-3);
    font-family: var(--m-font-sans);
    font-size: var(--m-type-meta);
  }

  .m-reader-html :global(.m-html-link) {
    color: var(--m-primary);
    text-decoration: underline;
    text-underline-offset: 3px;
    text-decoration-color: var(--m-accent-soft);
  }

  .m-reader-html :global(.m-html-rule) {
    margin: 24px 0;
    border: 0;
    border-top: 1px solid var(--m-air-border);
  }

  .m-reader-html :global(.m-reader-word) {
    display: inline;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: 5px;
    background: transparent;
    color: inherit;
    font: inherit;
    letter-spacing: inherit;
    line-height: inherit;
    cursor: pointer;
    -webkit-user-select: none;
    user-select: none;
    -webkit-tap-highlight-color: transparent;
    touch-action: manipulation;
    transition:
      background-color 160ms ease,
      color 160ms ease;
  }

  .m-reader-html :global(.m-reader-word.space-before) { padding-inline-start: 0.25em; }
  .m-reader-html :global(.m-reader-word.space-after) { padding-inline-end: 0.25em; }

  .m-reader-html :global(.m-reader-word.is-selected) {
    background: var(--m-accent-wash);
    color: var(--m-primary);
    outline: none;
  }

  .m-reader-html :global(.m-html-empty) {
    margin: 0;
    color: var(--m-ink-3);
    font-size: var(--m-type-body);
  }

  @media (prefers-reduced-motion: reduce) {
    .m-reader-html :global(.m-html-block) {
      transition-duration: 1ms;
    }
  }
</style>
