<script lang="ts">
  import {
    getArticle, getArticleReadability,
    getArticleBlob,
    getArticlePages,
    updateArticleMeta,
    type Article,
    type Block,
    type MaterialPage
  } from '../../lib';
  import Icon from '../Icon.svelte';
  import PdfCanvasReader from '../reader/PdfCanvasReader.svelte';

  interface Props {
    articleId: string;
    /** Current 1-based page (0 = not chosen yet); the workspace keeps it so the AI knows where the user is. */
    page: number;
    onPage: (page: number) => void;
    /** Text the user selected inside the material (for the AI companion). */
    onSelect?: (text: string) => void;
    /** The user clicked or typed inside this material (it becomes the AI's focus). */
    onActivate?: () => void;
    onOpenInReader: (id: string, page?: number) => void;
  }

  let { articleId, page, onPage, onSelect, onActivate, onOpenInReader }: Props = $props();

  let article = $state<Article | null>(null);
  let pdf = $state<ArrayBuffer | null>(null);
  let pages = $state<MaterialPage[]>([]);
  let numPages = $state(0);
  let loading = $state(true);
  let absent = $state(false);
  let missing = $state(false);
  let textEl = $state<HTMLElement | null>(null);

  $effect(() => {
    const id = articleId;
    let cancelled = false;
    loading = true;
    missing = absent = false;
    article = null;
    pdf = null;
    pages = [];
    numPages = 0;
    void Promise.all([getArticle(id), getArticleBlob(id).catch(() => undefined), getArticlePages(id).catch(() => []), getArticleReadability(id)])
      .then(([a, blob, ps, state]) => {
        if (cancelled) return;
        if (!a) { missing = true; return; }
        if (state === 'missing-original') { absent = true; return; }
        article = a;
        const isPdf = blob && (blob.mimeType === 'application/pdf' || /\.pdf$/i.test(blob.fileName ?? ''));
        pdf = isPdf ? blob.data : null;
        pages = ps;
        if (!isPdf && ps.length) numPages = ps.length;
        // 0 = the workspace has no page for this tab yet: resume where the material was left.
        if (page < 1 && (isPdf || ps.length > 0)) onPage(a.lastPage ?? 1);
      })
      .finally(() => { if (!cancelled) loading = false; });
    return () => { cancelled = true; };
  });

  let paginated = $derived(pdf !== null || pages.length > 0);
  let shownPage = $derived(numPages ? Math.min(Math.max(1, page), numPages) : Math.max(1, page));
  let pageBlocks = $derived.by((): Block[] => {
    if (pdf || !article) return [];
    if (pages.length) {
      const p = pages.find((x) => x.page === shownPage);
      return p?.blocks?.length ? p.blocks : (p?.text ?? '').split(/\n{2,}/).filter((t) => t.trim()).map((text) => ({ type: 'p', text }));
    }
    return article.blocks;
  });

  function go(to: number) {
    if (!paginated) return;
    const max = numPages || Infinity;
    const next = Math.min(Math.max(1, to), max);
    if (next !== page) onPage(next);
  }

  // Remember where the user stopped, once they settle on a page (each save is a timeline entry).
  $effect(() => {
    const id = articleId;
    const p = shownPage;
    if (!paginated || !article || article.lastPage === p) return;
    const t = setTimeout(() => void updateArticleMeta(id, { lastPage: p }).catch(() => {}), 3000);
    return () => clearTimeout(t);
  });

  function readSelection() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !textEl || !textEl.contains(sel.anchorNode)) return;
    const text = sel.toString().trim();
    if (text) onSelect?.(text.slice(0, 1200));
  }

  // PageUp/PageDown and ←/→ turn pages while focus is inside this material (e.g. after a click
  // on its toolbar); listeners are attached here because the wrapper is not itself a control.
  let rootEl = $state<HTMLElement | null>(null);
  $effect(() => {
    const el = rootEl;
    if (!el) return;
    const onKey = (e: KeyboardEvent) => {
      if (!paginated) return;
      const target = e.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      if (e.key === 'PageDown' || e.key === 'ArrowRight') { e.preventDefault(); go(shownPage + 1); }
      if (e.key === 'PageUp' || e.key === 'ArrowLeft') { e.preventDefault(); go(shownPage - 1); }
    };
    const activate = () => onActivate?.();
    el.addEventListener('keydown', onKey);
    el.addEventListener('pointerdown', activate);
    return () => {
      el.removeEventListener('keydown', onKey);
      el.removeEventListener('pointerdown', activate);
    };
  });

  $effect(() => {
    const el = textEl;
    if (!el) return;
    el.addEventListener('mouseup', readSelection);
    return () => el.removeEventListener('mouseup', readSelection);
  });
</script>

<section class="mat" bind:this={rootEl} aria-label={article?.title ?? '课件'}>
  {#if loading}
    <p class="v-hint">正在打开课件…</p>
  {:else if missing}
    <div class="v-empty"><strong>这份课件不在了</strong>它可能已经被删除。可以关掉这个标签。</div>
  {:else if absent}
    <button class="btn" onclick={() => onOpenInReader(articleId)}><Icon name="upload" size={16} />缺原件 · 重新导入原件</button>
  {:else if article}
    <div class="mat-bar">
      <span class="mat-title" title={article.title}>{article.title}</span>
      {#if paginated}
        <button type="button" class="icon-btn tiny" aria-label="上一页" disabled={shownPage <= 1} onclick={() => go(shownPage - 1)}>
          <Icon name="back" size={13} />
        </button>
        <span class="mat-page">第 {shownPage}{numPages ? ` / ${numPages}` : ''} 页</span>
        <button type="button" class="icon-btn tiny next" aria-label="下一页" disabled={numPages > 0 && shownPage >= numPages} onclick={() => go(shownPage + 1)}>
          <Icon name="back" size={13} />
        </button>
      {/if}
      <button type="button" class="btn btn-sm btn-ghost" title="在完整阅读器里打开" onclick={() => onOpenInReader(article!.id, paginated ? shownPage : undefined)}>
        <Icon name="external" size={13} />阅读器
      </button>
    </div>

    {#if pdf}
      <div class="mat-pdf">
        <PdfCanvasReader
          data={pdf}
          page={shownPage}
          title={article.title}
          onNumPages={(n) => (numPages = n)}
          onTextSelect={(text) => text.trim() && onSelect?.(text.trim().slice(0, 1200))}
          onPrevPage={() => go(shownPage - 1)}
          onNextPage={() => go(shownPage + 1)}
        />
      </div>
    {:else}
      <!-- Imported text is untrusted: rendered as text nodes only. -->
      <article class="mat-text" bind:this={textEl}>
        {#each pageBlocks as b, i (i)}
          {#if b.type === 'h1' || b.type === 'h2'}<h3>{b.text}</h3>
          {:else if b.type === 'h3'}<h4>{b.text}</h4>
          {:else if b.type === 'li'}<p class="li">{b.text}</p>
          {:else if b.type === 'quote'}<blockquote>{b.text}</blockquote>
          {:else if b.type === 'pre'}<pre>{b.text}</pre>
          {:else}<p>{b.text}</p>{/if}
        {:else}
          <p class="v-hint">这一页没有可显示的文字。</p>
        {/each}
      </article>
    {/if}
  {/if}
</section>

<style>
  .mat { display: flex; flex-direction: column; gap: 10px; min-width: 0; outline: none; }
  .mat-bar { display: flex; align-items: center; gap: 6px; position: sticky; top: var(--titlebar-h, 0px); z-index: 2; padding: 6px 0; background: var(--paper, #edf3f9); }
  .mat-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 650; font-size: 14px; color: var(--ink); }
  .mat-page { font-size: 12.5px; color: var(--ink-2); font-variant-numeric: tabular-nums; min-width: 72px; text-align: center; }
  .icon-btn.tiny { width: 26px; height: 26px; }
  .next :global(svg) { transform: scaleX(-1); }
  .mat-pdf { min-height: 60vh; border-radius: 10px; overflow: hidden; border: 1px solid var(--rule); background: var(--paper-2); }
  .mat-text { padding: 20px 24px; border-radius: 12px; background: var(--paper-2); border: 1px solid var(--rule);
    font-family: var(--font-reading, inherit); font-size: 15.5px; line-height: 1.75; color: var(--ink); overflow-wrap: anywhere; }
  .mat-text h3 { margin: 14px 0 6px; font-size: 18px; }
  .mat-text h4 { margin: 12px 0 4px; font-size: 16px; }
  .mat-text p { margin: 0 0 10px; }
  .mat-text .li { padding-left: 1.2em; text-indent: -0.8em; }
  .mat-text .li::before { content: '• '; }
  .mat-text blockquote { margin: 0 0 10px; padding-left: 12px; border-left: 3px solid var(--rule); color: var(--ink-2); }
  .mat-text pre { margin: 0 0 10px; padding: 10px 12px; border-radius: 8px; background: var(--paper); overflow: auto; font-size: 13px; }
</style>
